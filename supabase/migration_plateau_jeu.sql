-- =====================================================================
-- Rift+ (dépôt RiftCopains) — plateau de jeu en ligne, étape 2 : le plateau
-- À exécuter une seule fois dans Supabase > SQL Editor > New query,
-- après migration_plateau.sql et migration_plateau_choix.sql.
--
-- Choix de Bastien (2026-12-12) : disposition classique (adversaire en haut,
-- champs de bataille au milieu) ; glisser-déposer, clic = épuiser / redresser,
-- clic droit = menu ; chacun ne touche que ses propres cartes ; en plus de la
-- pioche et de la canalisation : cartes face cachée, équipements attachés,
-- voir le dessus du deck, révéler une carte de la main.
--
-- Principes (inchangés) :
--  * Le site n'écrit jamais dans les tables : tout passe par les fonctions
--    ci-dessous (security definer), qui vérifient qui appelle et ne laissent
--    toucher que ses propres cartes, dans une partie en cours.
--  * L'information cachée reste dans la base : le site lit l'état par
--    partie_etat, qui ne renvoie ni l'ordre des decks, ni la main adverse
--    (sauf cartes révélées), ni l'identité d'une carte face cachée adverse.
--  * Synchronisation : chaque action incrémente game_sync.seq ; les pages
--    ouvertes reçoivent ce changement (Realtime) et relisent l'état.
-- Aucune donnée existante n'est modifiée.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Colonnes et table de synchronisation
-- ---------------------------------------------------------------------

alter table public.game_cards
  add column bf_id       bigint references public.game_cards (id) on delete set null,  -- champ de bataille où se trouve la carte
  add column attached_to bigint references public.game_cards (id) on delete set null,  -- unité qui porte cet équipement
  add column face_down   boolean not null default false,                               -- posée face cachée (mot-clé Cachée)
  add column revealed    boolean not null default false;                               -- carte de la main montrée à l'adversaire

