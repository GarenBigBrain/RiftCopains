-- =====================================================================
-- Rift+ (dépôt RiftCopains) — plateau en ligne, étape C : jouer une carte
-- À exécuter une seule fois dans Supabase > SQL Editor > New query,
-- APRÈS migration_plateau_moteur.sql (étape B).
--
-- Référence : Core Rules officielles du 9 octobre 2026 (131 coût, 143.4
-- unités épuisées en entrant, 149 équipements, 155-159 sorts / Action /
-- Reaction, 162-167 runes et réserve, 309 état fermé, 316.3 réserve vidée,
-- 340.1 résolution du dernier élément, 349-357 jouer une carte).
--
-- Choix de Bastien (2026-12-13) :
--  * paiement proposé automatiquement par la page, modifiable avant de
--    valider : épuiser une rune = +1 énergie, recycler une rune (dessous du
--    deck de runes, même épuisée) = +1 puissance de son domaine ; le
--    surplus reste dans la réserve, vidée au début de la phase Action ;
--  * sorts posés sur la chaîne (zone 'chaine'), visibles de tous ; leur
--    auteur clique « Résolu » une fois l'effet appliqué à la main → défausse ;
--  * cibles désignées par clic, gardées sur le sort tant qu'il est sur la
--    chaîne (surlignées), notées au journal.
-- Moments : unités, équipements et sorts → son tour, phase Action, chaîne
-- vide ; cartes [Reaction] → à tout moment (hors mulligan) ; [Action] hors
-- de son tour seulement en affrontement (étape D). Emplacement : unité en
-- base ou sur un champ de bataille contrôlé, épuisée ; équipement en base,
-- prêt. Toute entorse passe par p_force (bouton « Forcer » du site), notée.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Colonnes
-- ---------------------------------------------------------------------

alter table public.game_cards drop constraint game_cards_zone_check;
alter table public.game_cards add constraint game_cards_zone_check check (zone in (
  'legende', 'champion', 'deck', 'deck_runes', 'main', 'base', 'runes',
  'champ_bataille', 'defausse', 'bannissement', 'hors_jeu', 'chaine'));
alter table public.game_cards add column targets bigint[];            -- cibles d'un sort sur la chaîne

alter table public.game_players
  add column pool_energy integer not null default 0 check (pool_energy >= 0),
  add column pool_power  jsonb   not null default '{}'::jsonb;          -- { domaine : n } ; 'any' = toute couleur

-- ---------------------------------------------------------------------
-- 2. Fonctions internes
-- ---------------------------------------------------------------------

