-- =====================================================================
-- Rift+ (dépôt RiftCopains) — plateau en ligne, étape B : moteur de règles 1
-- À exécuter une seule fois dans Supabase > SQL Editor > New query,
-- APRÈS migration_plateau.sql, migration_plateau_choix.sql et
-- migration_plateau_jeu.sql.
--
-- Référence : Core Rules officielles du 9 octobre 2026 (règles 115-118
-- mise en place, 315-317 tour, 414 pioche, 417 recyclage, 431 canalisation,
-- 432 Burn Out, 470-474 points, 487 Duel 1v1).
--
-- Contenu de l'étape B (cahier des charges V2 validé le 2026-12-12) :
--  * mise en place : main de 4, mulligan de 2 cartes au plus (remises sous
--    le deck dans un ordre aléatoire) ;
--  * tours et phases automatiques : Réveil (tout se redresse), Début (points
--    des champs de bataille tenus), Canalisation (2 runes, 3 pour le second
--    joueur à son premier tour), Pioche (1 carte, Burn Out si le deck est
--    vide), Action, puis Fin (dégâts des unités retirés) ;
--  * contrôle des champs de bataille calculé automatiquement après chaque
--    action (choix de Bastien du 2026-12-13) : un joueur contrôle un champ
--    quand ses unités y sont seules ; champ vide = sans contrôle ; deux
--    joueurs présents = contesté, le contrôle ne change pas (combat : étape D) ;
--  * points : tenue (phase Début) et conquête, un champ ne rapporte qu'une
--    fois par tour et par joueur ; dernier point par conquête seulement si le
--    joueur a marqué sur tous les champs de bataille ce tour, sinon il pioche
--    une carte ; victoire à 8 points ou plus avec strictement plus de points
--    que l'adversaire ;
--  * correction du score à la main (+1 / −1, son propre score, « Forcer ») ;
--  * journal : événements de la partie et gestes détaillés (table game_log),
--    sans jamais nommer une carte cachée.
--
-- Les gestes manuels de l'étape 2 restent permis à tout moment (choix de
-- Bastien du 2026-12-13 : libres jusqu'à l'étape D) ; le site refuse
-- certaines actions avec un bouton « Forcer » (moteur dans la page).
-- Parties déjà en cours : le moteur les reprend en phase Action, mulligan
-- considéré comme fait, sans rune supplémentaire.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Colonnes et journal
-- ---------------------------------------------------------------------

alter table public.games
  add column phase       text check (phase in ('mulligan', 'reveil', 'debut', 'canalisation', 'pioche', 'action', 'fin')),
  add column turn_player uuid references public.profiles (id) on delete set null,
  add column turn_number integer not null default 0;

alter table public.game_players
  add column mulligan_done boolean not null default false,
  add column turns_taken   integer not null default 0;

alter table public.game_cards
  add column controller uuid references public.profiles (id) on delete set null,  -- cartes champ de bataille seulement
  add column scored     jsonb not null default '{}'::jsonb;                         -- { joueur : n° du tour où il a marqué ici }

create table public.game_log (
  id      bigint generated always as identity primary key,
  game_id uuid not null references public.games (id) on delete cascade,
  at      timestamptz not null default now(),
  turn    integer not null default 0,
  user_id uuid references public.profiles (id) on delete set null,
  kind    text not null check (kind in ('evenement', 'geste')),
  forced  boolean not null default false,
  body    text not null
);
create index game_log_game_idx on public.game_log (game_id, id);
alter table public.game_log enable row level security;
create policy "lecture comptes connectés" on public.game_log for select to authenticated using (true);
grant select on public.game_log to authenticated;
grant all on public.game_log to service_role;

-- Parties en cours : reprises en phase Action
update public.games set phase = 'action', turn_player = coalesce(first_player, created_by), turn_number = 1
 where status = 'en_cours';
update public.game_players gp set mulligan_done = true, turns_taken = 1
  from public.games g where g.id = gp.game_id and g.status = 'en_cours';

-- ---------------------------------------------------------------------
-- 2. Fonctions internes
-- ---------------------------------------------------------------------

create function public.partie_pseudo(p_user uuid)
returns text language sql stable security definer set search_path = ''
as $$ select coalesce((select pseudo from public.profiles where id = p_user), '?') $$;

create function public.partie_nom(p_card text)
returns text language sql stable security definer set search_path = ''
as $$ select coalesce((select name_en from public.cards where id = p_card), 'une carte') $$;

create function public.partie_noter(p_game uuid, p_user uuid, p_kind text, p_body text, p_forced boolean default false)
returns void language sql security definer set search_path = ''
as $$
  insert into public.game_log (game_id, turn, user_id, kind, forced, body)
  values (p_game, coalesce((select turn_number from public.games where id = p_game), 0), p_user, p_kind, p_forced, p_body)
$$;