create table public.game_sync (
  game_id    uuid primary key references public.games (id) on delete cascade,
  seq        bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.game_sync enable row level security;
create policy "lecture comptes connectés" on public.game_sync for select to authenticated using (true);
grant select on public.game_sync to authenticated;
grant all on public.game_sync to service_role;

-- Lecture directe des cartes : la carte face cachée adverse et la main adverse
-- non révélée restent illisibles (le site passe par partie_etat).
drop policy "zones visibles" on public.game_cards;
create policy "zones visibles" on public.game_cards for select to authenticated
  using ((owner_id = (select auth.uid()) and zone not in ('deck', 'deck_runes'))
         or (zone not in ('deck', 'deck_runes', 'main', 'hors_jeu') and not face_down)
         or (zone = 'main' and revealed));

alter publication supabase_realtime add table public.game_sync;

-- ---------------------------------------------------------------------
-- 2. Fonctions internes
-- ---------------------------------------------------------------------

-- Vérifie que l'appelant joue cette partie en cours ; verrouille la partie
-- (les actions d'une même partie passent l'une après l'autre).
create function public.partie_moi(p_game uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  st text;
begin
  if me is null then raise exception 'Connexion requise.'; end if;
  select ga.status into st from public.games ga where ga.id = p_game for update;
  if st is null then raise exception 'Partie introuvable.'; end if;
  if not exists (select 1 from public.game_players where game_id = p_game and user_id = me) then
    raise exception 'Tu ne joues pas cette partie.';
  end if;
  if st <> 'en_cours' then raise exception 'Cette partie n''est pas en cours.'; end if;
  return me;
end;
$$;

-- Carte de l'appelant dans cette partie (verrouillée), sinon erreur.
create function public.partie_ma_carte(p_game uuid, p_card bigint, p_me uuid)
returns public.game_cards
language plpgsql
security definer
set search_path = ''
as $$
declare
  gc public.game_cards;
begin
  select * into gc from public.game_cards where id = p_card and game_id = p_game for update;
  if gc.id is null then raise exception 'Carte introuvable.'; end if;
  if gc.owner_id <> p_me then raise exception 'Ce n''est pas ta carte.'; end if;
  return gc;
end;
$$;

-- Nombres de cartes cachées et compteur de synchronisation
create function public.partie_apres(p_game uuid, p_me uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.game_players gp set
      deck_count      = (select count(*) from public.game_cards where game_id = p_game and owner_id = p_me and zone = 'deck'),
      rune_deck_count = (select count(*) from public.game_cards where game_id = p_game and owner_id = p_me and zone = 'deck_runes'),
      hand_count      = (select count(*) from public.game_cards where game_id = p_game and owner_id = p_me and zone = 'main'),
      updated_at = now()
    where gp.game_id = p_game and gp.user_id = p_me
      and (gp.deck_count, gp.rune_deck_count, gp.hand_count) is distinct from (
        (select count(*) from public.game_cards where game_id = p_game and owner_id = p_me and zone = 'deck'),
        (select count(*) from public.game_cards where game_id = p_game and owner_id = p_me and zone = 'deck_runes'),
        (select count(*) from public.game_cards where game_id = p_game and owner_id = p_me and zone = 'main'));
  insert into public.game_sync (game_id, seq) values (p_game, 1)
    on conflict (game_id) do update set seq = public.game_sync.seq + 1, updated_at = now();
end;
$$;

create function public.partie_type(p_card text, p_type text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((select p_type = any (card_types) from public.cards where id = p_card), false) $$;

revoke execute on function public.partie_moi(uuid), public.partie_ma_carte(uuid, bigint, uuid),
  public.partie_apres(uuid, uuid), public.partie_type(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Lecture de l'état (joueurs et spectateurs)
-- ---------------------------------------------------------------------

create function public.partie_etat(p_game uuid)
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
      'cards', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', gc.id, 'owner', gc.owner_id,
                 'card', case when gc.face_down and gc.owner_id <> me then null else gc.card_id end,
                 'zone', gc.zone, 'pos', gc.position, 'exhausted', gc.exhausted, 'damage', gc.damage,
                 'bf', gc.bf_id, 'att', gc.attached_to, 'down', gc.face_down, 'rev', gc.revealed)
               order by gc.zone, gc.position, gc.id)
          from public.game_cards gc
         where gc.game_id = p_game
           and gc.zone not in ('deck', 'deck_runes')
           and (gc.zone not in ('main', 'hors_jeu') or gc.owner_id = me or (gc.zone = 'main' and gc.revealed))), '[]'::jsonb))
    into res;
  return res;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Actions (chacun ses propres cartes)
-- ---------------------------------------------------------------------

-- Déplacer une carte. Zones : main, base, runes, champ_bataille (p_bf = carte
-- champ de bataille en jeu, de l'un ou l'autre joueur), champion, defausse,
-- bannissement, deck, deck_runes (p_dessous : dessous ou dessus).
-- p_cachee : face cachée, seulement vers un champ de bataille.
create function public.partie_deplacer(p_game uuid, p_card bigint, p_zone text,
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
  rune boolean := public.partie_type(gc.card_id, 'rune');
  pos int;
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

  if p_zone in ('deck', 'deck_runes') then
    select case when p_dessous then coalesce(max(position), 0) + 1 else coalesce(min(position), 1) - 1 end into pos
      from public.game_cards where game_id = p_game and owner_id = me and zone = p_zone;
  elsif p_zone = gc.zone and p_bf is not distinct from gc.bf_id then
    pos := gc.position;                       -- même zone : place gardée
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

  -- Équipements portés : ils suivent l'unité sur le plateau, sinon ils restent
  -- dans la base, détachés.
  if p_zone = any (plateau) then
    update public.game_cards set zone = p_zone, bf_id = p_bf, updated_at = now() where attached_to = gc.id;
  else
    update public.game_cards set zone = 'base', bf_id = null, attached_to = null, updated_at = now() where attached_to = gc.id;
  end if;

  perform public.partie_apres(p_game, me);
end;
$$;

-- Attacher un équipement à une de ses unités (p_hote null : détacher)
create function public.partie_attacher(p_game uuid, p_card bigint, p_hote bigint)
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
  end if;
  perform public.partie_apres(p_game, me);
end;
$$;

-- Épuiser (true) ou redresser (false)
create function public.partie_epuiser(p_game uuid, p_card bigint, p_epuise boolean)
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
  perform public.partie_apres(p_game, me);
end;
$$;

-- Redresser toutes ses cartes
create function public.partie_redresser_tout(p_game uuid)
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
  perform public.partie_apres(p_game, me);
end;
$$;

-- Piocher la carte du dessus de son deck
create function public.partie_piocher(p_game uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  c bigint;
begin
  select id into c from public.game_cards where game_id = p_game and owner_id = me and zone = 'deck'
   order by position, id limit 1 for update;
  if c is null then raise exception 'Ton deck est vide.'; end if;
  update public.game_cards set zone = 'main',
      position = (select coalesce(max(position), 0) + 1 from public.game_cards where game_id = p_game and owner_id = me and zone = 'main'),
      updated_at = now()
    where id = c;
  perform public.partie_apres(p_game, me);
  return c;
end;
$$;

-- Canaliser : la rune du dessus du deck de runes va dans ses runes
create function public.partie_canaliser(p_game uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  c bigint;
begin
  select id into c from public.game_cards where game_id = p_game and owner_id = me and zone = 'deck_runes'
   order by position, id limit 1 for update;
  if c is null then raise exception 'Ton deck de runes est vide.'; end if;
  update public.game_cards set zone = 'runes', exhausted = false,
      position = (select coalesce(max(position), 0) + 1 from public.game_cards where game_id = p_game and owner_id = me and zone = 'runes'),
      updated_at = now()
    where id = c;
  perform public.partie_apres(p_game, me);
  return c;
end;
$$;

-- Retourner face visible une de ses cartes face cachée
create function public.partie_retourner(p_game uuid, p_card bigint)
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
  perform public.partie_apres(p_game, me);
end;
$$;

-- Montrer (true) ou cacher de nouveau (false) une carte de sa main
create function public.partie_reveler(p_game uuid, p_card bigint, p_montre boolean)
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
  perform public.partie_apres(p_game, me);
end;
$$;

-- Regarder les p_n premières cartes de son deck (1 à 10), dans l'ordre
create function public.partie_voir_dessus(p_game uuid, p_n int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
begin
  if p_n is null or p_n < 1 or p_n > 10 then raise exception 'Choisis entre 1 et 10 cartes.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'card', x.card_id) order by x.position, x.id)
                     from (select id, card_id, position from public.game_cards
                            where game_id = p_game and owner_id = me and zone = 'deck'
                            order by position, id limit p_n) x), '[]'::jsonb);
end;
$$;

-- Remettre des cartes du deck dessus (dans l'ordre donné, la première au-dessus)
-- et dessous (dans l'ordre donné)
create function public.partie_ranger_dessus(p_game uuid, p_dessus bigint[], p_dessous bigint[])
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
  perform public.partie_apres(p_game, me);
end;
$$;

revoke execute on function
  public.partie_etat(uuid),
  public.partie_deplacer(uuid, bigint, text, bigint, boolean, boolean),
  public.partie_attacher(uuid, bigint, bigint),
  public.partie_epuiser(uuid, bigint, boolean),
  public.partie_redresser_tout(uuid),
  public.partie_piocher(uuid),
  public.partie_canaliser(uuid),
  public.partie_retourner(uuid, bigint),
  public.partie_reveler(uuid, bigint, boolean),
  public.partie_voir_dessus(uuid, int),
  public.partie_ranger_dessus(uuid, bigint[], bigint[])
  from public, anon;
grant execute on function
  public.partie_etat(uuid),
  public.partie_deplacer(uuid, bigint, text, bigint, boolean, boolean),
  public.partie_attacher(uuid, bigint, bigint),
  public.partie_epuiser(uuid, bigint, boolean),
  public.partie_redresser_tout(uuid),
  public.partie_piocher(uuid),
  public.partie_canaliser(uuid),
  public.partie_retourner(uuid, bigint),
  public.partie_reveler(uuid, bigint, boolean),
  public.partie_voir_dessus(uuid, int),
  public.partie_ranger_dessus(uuid, bigint[], bigint[])
  to authenticated;

commit;