-- Mot-clé en tête du texte de la carte ([Reaction], [Action]…), lignes de
-- mots-clés comprises : « [Hidden] (…)<br />[Reaction] (…) »
create function public.partie_mot(p_card text, p_mot text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((select text_en ~* ('^\s*(<p>)?\s*(\[[^\]]+\][^<]*<br\s*/?>\s*)*\[' || p_mot || '\]')
                     from public.cards where id = p_card), false)
$$;

create function public.partie_dom_lib(p_dom text)
returns text language sql immutable set search_path = ''
as $$
  select case p_dom when 'fury' then 'Fureur' when 'calm' then 'Calme' when 'mind' then 'Esprit'
    when 'body' then 'Corps' when 'chaos' then 'Chaos' when 'order' then 'Ordre' when 'any' then 'toute couleur'
    else coalesce(p_dom, '?') end
$$;

-- Réserves de tous les joueurs vidées (règles 167 et 316.3)
create function public.partie_vider_reserves(p_game uuid)
returns void language sql security definer set search_path = ''
as $$
  update public.game_players set pool_energy = 0, pool_power = '{}'::jsonb, updated_at = now()
   where game_id = p_game and (pool_energy <> 0 or pool_power <> '{}'::jsonb)
$$;

revoke execute on function public.partie_mot(text, text), public.partie_vider_reserves(uuid)
  from public, anon, authenticated;

-- Début de tour (étape B) : la réserve est vidée en entrant en phase Action
create or replace function public.partie_tour_debut(p_game uuid, p_user uuid)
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
  update public.game_cards set exhausted = false, updated_at = now()
   where game_id = p_game and owner_id = p_user and exhausted
     and zone in ('base', 'champ_bataille', 'runes', 'legende', 'champion');
  update public.games set phase = 'debut' where id = p_game;
  for bf in select id from public.game_cards
             where game_id = p_game and zone = 'champ_bataille' and bf_id is null and controller = p_user order by id loop
    perform public.partie_marquer(p_game, p_user, bf.id, 'tenue');
  end loop;
  if public.partie_victoire(p_game) then return; end if;
  update public.games set phase = 'canalisation' where id = p_game;
  select turns_taken = 0 and p_user is distinct from (select first_player from public.games where id = p_game) into bonus
    from public.game_players where game_id = p_game and user_id = p_user;
  n := case when bonus then 3 else 2 end;
  k := public.partie_canaliser_n(p_game, p_user, n);
  perform public.partie_noter(p_game, p_user, 'evenement',
    format('Canalisation : %s rune%s%s.', k, case when k > 1 then 's' else '' end,
           case when k < n then ' (deck de runes vide)' when bonus then ' (second joueur, premier tour)' else '' end));
  update public.games set phase = 'pioche' where id = p_game;
  perform public.partie_noter(p_game, p_user, 'evenement', 'Pioche : 1 carte.');
  perform public.partie_piocher_n(p_game, p_user, 1);
  if public.partie_victoire(p_game) then return; end if;
  perform public.partie_vider_reserves(p_game);
  update public.games set phase = 'action', updated_at = now() where id = p_game;
  update public.game_players set turns_taken = turns_taken + 1 where game_id = p_game and user_id = p_user;
end;
$$;
revoke execute on function public.partie_tour_debut(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Jouer une carte (règles 349-357)
-- ---------------------------------------------------------------------

create function public.partie_jouer(p_game uuid, p_card bigint, p_zone text, p_bf bigint default null,
                                    p_epuiser bigint[] default '{}', p_recycler bigint[] default '{}',
                                    p_cibles bigint[] default '{}', p_force boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_card, me);
  g public.games;
  c public.cards;
  gp public.game_players;
  ep bigint[] := coalesce(p_epuiser, '{}');
  rc bigint[] := coalesce(p_recycler, '{}');
  tg bigint[] := coalesce(p_cibles, '{}');
  quoi text;
  doms text[];
  reaction boolean;
  need_e int; need_p int;
  pool_e int; pool_p jsonb;
  pay_e int; pay_p int := 0; paye_p jsonb := '{}'::jsonb;
  d text; v int; nx int;
  manque text[] := '{}';
  pos int;
  bf public.game_cards;
  ou text;
  cibles text;
  detail text;
begin
  select * into g from public.games where id = p_game for update;
  if g.status <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  select * into c from public.cards where id = gc.card_id;
  if gc.zone not in ('main', 'champion') then raise exception 'Une carte se joue depuis ta main ou ta zone du Champion.'; end if;
  quoi := case when 'unit' = any (c.card_types) then 'unit' when 'gear' = any (c.card_types) then 'gear'
               when 'spell' = any (c.card_types) then 'spell' end;
  if quoi is null then raise exception 'Seuls les unités, équipements et sorts se jouent.'; end if;
  if g.phase is null and not p_force then raise exception 'Partie lancée avant le moteur de règles.'; end if;
  if g.phase = 'mulligan' and not p_force then raise exception 'Mulligan en cours.'; end if;

  -- Moment (155, 159, 309.1.a)
  reaction := public.partie_mot(c.id, 'Reaction');
  if not p_force and not reaction then
    if g.turn_player is distinct from me then raise exception 'Ce n''est pas ton tour : hors de ton tour, seules les cartes [Reaction] se jouent.'; end if;
    if g.phase <> 'action' then raise exception 'Les cartes se jouent pendant la phase Action.'; end if;
    if exists (select 1 from public.game_cards where game_id = p_game and zone = 'chaine') then
      raise exception 'Un sort attend sur la chaîne : seules les cartes [Reaction] se jouent avant sa résolution.';
    end if;
  end if;

  -- Emplacement (355.2, 149)
  if quoi = 'spell' then
    p_zone := 'chaine'; p_bf := null;
  elsif p_zone = 'base' then
    p_bf := null;
  elsif p_zone = 'champ_bataille' then
    select * into bf from public.game_cards where id = p_bf and game_id = p_game and zone = 'champ_bataille' and bf_id is null;
    if bf.id is null then raise exception 'Champ de bataille introuvable.'; end if;
    if not p_force and quoi = 'gear' then raise exception 'Un équipement se joue dans ta base.'; end if;
    if not p_force and bf.controller is distinct from me then
      raise exception 'Une unité se joue dans ta base ou sur un champ de bataille que tu contrôles.';
    end if;
  else
    raise exception 'Emplacement inconnu.';
  end if;

  -- Cibles : cartes en jeu dans une zone publique (355.8-355.10), pas la carte elle-même
  if cardinality(tg) > 6 or (select count(distinct x) from unnest(tg) x) <> cardinality(tg)
     or exists (select 1 from unnest(tg) t
                 where t = gc.id or not exists (select 1 from public.game_cards o where o.id = t and o.game_id = p_game
                   and o.zone in ('base', 'champ_bataille', 'legende', 'champion', 'defausse', 'chaine'))) then
    raise exception 'Cibles invalides : choisis des cartes en jeu (bases, champs de bataille, Légendes, Champions, défausses, chaîne).';
  end if;

  -- Runes choisies : les siennes, en jeu ; épuiser = prête ; recycler = prête ou épuisée
  if (select count(distinct x) from unnest(ep) x) <> cardinality(ep) or (select count(distinct x) from unnest(rc) x) <> cardinality(rc)
     or (select count(*) from public.game_cards r join public.cards rd on rd.id = r.card_id
          where r.id = any (ep) and r.game_id = p_game and r.owner_id = me and r.zone = 'runes' and not r.exhausted and 'rune' = any (rd.card_types)) <> cardinality(ep)
     or (select count(*) from public.game_cards r join public.cards rd on rd.id = r.card_id
          where r.id = any (rc) and r.game_id = p_game and r.owner_id = me and r.zone = 'runes' and 'rune' = any (rd.card_types)) <> cardinality(rc) then
    raise exception 'Runes invalides : choisis tes runes en jeu (épuiser : runes prêtes).';
  end if;

  -- Réserve (166) : épuiser → énergie, recycler → puissance du domaine de la rune
  select * into gp from public.game_players where game_id = p_game and user_id = me for update;
  pool_e := gp.pool_energy + cardinality(ep);
  pool_p := gp.pool_power;
  for d in select coalesce(rd.domains[1], 'any') from public.game_cards r join public.cards rd on rd.id = r.card_id where r.id = any (rc) loop
    pool_p := jsonb_set(pool_p, array[d], to_jsonb(coalesce((pool_p ->> d)::int, 0) + 1));
  end loop;
  if cardinality(ep) > 0 then
    update public.game_cards set exhausted = true, updated_at = now() where id = any (ep);
  end if;
  if cardinality(rc) > 0 then
    update public.game_cards gc2 set zone = 'deck_runes', exhausted = false, position = x.base + x.n, updated_at = now()
      from (select r.id, row_number() over (order by r.position, r.id) n,
                   (select coalesce(max(position), 0) from public.game_cards where game_id = p_game and owner_id = me and zone = 'deck_runes') base
              from public.game_cards r where r.id = any (rc)) x
     where gc2.id = x.id;
  end if;

  -- Paiement (357) : énergie, puis puissance des domaines de la carte (toute couleur en dernier)
  need_e := greatest(coalesce(c.energy, 0), 0);
  need_p := greatest(coalesce(c.power, 0), 0);
  doms := array(select x from unnest(c.domains) x where x <> 'colorless');
  pay_e := least(need_e, pool_e);
  pool_e := pool_e - pay_e;
  if need_e > pay_e then manque := manque || format('%s énergie', need_e - pay_e); end if;
  for d in select k from jsonb_object_keys(pool_p) k
            order by (k = 'any'), (cardinality(doms) > 0 and not (k = any (doms))), k loop
    exit when pay_p >= need_p;
    continue when d <> 'any' and cardinality(doms) > 0 and not (d = any (doms));
    v := coalesce((pool_p ->> d)::int, 0);
    nx := least(v, need_p - pay_p);
    if nx > 0 then
      pool_p := case when v - nx = 0 then pool_p - d else jsonb_set(pool_p, array[d], to_jsonb(v - nx)) end;
      paye_p := jsonb_set(paye_p, array[d], to_jsonb(nx));
      pay_p := pay_p + nx;
    end if;
  end loop;
  if need_p > pay_p then
    manque := manque || format('%s puissance %s', need_p - pay_p,
      coalesce((select string_agg(public.partie_dom_lib(x), ' ou ') from unnest(doms) x), 'toute couleur'));
  end if;
  if cardinality(manque) > 0 and not p_force then
    raise exception 'Ressources insuffisantes : il manque %.', array_to_string(manque, ' et ');
  end if;
  update public.game_players set pool_energy = pool_e, pool_power = pool_p, updated_at = now()
   where game_id = p_game and user_id = me;

  -- La carte entre en jeu (143.4 unités épuisées ; 149.1 équipements prêts) ou va sur la chaîne
  if p_zone = 'chaine' then
    select coalesce(max(position), 0) + 1 into pos from public.game_cards where game_id = p_game and zone = 'chaine';
  else
    select coalesce(max(position), 0) + 1 into pos from public.game_cards where game_id = p_game and owner_id = me and zone = p_zone;
  end if;
  update public.game_cards set zone = p_zone, bf_id = p_bf, position = pos, exhausted = (quoi = 'unit'),
      damage = 0, attached_to = null, face_down = false, revealed = false,
      targets = case when p_zone = 'chaine' and cardinality(tg) > 0 then tg end, updated_at = now()
    where id = gc.id;

  -- Journal
  ou := case p_zone when 'chaine' then 'sur la chaîne' when 'base' then 'en base'
             else 'sur ' || public.partie_nom(bf.card_id) end;
  select string_agg(case when o.face_down then 'une carte face cachée' else public.partie_nom(o.card_id) end
                    || case when o.owner_id <> me then format(' (%s)', public.partie_pseudo(o.owner_id)) else '' end, ', ' order by t.i)
    into cibles
    from unnest(tg) with ordinality t(id, i) join public.game_cards o on o.id = t.id;
  detail := concat_ws(', ',
    case when need_e > 0 or need_p = 0 then format('%s énergie', pay_e) end,
    (select string_agg(format('%s %s', value, public.partie_dom_lib(key)), ', ') from jsonb_each_text(paye_p)));
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s joue %s %s (%s%s)%s%s.', public.partie_pseudo(me), c.name_en, ou, detail,
           case when cardinality(ep) + cardinality(rc) > 0
                then ' ; runes : ' || concat_ws(', ',
                  case when cardinality(ep) > 0 then format('%s épuisée%s', cardinality(ep), case when cardinality(ep) > 1 then 's' else '' end) end,
                  case when cardinality(rc) > 0 then format('%s recyclée%s', cardinality(rc), case when cardinality(rc) > 1 then 's' else '' end) end)
                else '' end,
           case when cibles is not null then ' — cibles : ' || cibles else '' end,
           case when cardinality(manque) > 0 then format(' — coût non payé : %s', array_to_string(manque, ' et ')) else '' end),
    p_force);
  perform public.partie_apres(p_game, me);
  return jsonb_build_object('energie', pay_e, 'puissance', paye_p, 'reserve_energie', pool_e, 'reserve_puissance', pool_p);