-- Nom d'une zone pour le journal (p_bf : carte champ de bataille)
create function public.partie_zone_lib(p_zone text, p_bf bigint)
returns text language sql stable security definer set search_path = ''
as $$
  select case p_zone
    when 'main' then 'main' when 'base' then 'base' when 'runes' then 'runes'
    when 'champion' then 'zone du Champion' when 'defausse' then 'défausse' when 'bannissement' then 'bannissement'
    when 'deck' then 'deck' when 'deck_runes' then 'deck de runes' when 'legende' then 'Légende'
    when 'champ_bataille' then coalesce((select c.name_en from public.game_cards gc join public.cards c on c.id = gc.card_id where gc.id = p_bf), 'champ de bataille')
    else p_zone end
$$;

-- L'autre joueur (1v1)
create function public.partie_autre(p_game uuid, p_user uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select user_id from public.game_players where game_id = p_game and user_id <> p_user limit 1 $$;

-- Nombres de cartes cachées de tous les joueurs
create function public.partie_compter(p_game uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.game_players gp set
      deck_count = x.d, rune_deck_count = x.r, hand_count = x.h, updated_at = now()
    from (select p.user_id,
                 count(*) filter (where gc.zone = 'deck') d,
                 count(*) filter (where gc.zone = 'deck_runes') r,
                 count(*) filter (where gc.zone = 'main') h
            from public.game_players p
            left join public.game_cards gc on gc.game_id = p.game_id and gc.owner_id = p.user_id
           where p.game_id = p_game
           group by p.user_id) x
   where gp.game_id = p_game and gp.user_id = x.user_id
     and (gp.deck_count, gp.rune_deck_count, gp.hand_count) is distinct from (x.d::int, x.r::int, x.h::int);
end;
$$;

-- Victoire (règle 474) : 8 points ou plus et strictement plus que l'adversaire
create function public.partie_victoire(p_game uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  w record;
begin
  if (select status from public.games where id = p_game) <> 'en_cours' then return false; end if;
  select a.user_id, a.points, b.points as autre into w
    from public.game_players a join public.game_players b on b.game_id = a.game_id and b.user_id <> a.user_id
   where a.game_id = p_game and a.points >= 8 and a.points > b.points
   limit 1;
  if w.user_id is null then return false; end if;
  update public.games set status = 'terminee', end_reason = 'victoire', winner = w.user_id,
      ended_at = now(), updated_at = now()
    where id = p_game;
  perform public.partie_noter(p_game, w.user_id, 'evenement',
    format('%s remporte la partie (%s à %s).', public.partie_pseudo(w.user_id), w.points, w.autre));
  return true;
end;
$$;

-- Points gagnés (jamais sous 0, règle 194.4) ; renvoie le nouveau total
create function public.partie_ajouter_points(p_game uuid, p_user uuid, p_n int)
returns int language plpgsql security definer set search_path = ''
as $$
declare
  v int;
begin
  update public.game_players set points = greatest(0, points + p_n), updated_at = now()
   where game_id = p_game and user_id = p_user returning points into v;
  return v;
end;
$$;

-- Piocher p_n cartes, avec Burn Out (règle 432) : deck vide → défausse recyclée
-- dans le deck (ordre aléatoire ; les runes vont sous le deck de runes),
-- l'adversaire marque 1 point, puis la pioche continue.
create function public.partie_piocher_n(p_game uuid, p_user uuid, p_n int)
returns int language plpgsql security definer set search_path = ''
as $$
declare
  c bigint;
  k int := 0;
  adv uuid := public.partie_autre(p_game, p_user);
  pts int;
begin
  for i in 1 .. greatest(p_n, 0) loop
    select id into c from public.game_cards where game_id = p_game and owner_id = p_user and zone = 'deck'
     order by position, id limit 1 for update;
    if c is null then
      update public.game_cards gc set zone = 'deck_runes', position = x.base + x.n, exhausted = false, damage = 0,
          bf_id = null, attached_to = null, face_down = false, revealed = false, updated_at = now()
        from (select g2.id, row_number() over (order by g2.position, g2.id) n,
                     (select coalesce(max(position), 0) from public.game_cards
                       where game_id = p_game and owner_id = p_user and zone = 'deck_runes') base
                from public.game_cards g2 join public.cards cd on cd.id = g2.card_id
               where g2.game_id = p_game and g2.owner_id = p_user and g2.zone = 'defausse' and 'rune' = any (cd.card_types)) x
       where gc.id = x.id;
      update public.game_cards gc set zone = 'deck', position = x.n, exhausted = false, damage = 0,
          bf_id = null, attached_to = null, face_down = false, revealed = false, updated_at = now()
        from (select id, row_number() over (order by gen_random_uuid()) n
                from public.game_cards where game_id = p_game and owner_id = p_user and zone = 'defausse') x
       where gc.id = x.id;
      pts := public.partie_ajouter_points(p_game, adv, 1);
      perform public.partie_noter(p_game, p_user, 'evenement',
        format('Burn Out : le deck de %s est vide, sa défausse est mélangée dans son deck ; %s marque 1 point (%s).',
               public.partie_pseudo(p_user), public.partie_pseudo(adv), pts));
      select id into c from public.game_cards where game_id = p_game and owner_id = p_user and zone = 'deck'
       order by position, id limit 1 for update;
      if c is null then continue; end if;
    end if;
    update public.game_cards set zone = 'main', revealed = false,
        position = (select coalesce(max(position), 0) + 1 from public.game_cards where game_id = p_game and owner_id = p_user and zone = 'main'),
        updated_at = now()
      where id = c;
    k := k + 1;
  end loop;
  return k;
end;
$$;

-- Canaliser p_n runes (règle 431 : prêtes ; autant que possible)
create function public.partie_canaliser_n(p_game uuid, p_user uuid, p_n int)
returns int language plpgsql security definer set search_path = ''
as $$
declare
  k int;
begin
  with x as (
    select id, row_number() over (order by position, id) n from public.game_cards
     where game_id = p_game and owner_id = p_user and zone = 'deck_runes'
     order by position, id limit greatest(p_n, 0))
  update public.game_cards gc set zone = 'runes', exhausted = false,
      position = (select coalesce(max(position), 0) from public.game_cards where game_id = p_game and owner_id = p_user and zone = 'runes') + x.n,
      updated_at = now()
    from x where gc.id = x.id;
  get diagnostics k = row_count;
  return k;
end;
$$;

-- Marquer un champ de bataille (règles 470-473) ; p_mode : 'tenue' ou 'conquete'
create function public.partie_marquer(p_game uuid, p_user uuid, p_bf bigint, p_mode text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  t int := (select turn_number from public.games where id = p_game);
  bf public.game_cards;
  pts int;
  nom text;
begin
  select * into bf from public.game_cards where id = p_bf for update;
  if coalesce((bf.scored ->> p_user::text)::int, -1) = t then return; end if;   -- déjà marqué ce tour
  update public.game_cards set scored = scored || jsonb_build_object(p_user::text, t), updated_at = now() where id = p_bf;
  nom := public.partie_nom(bf.card_id);
  pts := (select points from public.game_players where game_id = p_game and user_id = p_user);
  if p_mode = 'conquete' and pts + 1 >= 8 and exists (
       select 1 from public.game_cards o
        where o.game_id = p_game and o.zone = 'champ_bataille' and o.bf_id is null and o.id <> p_bf
          and coalesce((o.scored ->> p_user::text)::int, -1) <> t) then
    perform public.partie_noter(p_game, p_user, 'evenement',
      format('%s conquiert %s, mais n''a pas marqué sur tous les champs de bataille ce tour : il pioche une carte au lieu du dernier point.',
             public.partie_pseudo(p_user), nom));
    perform public.partie_piocher_n(p_game, p_user, 1);
  else
    pts := public.partie_ajouter_points(p_game, p_user, 1);
    perform public.partie_noter(p_game, p_user, 'evenement',
      format('%s %s %s : +1 point (%s).', public.partie_pseudo(p_user),
             case when p_mode = 'tenue' then 'tient' else 'conquiert' end, nom, pts));
  end if;
end;
$$;

-- Contrôle des champs de bataille, recalculé après chaque action
-- (seules les unités face visible comptent ; champ contesté : contrôle inchangé)
create function public.partie_controle(p_game uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  bf record;
  qui uuid[];
begin
  if (select status <> 'en_cours' or phase is null or phase = 'mulligan' from public.games where id = p_game) then return; end if;
  for bf in select * from public.game_cards where game_id = p_game and zone = 'champ_bataille' and bf_id is null order by id for update loop
    select array_agg(distinct gc.owner_id) into qui
      from public.game_cards gc join public.cards c on c.id = gc.card_id
     where gc.game_id = p_game and gc.zone = 'champ_bataille' and gc.bf_id = bf.id
       and not gc.face_down and 'unit' = any (c.card_types);
    if qui is null then
      if bf.controller is not null then
        update public.game_cards set controller = null, updated_at = now() where id = bf.id;
        perform public.partie_noter(p_game, bf.controller, 'evenement',
          format('%s n''est plus contrôlé (aucune unité).', public.partie_nom(bf.card_id)));
      end if;
    elsif cardinality(qui) = 1 and qui[1] is distinct from bf.controller then
      update public.game_cards set controller = qui[1], updated_at = now() where id = bf.id;
      perform public.partie_noter(p_game, qui[1], 'evenement',
        format('%s prend le contrôle de %s.', public.partie_pseudo(qui[1]), public.partie_nom(bf.card_id)));
      perform public.partie_marquer(p_game, qui[1], bf.id, 'conquete');
    end if;
  end loop;
end;
$$;

-- Après chaque action : contrôle, victoire, compteurs, synchronisation
-- (remplace la version de migration_plateau_jeu.sql ; p_me n'est plus utilisé)
create or replace function public.partie_apres(p_game uuid, p_me uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.partie_controle(p_game);
  perform public.partie_victoire(p_game);
  perform public.partie_compter(p_game);
  insert into public.game_sync (game_id, seq) values (p_game, 1)
    on conflict (game_id) do update set seq = public.game_sync.seq + 1, updated_at = now();
end;
$$;

-- Début d'un tour (règle 315) : Réveil, Début (tenue), Canalisation, Pioche, puis Action
create function public.partie_tour_debut(p_game uuid, p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  t int;
  n int;
  k int;
  bf record;
  qui text := public.partie_pseudo(p_user);
  bonus boolean;
begin
  update public.games set turn_player = p_user, turn_number = turn_number + 1, phase = 'reveil', updated_at = now()
   where id = p_game returning turn_number into t;
  perform public.partie_noter(p_game, p_user, 'evenement', format('Tour %s : %s.', t, qui));
  -- Réveil : ses cartes se redressent
  update public.game_cards set exhausted = false, updated_at = now()
   where game_id = p_game and owner_id = p_user and exhausted
     and zone in ('base', 'champ_bataille', 'runes', 'legende', 'champion');
  -- Début : points des champs de bataille tenus
  update public.games set phase = 'debut' where id = p_game;
  for bf in select id from public.game_cards
             where game_id = p_game and zone = 'champ_bataille' and bf_id is null and controller = p_user order by id loop
    perform public.partie_marquer(p_game, p_user, bf.id, 'tenue');
  end loop;
  if public.partie_victoire(p_game) then return; end if;
  -- Canalisation : 2 runes (3 pour le second joueur à son premier tour, règle 487.7)
  update public.games set phase = 'canalisation' where id = p_game;
  select turns_taken = 0 and p_user is distinct from (select first_player from public.games where id = p_game) into bonus
    from public.game_players where game_id = p_game and user_id = p_user;
  n := case when bonus then 3 else 2 end;
  k := public.partie_canaliser_n(p_game, p_user, n);
  perform public.partie_noter(p_game, p_user, 'evenement',
    format('Canalisation : %s rune%s%s.', k, case when k > 1 then 's' else '' end,
           case when k < n then ' (deck de runes vide)' when bonus then ' (second joueur, premier tour)' else '' end));
  -- Pioche : 1 carte (Burn Out si le deck est vide)
  update public.games set phase = 'pioche' where id = p_game;
  perform public.partie_noter(p_game, p_user, 'evenement', 'Pioche : 1 carte.');
  perform public.partie_piocher_n(p_game, p_user, 1);
  if public.partie_victoire(p_game) then return; end if;
  update public.games set phase = 'action', updated_at = now() where id = p_game;
  update public.game_players set turns_taken = turns_taken + 1 where game_id = p_game and user_id = p_user;
end;
$$;

revoke execute on function
  public.partie_pseudo(uuid), public.partie_nom(text), public.partie_noter(uuid, uuid, text, text, boolean),
  public.partie_zone_lib(text, bigint), public.partie_autre(uuid, uuid), public.partie_compter(uuid),
  public.partie_victoire(uuid), public.partie_ajouter_points(uuid, uuid, int), public.partie_piocher_n(uuid, uuid, int),
  public.partie_canaliser_n(uuid, uuid, int), public.partie_marquer(uuid, uuid, bigint, text),
  public.partie_controle(uuid), public.partie_tour_debut(uuid, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Lancement : mise en place puis mulligan (règles 115-117)
-- ---------------------------------------------------------------------

create or replace function public.partie_lancer(p_game uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p record;
  bf text;
  fp uuid := (select user_id from public.game_players where game_id = p_game order by gen_random_uuid() limit 1);
begin
  for p in select * from public.game_players where game_id = p_game loop
    select battlefield_id into bf from public.game_choices where game_id = p_game and user_id = p.user_id;
    if bf is null then raise exception 'Champ de bataille non choisi.'; end if;
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, d.legend_id, 'legende', 1 from public.decks d where d.id = p.deck_id;
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, dc.card_id, 'champion', 1
        from public.deck_cards dc where dc.deck_id = p.deck_id and dc.zone = 'champion';
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, x.card_id, 'deck', row_number() over (order by gen_random_uuid())
        from (select dc.card_id from public.deck_cards dc, generate_series(1, dc.quantity)
               where dc.deck_id = p.deck_id and dc.zone = 'principal') x;
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, x.card_id, 'deck_runes', row_number() over (order by gen_random_uuid())
        from (select dc.card_id from public.deck_cards dc, generate_series(1, dc.quantity)
               where dc.deck_id = p.deck_id and dc.zone = 'runes') x;
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, dc.card_id, case when dc.card_id = bf then 'champ_bataille' else 'hors_jeu' end, 1
        from public.deck_cards dc where dc.deck_id = p.deck_id and dc.zone = 'champs_de_bataille';
    update public.game_players gp set battlefield_id = bf, points = 0, mulligan_done = false, turns_taken = 0, updated_at = now()
      where gp.game_id = p_game and gp.user_id = p.user_id;
  end loop;
  update public.games set
      status = 'en_cours', started_at = now(), updated_at = now(),
      first_player = fp, turn_player = fp, turn_number = 0, phase = 'mulligan'
    where id = p_game;
  perform public.partie_noter(p_game, fp, 'evenement',
    format('Partie lancée. Champs de bataille : %s. Premier joueur (tiré au sort) : %s.',
           (select string_agg(format('%s (%s)', public.partie_nom(gp.battlefield_id), public.partie_pseudo(gp.user_id)), ', ' order by gp.seat)
              from public.game_players gp where gp.game_id = p_game),
           public.partie_pseudo(fp)));
  for p in select user_id from public.game_players where game_id = p_game order by seat loop
    perform public.partie_piocher_n(p_game, p.user_id, 4);
  end loop;
  perform public.partie_noter(p_game, null, 'evenement', 'Chaque joueur pioche 4 cartes. Mulligan : 2 cartes au plus.');
  perform public.partie_compter(p_game);
  insert into public.game_sync (game_id, seq) values (p_game, 1)
    on conflict (game_id) do update set seq = public.game_sync.seq + 1, updated_at = now();
end;
$$;
revoke execute on function public.partie_lancer(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Actions du moteur appelées par le site
-- ---------------------------------------------------------------------

-- Mulligan : remettre jusqu'à 2 cartes de sa main (piocher autant, puis les
-- recycler sous le deck dans un ordre aléatoire, règles 117 et 417.5).
-- Les deux joueurs choisissent en même temps (aucune information n'est
-- montrée à l'adversaire, l'ordre du tour ne change rien).
create function public.partie_mulligan(p_game uuid, p_cartes bigint[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  ids bigint[] := coalesce(p_cartes, '{}');
  n int := cardinality(coalesce(p_cartes, '{}'));
begin
  if (select phase from public.games where id = p_game) is distinct from 'mulligan' then raise exception 'Le mulligan est terminé.'; end if;
  if (select mulligan_done from public.game_players where game_id = p_game and user_id = me) then raise exception 'Tu as déjà fait ton mulligan.'; end if;
  if n > 2 then raise exception 'Deux cartes au plus.'; end if;
  if (select count(distinct x) from unnest(ids) x) <> n
     or (select count(*) from public.game_cards where id = any (ids) and game_id = p_game and owner_id = me and zone = 'main') <> n then
    raise exception 'Choisis des cartes de ta main.';
  end if;
  if n > 0 then
    update public.game_cards set zone = 'hors_jeu', updated_at = now() where id = any (ids);     -- mises de côté
    perform public.partie_piocher_n(p_game, me, n);
    update public.game_cards gc set zone = 'deck', revealed = false, updated_at = now(),
        position = (select coalesce(max(position), 0) from public.game_cards where game_id = p_game and owner_id = me and zone = 'deck') + x.k
      from (select i, row_number() over (order by gen_random_uuid()) k from unnest(ids) i) x
     where gc.id = x.i;
  end if;
  update public.game_players set mulligan_done = true, updated_at = now() where game_id = p_game and user_id = me;
  perform public.partie_noter(p_game, me, 'evenement',
    case when n = 0 then format('%s garde sa main.', public.partie_pseudo(me))
         else format('%s remet %s carte%s sous son deck et en pioche autant.', public.partie_pseudo(me), n, case when n > 1 then 's' else '' end) end);
  if not exists (select 1 from public.game_players where game_id = p_game and not mulligan_done) then
    perform public.partie_tour_debut(p_game, (select first_player from public.games where id = p_game));
  end if;
  perform public.partie_apres(p_game, me);
end;
$$;

-- Passer le tour : phase de Fin (règle 317 : dégâts des unités retirés),
-- puis début du tour de l'adversaire
create function public.partie_passer_tour(p_game uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  g public.games;
begin
  select * into g from public.games where id = p_game;
  if g.phase = 'mulligan' then raise exception 'Le mulligan n''est pas terminé.'; end if;
  if g.turn_player is distinct from me then raise exception 'Ce n''est pas ton tour.'; end if;
  if g.phase is distinct from 'action' then raise exception 'Le tour n''est pas en phase Action.'; end if;
  update public.games set phase = 'fin', updated_at = now() where id = p_game;
  update public.game_cards set damage = 0, updated_at = now() where game_id = p_game and damage > 0;
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s termine son tour (dégâts des unités retirés).', public.partie_pseudo(me)));
  perform public.partie_tour_debut(p_game, public.partie_autre(p_game, me));
  perform public.partie_apres(p_game, me);
end;
$$;

-- Corriger son propre score de +1 ou −1 (effet de carte joué à la main ; « Forcer » côté site)
create function public.partie_points(p_game uuid, p_delta int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  v int;
begin
  if p_delta not in (-1, 1) then raise exception 'Correction de +1 ou −1 seulement.'; end if;
  v := public.partie_ajouter_points(p_game, me, p_delta);
  perform public.partie_noter(p_game, me, 'evenement',
    format('Action forcée : %s corrige son score de %s (%s).', public.partie_pseudo(me), case when p_delta > 0 then '+1' else '−1' end, v), true);
  perform public.partie_apres(p_game, me);
end;
$$;

-- Noter au journal une action forcée (appelé par le site juste avant l'action)
create function public.partie_forcer(p_game uuid, p_raison text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
begin
  perform public.partie_noter(p_game, me, 'evenement',
    format('Action forcée par %s : %s', public.partie_pseudo(me), left(coalesce(nullif(trim(p_raison), ''), 'règle ignorée'), 200)), true);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Lecture de l'état : ajout du tour, du contrôle et du journal
-- ---------------------------------------------------------------------

create or replace function public.partie_etat(p_game uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  res jsonb;
begin
  if me is null then raise exception 'Connexion requise.'; end if;
  if not exists (select 1 from public.games where id = p_game) then raise exception 'Partie introuvable.'; end if;
  select jsonb_build_object(
      'seq', coalesce((select seq from public.game_sync where game_id = p_game), 0),
      'game', (select jsonb_build_object('phase', g.phase, 'turn_player', g.turn_player, 'turn', g.turn_number)
                 from public.games g where g.id = p_game),
      'cards', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', gc.id, 'owner', gc.owner_id,
                 'card', case when gc.face_down and gc.owner_id <> me then null else gc.card_id end,
                 'zone', gc.zone, 'pos', gc.position, 'exhausted', gc.exhausted, 'damage', gc.damage,
                 'bf', gc.bf_id, 'att', gc.attached_to, 'down', gc.face_down, 'rev', gc.revealed,
                 'ctrl', gc.controller, 'scored', gc.scored)
               order by gc.zone, gc.position, gc.id)
          from public.game_cards gc
         where gc.game_id = p_game
           and gc.zone not in ('deck', 'deck_runes')
           and (gc.zone not in ('main', 'hors_jeu') or gc.owner_id = me or (gc.zone = 'main' and gc.revealed))), '[]'::jsonb),
      'log', coalesce((
        select jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'turn', l.turn, 'user', l.user_id,
                                            'kind', l.kind, 'forced', l.forced, 'body', l.body) order by l.id)
          from (select * from public.game_log where game_id = p_game order by id desc limit 400) l), '[]'::jsonb))
    into res;
  return res;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Gestes de l'étape 2 : mêmes règles, notés au journal (historique)
--    Une carte n'est nommée que si elle est visible de tous avant ou après.
-- ---------------------------------------------------------------------

create or replace function public.partie_deplacer(p_game uuid, p_card bigint, p_zone text,
                                                  p_bf bigint default null, p_dessous boolean default true,
                                                  p_cachee boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_card, me);
  plateau constant text[] := array['base', 'champ_bataille'];
  publiques constant text[] := array['base', 'champ_bataille', 'runes', 'champion', 'legende', 'defausse', 'bannissement'];
  rune boolean := public.partie_type(gc.card_id, 'rune');
  pos int;
  nom text;
begin
  if gc.zone in ('legende', 'hors_jeu') or (gc.zone = 'champ_bataille' and gc.bf_id is null) then
    raise exception 'Cette carte ne se déplace pas.';
  end if;
  if p_zone not in ('main', 'base', 'runes', 'champ_bataille', 'champion', 'defausse', 'bannissement', 'deck', 'deck_runes') then
    raise exception 'Zone inconnue.';
  end if;
  if rune and p_zone not in ('runes', 'deck_runes', 'defausse', 'bannissement') then
    raise exception 'Une rune va dans tes runes, ton deck de runes, la défausse ou le bannissement.';
  end if;
  if not rune and p_zone in ('runes', 'deck_runes') then raise exception 'Seules les runes vont là.'; end if;
  if p_zone = 'champion' and not exists (select 1 from public.cards where id = gc.card_id and 'champion' = any (super_types)) then
    raise exception 'Seule une unité Champion va dans la zone du Champion.';
  end if;
  if p_zone = 'champ_bataille' then
    if p_bf is null or not exists (select 1 from public.game_cards
                                    where id = p_bf and game_id = p_game and zone = 'champ_bataille' and bf_id is null) then
      raise exception 'Champ de bataille introuvable.';
    end if;
  else
    p_bf := null;
  end if;
  if p_cachee and p_zone <> 'champ_bataille' then raise exception 'Une carte se cache seulement sur un champ de bataille.'; end if;

  nom := case when (gc.zone = any (publiques) and not gc.face_down) or (gc.zone = 'main' and gc.revealed)
                   or (p_zone = any (publiques) and not p_cachee)
              then public.partie_nom(gc.card_id) else 'une carte' end;

  if p_zone in ('deck', 'deck_runes') then
    select case when p_dessous then coalesce(max(position), 0) + 1 else coalesce(min(position), 1) - 1 end into pos
      from public.game_cards where game_id = p_game and owner_id = me and zone = p_zone;
  elsif p_zone = gc.zone and p_bf is not distinct from gc.bf_id then
    pos := gc.position;
  else
    select coalesce(max(position), 0) + 1 into pos
      from public.game_cards where game_id = p_game and owner_id = me and zone = p_zone;
  end if;

  update public.game_cards set
      zone = p_zone, bf_id = p_bf, position = pos, attached_to = null,
      face_down = p_cachee, revealed = false,
      exhausted = case when p_zone = any (plateau) or p_zone in ('runes', 'champion') then exhausted else false end,
      damage    = case when p_zone = any (plateau) then damage else 0 end,
      updated_at = now()
    where id = gc.id;

  if p_zone = any (plateau) then
    update public.game_cards set zone = p_zone, bf_id = p_bf, updated_at = now() where attached_to = gc.id;
  else
    update public.game_cards set zone = 'base', bf_id = null, attached_to = null, updated_at = now() where attached_to = gc.id;
  end if;

  perform public.partie_noter(p_game, me, 'geste',
    format('%s déplace %s : %s → %s%s%s.', public.partie_pseudo(me), nom,
           public.partie_zone_lib(gc.zone, gc.bf_id), public.partie_zone_lib(p_zone, p_bf),
           case when p_zone in ('deck', 'deck_runes') then case when p_dessous then ' (dessous)' else ' (dessus)' end else '' end,
           case when p_cachee then ' (face cachée)' else '' end));
  perform public.partie_apres(p_game, me);
end;
$$;

create or replace function public.partie_attacher(p_game uuid, p_card bigint, p_hote bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_card, me);
  h public.game_cards;
begin
  if not public.partie_type(gc.card_id, 'gear') then raise exception 'Seul un équipement s''attache.'; end if;
  if gc.zone not in ('base', 'champ_bataille', 'main') then raise exception 'Équipement hors du plateau.'; end if;
  if p_hote is null then
    update public.game_cards set attached_to = null, updated_at = now() where id = gc.id;
    perform public.partie_noter(p_game, me, 'geste', format('%s détache %s.', public.partie_pseudo(me), public.partie_nom(gc.card_id)));
  else
    h := public.partie_ma_carte(p_game, p_hote, me);
    if h.id = gc.id or h.zone not in ('base', 'champ_bataille') or h.attached_to is not null
       or (h.zone = 'champ_bataille' and h.bf_id is null) or not public.partie_type(h.card_id, 'unit') then
      raise exception 'Choisis une de tes unités en jeu.';
    end if;
    if exists (select 1 from public.game_cards where attached_to = gc.id) then
      raise exception 'Cet équipement porte déjà une carte.';
    end if;
    update public.game_cards set attached_to = h.id, zone = h.zone, bf_id = h.bf_id, face_down = false, revealed = false,
        position = case when zone = h.zone and bf_id is not distinct from h.bf_id then position
                        else (select coalesce(max(position), 0) + 1 from public.game_cards where game_id = p_game and owner_id = me and zone = h.zone) end,
        updated_at = now()
      where id = gc.id;
    perform public.partie_noter(p_game, me, 'geste', format('%s attache %s à %s.', public.partie_pseudo(me),
      public.partie_nom(gc.card_id), case when h.face_down then 'une carte face cachée' else public.partie_nom(h.card_id) end));
  end if;
  perform public.partie_apres(p_game, me);
end;
$$;

create or replace function public.partie_epuiser(p_game uuid, p_card bigint, p_epuise boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_card, me);
begin
  if gc.zone not in ('base', 'runes', 'champ_bataille', 'legende', 'champion') then
    raise exception 'Cette carte ne s''épuise pas ici.';
  end if;
  update public.game_cards set exhausted = p_epuise, updated_at = now() where id = gc.id;
  perform public.partie_noter(p_game, me, 'geste', format('%s %s %s.', public.partie_pseudo(me),
    case when p_epuise then 'épuise' else 'redresse' end,
    case when gc.face_down then 'une carte face cachée' else public.partie_nom(gc.card_id) end));
  perform public.partie_apres(p_game, me);
end;
$$;

create or replace function public.partie_redresser_tout(p_game uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
begin
  update public.game_cards set exhausted = false, updated_at = now()
   where game_id = p_game and owner_id = me and exhausted;
  perform public.partie_noter(p_game, me, 'geste', format('%s redresse toutes ses cartes.', public.partie_pseudo(me)));
  perform public.partie_apres(p_game, me);
end;
$$;

-- Pioche manuelle (effet de carte) : Burn Out si le deck est vide
create or replace function public.partie_piocher(p_game uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
begin
  perform public.partie_noter(p_game, me, 'geste', format('%s pioche une carte (geste manuel).', public.partie_pseudo(me)));
  perform public.partie_piocher_n(p_game, me, 1);
  perform public.partie_apres(p_game, me);
  return (select id from public.game_cards where game_id = p_game and owner_id = me and zone = 'main' order by position desc, id desc limit 1);
end;
$$;

create or replace function public.partie_canaliser(p_game uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
begin
  if public.partie_canaliser_n(p_game, me, 1) = 0 then raise exception 'Ton deck de runes est vide.'; end if;
  perform public.partie_noter(p_game, me, 'geste', format('%s canalise une rune (geste manuel).', public.partie_pseudo(me)));
  perform public.partie_apres(p_game, me);
  return (select id from public.game_cards where game_id = p_game and owner_id = me and zone = 'runes' order by position desc, id desc limit 1);
end;
$$;

create or replace function public.partie_retourner(p_game uuid, p_card bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_card, me);
begin
  if not gc.face_down then raise exception 'Cette carte est déjà face visible.'; end if;
  update public.game_cards set face_down = false, updated_at = now() where id = gc.id;
  perform public.partie_noter(p_game, me, 'geste', format('%s retourne face visible %s.', public.partie_pseudo(me), public.partie_nom(gc.card_id)));
  perform public.partie_apres(p_game, me);
end;
$$;

create or replace function public.partie_reveler(p_game uuid, p_card bigint, p_montre boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_card, me);
begin
  if gc.zone <> 'main' then raise exception 'Seule une carte de ta main se révèle.'; end if;
  update public.game_cards set revealed = p_montre, updated_at = now() where id = gc.id;
  perform public.partie_noter(p_game, me, 'geste',
    case when p_montre then format('%s révèle %s (main).', public.partie_pseudo(me), public.partie_nom(gc.card_id))
         else format('%s cache de nouveau une carte de sa main.', public.partie_pseudo(me)) end);
  perform public.partie_apres(p_game, me);
end;
$$;

create or replace function public.partie_voir_dessus(p_game uuid, p_n int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
begin
  if p_n is null or p_n < 1 or p_n > 10 then raise exception 'Choisis entre 1 et 10 cartes.'; end if;
  perform public.partie_noter(p_game, me, 'geste',
    format('%s regarde les %s premières cartes de son deck.', public.partie_pseudo(me), p_n));
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'card', x.card_id) order by x.position, x.id)
                     from (select id, card_id, position from public.game_cards
                            where game_id = p_game and owner_id = me and zone = 'deck'
                            order by position, id limit p_n) x), '[]'::jsonb);
end;
$$;

create or replace function public.partie_ranger_dessus(p_game uuid, p_dessus bigint[], p_dessous bigint[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  tous bigint[] := coalesce(p_dessus, '{}') || coalesce(p_dessous, '{}');
  lo int; hi int;
begin
  if cardinality(tous) = 0 then return; end if;
  if cardinality(tous) > 10 or (select count(distinct x) from unnest(tous) x) <> cardinality(tous)
     or (select count(*) from public.game_cards where id = any (tous) and game_id = p_game and owner_id = me and zone = 'deck') <> cardinality(tous) then
    raise exception 'Cartes du deck invalides.';
  end if;
  select coalesce(min(position), 1), coalesce(max(position), 0) into lo, hi
    from public.game_cards where game_id = p_game and owner_id = me and zone = 'deck' and not (id = any (tous));
  update public.game_cards gc set position = lo - cardinality(coalesce(p_dessus, '{}')) - 1 + x.i, updated_at = now()
    from unnest(coalesce(p_dessus, '{}')) with ordinality as x(id, i) where gc.id = x.id;
  update public.game_cards gc set position = hi + x.i, updated_at = now()
    from unnest(coalesce(p_dessous, '{}')) with ordinality as x(id, i) where gc.id = x.id;
  perform public.partie_noter(p_game, me, 'geste',
    format('%s range le dessus de son deck : %s dessus, %s dessous.', public.partie_pseudo(me),
           cardinality(coalesce(p_dessus, '{}')), cardinality(coalesce(p_dessous, '{}'))));
  perform public.partie_apres(p_game, me);
end;
$$;

-- Abandon noté au journal (le reste de partie_quitter est inchangé)
create or replace function public.partie_quitter(p_game uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  st text;
begin
  select ga.status into st from public.games ga join public.game_players gp on gp.game_id = ga.id
   where ga.id = p_game and gp.user_id = me
   for update of ga;
  if st is null then raise exception 'Partie introuvable.'; end if;
  if st in ('invitation', 'preparation') then
    update public.games set status = 'annulee', end_reason = 'annulation', ended_at = now(), updated_at = now() where id = p_game;
  elsif st = 'en_cours' then
    update public.games set status = 'terminee', end_reason = 'abandon', ended_at = now(), updated_at = now(),
        winner = (select user_id from public.game_players where game_id = p_game and user_id <> me)
      where id = p_game;
    perform public.partie_noter(p_game, me, 'evenement', format('%s abandonne la partie.', public.partie_pseudo(me)));
    insert into public.game_sync (game_id, seq) values (p_game, 1)
      on conflict (game_id) do update set seq = public.game_sync.seq + 1, updated_at = now();
  else
    raise exception 'Cette partie est déjà terminée.';
  end if;
end;
$$;

revoke execute on function
  public.partie_mulligan(uuid, bigint[]), public.partie_passer_tour(uuid),
  public.partie_points(uuid, int), public.partie_forcer(uuid, text)
  from public, anon;
grant execute on function
  public.partie_mulligan(uuid, bigint[]), public.partie_passer_tour(uuid),
  public.partie_points(uuid, int), public.partie_forcer(uuid, text)
  to authenticated;

commit;