end;
$$;

-- Résoudre un sort de la chaîne (effet appliqué à la main d'ici l'étape F) :
-- le dernier ajouté se résout en premier (340.1), puis il va à la défausse (157)
create function public.partie_resoudre(p_game uuid, p_card bigint, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_card, me);
begin
  if gc.zone <> 'chaine' then raise exception 'Cette carte n''est pas sur la chaîne.'; end if;
  if not p_force and exists (select 1 from public.game_cards where game_id = p_game and zone = 'chaine' and position > gc.position) then
    raise exception 'Le dernier sort ajouté à la chaîne se résout d''abord.';
  end if;
  update public.game_cards set zone = 'defausse', targets = null, bf_id = null, exhausted = false, updated_at = now(),
      position = (select coalesce(max(position), 0) + 1 from public.game_cards where game_id = p_game and owner_id = me and zone = 'defausse')
    where id = gc.id;
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s résout %s (effet appliqué à la main), puis le met dans sa défausse.', public.partie_pseudo(me), public.partie_nom(gc.card_id)),
    p_force);
  perform public.partie_apres(p_game, me);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Lecture de l'état : cibles des sorts de la chaîne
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
                 'ctrl', gc.controller, 'scored', gc.scored, 'tg', gc.targets)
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

-- Un geste qui sort une carte de la chaîne efface ses cibles
create function public.partie_cibles_effacer()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.zone <> 'chaine' then new.targets := null; end if;
  return new;
end;
$$;
create trigger game_cards_cibles before update of zone on public.game_cards
  for each row when (old.zone = 'chaine') execute function public.partie_cibles_effacer();

revoke execute on function
  public.partie_jouer(uuid, bigint, text, bigint, bigint[], bigint[], bigint[], boolean),
  public.partie_resoudre(uuid, bigint, boolean)
  from public, anon;
grant execute on function
  public.partie_jouer(uuid, bigint, text, bigint, bigint[], bigint[], bigint[], boolean),
  public.partie_resoudre(uuid, bigint, boolean)
  to authenticated;

commit;
