-- =====================================================================
-- Rift+ (dépôt RiftCopains) — plateau en ligne, étape D : déplacements,
-- affrontements, combats, chaîne et priorité
-- À exécuter une seule fois dans Supabase > SQL Editor > New query,
-- APRÈS migration_plateau_jouer.sql (étape C).
--
-- Référence : Core Rules officielles du 9 octobre 2026 (142-144 unités,
-- dégâts, déplacement standard ; 190 contrôle et contestation ; 308-313
-- états du tour, priorité, focus ; 318-323 nettoyages ; 328-340 chaîne ;
-- 341-348 affrontements ; 418 dégâts ; 429 destruction ; 447-460
-- déplacement et rappel ; 461-468 combat ; 470-473 points).
--
-- Choix de Bastien (2026-12-13) :
--  * priorité stricte sur la chaîne : bouton « Passer » ; quand les deux
--    joueurs ont passé à la suite, le dernier sort se résout : son auteur
--    applique l'effet à la main puis clique « Résolu » (remplace le
--    « Résolu » libre de l'étape C) ;
--  * combat : répartition des dégâts proposée par la page, modifiable,
--    validée par l'attaquant puis par le défenseur ; dégâts infligés
--    ensemble, morts, rappel et conquête automatiques ;
--  * gestes « Puissance +1 / −1 (ce tour) » et « Dégâts +1 / −1 » sur une
--    unité ; bonus de Puissance des équipements attachés compté quand la
--    donnée Riot (mightBonus) existe ;
--  * gestes manuels toujours libres, notés ; seuls jouer une carte,
--    déplacer une unité et passer suivent la priorité et le focus.
--
-- Fonctionnement :
--  * déplacement standard (144) : son tour, phase Action, ni chaîne ni
--    affrontement ; unités prêtes épuisées ; base → champ de bataille ou
--    champ → base (champ → champ : mot-clé Ganking, étape E) ;
--  * nettoyage après chaque action (323) : unités aux dégâts mortels
--    détruites, contrôle perdu sans unité, équipements non attachés d'un
--    champ rappelés en base, contestation, puis ouverture d'un affrontement
--    (champ vide ou non contrôlé) ou d'un combat (unités adverses) ;
--  * le contrôle ne change plus à l'arrivée d'une unité (étape B) : il
--    s'établit à la fin de l'affrontement ou du combat (190.4, 348.2, 468.5) ;
--  * affrontement : le joueur qui a contesté a le focus ; cartes [Action] et
--    [Reaction] seulement ; quand les deux joueurs passent à la suite, il se
--    termine (combat : étape des dégâts) ;
--  * combat (467-468) : chaque camp additionne la Puissance de ses unités et
--    la répartit (dégâts mortels sur une unité avant la suivante) ; dégâts
--    infligés ensemble ; unités détruites ; toutes les unités soignées ;
--    attaquants rappelés si des défenseurs restent ; le seul camp qui garde
--    des unités prend le contrôle (conquête s'il n'a pas marqué ce champ).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Colonnes
-- ---------------------------------------------------------------------

alter table public.games
  add column priority  uuid references public.profiles (id) on delete set null,  -- priorité (chaîne, affrontement)
  add column focus     uuid references public.profiles (id) on delete set null,  -- focus (affrontement)
  add column passes    integer not null default 0,                              -- passes consécutives
  add column resolving bigint,                                                  -- sort de la chaîne en résolution
  add column sd_bf     bigint,                                                  -- champ de l'affrontement en cours
  add column sd_combat boolean not null default false,                          -- l'affrontement est un combat
  add column sd_step   text check (sd_step in ('affrontement', 'attribution')),
  add column attacker  uuid references public.profiles (id) on delete set null,
  add column defender  uuid references public.profiles (id) on delete set null,
  add column assign    jsonb not null default '{}'::jsonb;                      -- { joueur : { carte : dégâts } }

alter table public.game_cards
  add column contested_by uuid references public.profiles (id) on delete set null,  -- champ contesté par
  add column might_mod    integer not null default 0;                               -- Puissance ± (ce tour)

-- ---------------------------------------------------------------------
-- 2. Puissance, dégâts mortels, destruction
-- ---------------------------------------------------------------------

-- Bonus de Puissance d'un équipement (donnée Riot « mightBonus », gardée dans cards.source)
create function public.partie_bonus(p_card text)
returns int language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select substring(case jsonb_typeof(b) when 'object' then coalesce(b ->> 'value', b ->> 'id', b ->> 'label')
                                          else b #>> '{}' end from '-?[0-9]+')::int
      from (select source -> 'riot' -> 'mightBonus' b from public.cards where id = p_card) x
     where b is not null and jsonb_typeof(b) <> 'null'), 0)
$$;

-- Puissance d'une unité : imprimée + modificateur du tour + équipements attachés (jamais sous 0, 143.2.c)
create function public.partie_puissance(p_gc bigint)
returns int language sql stable security definer set search_path = ''
as $$
  select greatest(0, coalesce(c.might, 0) + gc.might_mod
           + coalesce((select sum(public.partie_bonus(e.card_id)) from public.game_cards e where e.attached_to = gc.id), 0))::int
    from public.game_cards gc join public.cards c on c.id = gc.card_id
   where gc.id = p_gc
$$;

-- Dégâts qu'il faut encore infliger pour détruire l'unité (142.4 : au moins 1)
create function public.partie_letal(p_gc bigint)
returns int language sql stable security definer set search_path = ''
as $$
  select greatest(greatest(public.partie_puissance(gc.id), 1) - gc.damage, 1)
    from public.game_cards gc where gc.id = p_gc
$$;

-- Unités face visible d'un joueur sur un champ de bataille
create function public.partie_unites(p_game uuid, p_bf bigint, p_user uuid)
returns int language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.game_cards gc join public.cards c on c.id = gc.card_id
   where gc.game_id = p_game and gc.zone = 'champ_bataille' and gc.bf_id = p_bf
     and (p_user is null or gc.owner_id = p_user) and not gc.face_down and 'unit' = any (c.card_types)
$$;

-- Destruction des unités aux dégâts mortels (323.3a, 429) ; leurs équipements
-- se détachent et retournent en base (rappel, 459). Renvoie le nombre détruit.
create function public.partie_tuer(p_game uuid)
returns int language plpgsql security definer set search_path = ''
as $$
declare
  u record;
  k int := 0;
begin
  for u in select gc.id, gc.owner_id, gc.card_id, gc.bf_id, gc.zone
             from public.game_cards gc
            where gc.game_id = p_game and gc.zone in ('base', 'champ_bataille') and gc.damage > 0
            order by gc.id loop
    continue when not exists (select 1 from public.game_cards x join public.cards c on c.id = x.card_id
                               where x.id = u.id and x.game_id = p_game and x.zone in ('base', 'champ_bataille')
                                 and 'unit' = any (c.card_types) and not x.face_down
                                 and x.damage > 0 and x.damage >= greatest(public.partie_puissance(x.id), 1));
    update public.game_cards set attached_to = null, zone = 'base', bf_id = null, updated_at = now() where attached_to = u.id;
    update public.game_cards set zone = 'defausse', bf_id = null, damage = 0, might_mod = 0, exhausted = false,
        face_down = false, revealed = false, updated_at = now(),
        position = (select coalesce(max(position), 0) + 1 from public.game_cards where game_id = p_game and owner_id = u.owner_id and zone = 'defausse')
      where id = u.id;
    perform public.partie_noter(p_game, u.owner_id, 'evenement',
      format('%s (%s) est détruit%s (dégâts mortels).', public.partie_nom(u.card_id), public.partie_pseudo(u.owner_id),
             case when u.zone = 'champ_bataille' then ' sur ' || public.partie_zone_lib('champ_bataille', u.bf_id) else ' en base' end));
    k := k + 1;
  end loop;
  return k;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Affrontements et combats
-- ---------------------------------------------------------------------

-- Ouvre un affrontement (ou un combat) sur un champ contesté (323.9-323.10, 344-345, 466)
create function public.partie_ouvrir(p_game uuid, p_bf bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  bf public.game_cards;
  att uuid;
  def uuid;
  combat boolean;
begin
  select * into bf from public.game_cards where id = p_bf;
  att := bf.contested_by;
  def := public.partie_autre(p_game, att);
  combat := public.partie_unites(p_game, p_bf, att) > 0 and public.partie_unites(p_game, p_bf, def) > 0;
  update public.games set sd_bf = p_bf, sd_combat = combat, sd_step = 'affrontement', focus = att, priority = att, passes = 0,
      attacker = case when combat then att end, defender = case when combat then def end, assign = '{}'::jsonb, updated_at = now()
   where id = p_game;
  perform public.partie_noter(p_game, att, 'evenement',
    case when combat
      then format('Combat sur %s : %s attaque, %s défend. Affrontement : %s a le focus (cartes [Action] et [Reaction]).',
                  public.partie_nom(bf.card_id), public.partie_pseudo(att), public.partie_pseudo(def), public.partie_pseudo(att))
      else format('Affrontement sur %s : %s a le focus (cartes [Action] et [Reaction] ; passer deux fois de suite le termine).',
                  public.partie_nom(bf.card_id), public.partie_pseudo(att)) end);
end;
$$;

-- Total de Puissance d'un camp et cibles possibles sur le champ du combat
create function public.partie_camp(p_game uuid, p_bf bigint, p_user uuid)
returns table (id bigint, puissance int, letal int, pos int)
language sql stable security definer set search_path = ''
as $$
  select gc.id, public.partie_puissance(gc.id), public.partie_letal(gc.id), gc.position
    from public.game_cards gc join public.cards c on c.id = gc.card_id
   where gc.game_id = p_game and gc.zone = 'champ_bataille' and gc.bf_id = p_bf and gc.owner_id = p_user
     and not gc.face_down and 'unit' = any (c.card_types)
   order by gc.position, gc.id
$$;

-- Fin de l'affrontement : combat → étape des dégâts ; sinon contrôle (348.2)
create function public.partie_affrontement_fin(p_game uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  g public.games;
  bf public.game_cards;
  qui uuid[];
  side uuid;
  opp uuid;
  tot int;
  auto jsonb := '{}'::jsonb;
begin
  select * into g from public.games where id = p_game for update;
  select * into bf from public.game_cards where id = g.sd_bf for update;
  if g.sd_combat then
    -- Étape des dégâts (467) : sans choix possible (0 Puissance ou une seule unité en face), répartition automatique
    foreach side in array array[g.attacker, g.defender] loop
      opp := case when side = g.attacker then g.defender else g.attacker end;
      select coalesce(sum(puissance), 0) into tot from public.partie_camp(p_game, g.sd_bf, side);
      if tot = 0 or (select count(*) from public.partie_camp(p_game, g.sd_bf, opp)) <= 1 then
        auto := auto || jsonb_build_object(side::text,
          coalesce((select jsonb_object_agg(id::text, tot) from public.partie_camp(p_game, g.sd_bf, opp) where tot > 0), '{}'::jsonb));
      end if;
    end loop;
    update public.games set sd_step = 'attribution', focus = null, priority = null, passes = 0, assign = auto, updated_at = now()
     where id = p_game;
    perform public.partie_noter(p_game, g.attacker, 'evenement',
      format('Combat sur %s : les deux joueurs passent ; répartition des dégâts (%s d''abord).',
             public.partie_nom(bf.card_id), public.partie_pseudo(g.attacker)));
    if (select count(*) from jsonb_object_keys(auto)) = 2 then perform public.partie_combat_degats(p_game); end if;
    return;
  end if;
  select array_agg(distinct gc.owner_id) into qui
    from public.game_cards gc join public.cards c on c.id = gc.card_id
   where gc.game_id = p_game and gc.zone = 'champ_bataille' and gc.bf_id = g.sd_bf and not gc.face_down and 'unit' = any (c.card_types);
  update public.games set sd_bf = null, sd_combat = false, sd_step = null, focus = null, priority = null, passes = 0,
      attacker = null, defender = null, assign = '{}'::jsonb, updated_at = now() where id = p_game;
  update public.game_cards set contested_by = null, updated_at = now() where id = bf.id;
  if cardinality(qui) = 1 and qui[1] is distinct from bf.controller then
    update public.game_cards set controller = qui[1], updated_at = now() where id = bf.id;
    perform public.partie_noter(p_game, qui[1], 'evenement',
      format('Fin de l''affrontement : %s prend le contrôle de %s.', public.partie_pseudo(qui[1]), public.partie_nom(bf.card_id)));
    perform public.partie_marquer(p_game, qui[1], bf.id, 'conquete');
  else
    perform public.partie_noter(p_game, g.turn_player, 'evenement',
      format('Fin de l''affrontement sur %s : contrôle inchangé.', public.partie_nom(bf.card_id)));
  end if;
end;
$$;

-- Dégâts du combat infligés ensemble, puis nettoyage du combat (467.2.d, 468)
create function public.partie_combat_degats(p_game uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  g public.games;
  bf public.game_cards;
  side uuid;
  detail text[] := '{}';
  txt text;
  na int; nd int;
  gagnant uuid;
  rappel boolean := false;
begin
  select * into g from public.games where id = p_game for update;
  select * into bf from public.game_cards where id = g.sd_bf for update;
  foreach side in array array[g.attacker, g.defender] loop
    select string_agg(format('%s : %s', public.partie_nom(gc.card_id), (x.value)::int), ', ' order by gc.position, gc.id)
      into txt
      from jsonb_each_text(coalesce(g.assign -> side::text, '{}'::jsonb)) x
      join public.game_cards gc on gc.id = x.key::bigint and gc.game_id = p_game
     where (x.value)::int > 0;
    detail := detail || format('%s inflige %s', public.partie_pseudo(side), coalesce(txt, 'aucun dégât'));
    update public.game_cards gc set damage = gc.damage + (x.value)::int, updated_at = now()
      from jsonb_each_text(coalesce(g.assign -> side::text, '{}'::jsonb)) x
     where gc.id = x.key::bigint and gc.game_id = p_game and gc.zone = 'champ_bataille' and gc.bf_id = g.sd_bf and (x.value)::int > 0;
  end loop;
  perform public.partie_noter(p_game, g.attacker, 'evenement',
    format('Combat sur %s — dégâts : %s.', public.partie_nom(bf.card_id), array_to_string(detail, ' ; ')));
  -- Nettoyage du combat : destructions, soin de toutes les unités, rappel des attaquants si des défenseurs restent
  perform public.partie_tuer(p_game);
  update public.game_cards set damage = 0, updated_at = now() where game_id = p_game and damage > 0;
  na := public.partie_unites(p_game, g.sd_bf, g.attacker);
  nd := public.partie_unites(p_game, g.sd_bf, g.defender);
  if na > 0 and nd > 0 then
    rappel := true;
    update public.game_cards gc set zone = 'base', bf_id = null, position = 1000 + gc.position, updated_at = now()
      from public.cards c
     where c.id = gc.card_id and gc.game_id = p_game and gc.zone = 'champ_bataille' and gc.bf_id = g.sd_bf
       and gc.owner_id = g.attacker and not gc.face_down and 'unit' = any (c.card_types);
    update public.game_cards e set zone = 'base', bf_id = null, updated_at = now()
      from public.game_cards u where e.attached_to = u.id and u.game_id = p_game and u.owner_id = g.attacker and u.zone = 'base' and e.zone <> 'base';
    na := 0;
  end if;
  update public.games set sd_bf = null, sd_combat = false, sd_step = null, focus = null, priority = null, passes = 0,
      attacker = null, defender = null, assign = '{}'::jsonb, updated_at = now() where id = p_game;
  update public.game_cards set contested_by = null, updated_at = now() where id = bf.id;
  gagnant := case when na > 0 and nd = 0 then g.attacker when nd > 0 and na = 0 then g.defender end;
  if gagnant is null then
    if not rappel then update public.game_cards set controller = null, updated_at = now() where id = bf.id; end if;
    perform public.partie_noter(p_game, g.attacker, 'evenement',
      format('Fin du combat sur %s : %s.', public.partie_nom(bf.card_id),
             case when rappel then format('aucun vainqueur, les attaquants de %s retournent en base', public.partie_pseudo(g.attacker))
                  else 'plus aucune unité, le champ n''est plus contrôlé' end));
  else
    perform public.partie_noter(p_game, gagnant, 'evenement',
      format('Fin du combat sur %s : %s gagne%s.', public.partie_nom(bf.card_id), public.partie_pseudo(gagnant),
             case when rappel then format(' ; les attaquants de %s retournent en base', public.partie_pseudo(g.attacker)) else '' end));
    if bf.controller is distinct from gagnant then
      update public.game_cards set controller = gagnant, updated_at = now() where id = bf.id;
      perform public.partie_noter(p_game, gagnant, 'evenement',
        format('%s prend le contrôle de %s.', public.partie_pseudo(gagnant), public.partie_nom(bf.card_id)));
      perform public.partie_marquer(p_game, gagnant, bf.id, 'conquete');
    end if;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Nettoyage après chaque action (323) — remplace le contrôle de l'étape B
-- ---------------------------------------------------------------------

create or replace function public.partie_controle(p_game uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  g public.games;
  bf record;
  qui uuid[];
  top public.game_cards;
  tour int := 0;
  change boolean := true;
begin
  if (select status <> 'en_cours' or phase is null or phase = 'mulligan' from public.games where id = p_game) then return; end if;
  while change and tour < 6 loop
    change := false; tour := tour + 1;
    select * into g from public.games where id = p_game for update;
    -- Destructions (dégâts mortels), sauf pendant la répartition des dégâts d'un combat
    if g.sd_step is distinct from 'attribution' and public.partie_tuer(p_game) > 0 then change := true; end if;
    for bf in select * from public.game_cards where game_id = p_game and zone = 'champ_bataille' and bf_id is null order by id for update loop
      -- Contrôle perdu sans unité, hors affrontement sur ce champ (190.4.c, 323.4)
      if bf.controller is not null and g.sd_bf is distinct from bf.id and public.partie_unites(p_game, bf.id, bf.controller) = 0 then
        update public.game_cards set controller = null, updated_at = now() where id = bf.id;
        perform public.partie_noter(p_game, bf.controller, 'evenement',
          format('%s n''est plus contrôlé (aucune unité).', public.partie_nom(bf.card_id)));
        bf.controller := null; change := true;
      end if;
      -- Équipements non attachés rappelés en base (323.5, 459)
      update public.game_cards e set zone = 'base', bf_id = null, updated_at = now()
        from public.cards c
       where c.id = e.card_id and e.game_id = p_game and e.zone = 'champ_bataille' and e.bf_id = bf.id
         and e.attached_to is null and not e.face_down and 'gear' = any (c.card_types);
      -- Contestation (190.3, 323.8a) : unités d'un joueur qui ne contrôle pas le champ
      if bf.contested_by is null then
        select array_agg(distinct gc.owner_id order by gc.owner_id) into qui
          from public.game_cards gc join public.cards c on c.id = gc.card_id
         where gc.game_id = p_game and gc.zone = 'champ_bataille' and gc.bf_id = bf.id and not gc.face_down
           and 'unit' = any (c.card_types) and gc.owner_id is distinct from bf.controller;
        if qui is not null then
          update public.game_cards set contested_by = case when g.turn_player = any (qui) then g.turn_player else qui[1] end, updated_at = now()
           where id = bf.id;
          change := true;
        end if;
      -- Fin de la contestation (323.8) : plus d'unité du joueur qui conteste, hors affrontement sur ce champ
      elsif g.sd_bf is distinct from bf.id and public.partie_unites(p_game, bf.id, bf.contested_by) = 0 then
        update public.game_cards set contested_by = null, updated_at = now() where id = bf.id;
        change := true;
      end if;
    end loop;
    select * into g from public.games where id = p_game;
    -- Affrontement en cours devenu combat (316.8.b.1.a, 323.10a)
    if g.sd_bf is not null and not g.sd_combat and g.sd_step = 'affrontement'
       and (select count(distinct gc.owner_id) from public.game_cards gc join public.cards c on c.id = gc.card_id
             where gc.game_id = p_game and gc.zone = 'champ_bataille' and gc.bf_id = g.sd_bf and not gc.face_down and 'unit' = any (c.card_types)) = 2 then
      select * into top from public.game_cards where id = g.sd_bf;
      update public.games set sd_combat = true, attacker = coalesce(top.contested_by, g.focus),
          defender = public.partie_autre(p_game, coalesce(top.contested_by, g.focus)), updated_at = now() where id = p_game;
      perform public.partie_noter(p_game, coalesce(top.contested_by, g.focus), 'evenement',
        format('L''affrontement sur %s devient un combat : %s attaque.', public.partie_nom(top.card_id), public.partie_pseudo(coalesce(top.contested_by, g.focus))));
      change := true;
    end if;
    -- Ouverture d'un affrontement : phase Action, ni chaîne ni affrontement (323.9-323.10)
    if g.sd_bf is null and g.phase = 'action' and g.resolving is null
       and not exists (select 1 from public.game_cards where game_id = p_game and zone = 'chaine') then
      select * into top from public.game_cards b
       where b.game_id = p_game and b.zone = 'champ_bataille' and b.bf_id is null and b.contested_by is not null
       order by (select count(distinct gc.owner_id) from public.game_cards gc join public.cards c on c.id = gc.card_id
                  where gc.game_id = p_game and gc.zone = 'champ_bataille' and gc.bf_id = b.id and not gc.face_down and 'unit' = any (c.card_types)), b.id
       limit 1;
      if top.id is not null then perform public.partie_ouvrir(p_game, top.id); change := true; end if;
    end if;
  end loop;
  -- Cohérence de la priorité (sort sorti de la chaîne par un geste, etc.)
  select * into g from public.games where id = p_game for update;
  if g.resolving is not null and not exists (select 1 from public.game_cards where id = g.resolving and zone = 'chaine') then
    g.resolving := null;
    update public.games set resolving = null, passes = 0 where id = p_game;
  end if;
  if g.resolving is null and g.sd_step is distinct from 'attribution' then
    select * into top from public.game_cards where game_id = p_game and zone = 'chaine' order by position desc, id desc limit 1;
    if top.id is not null and g.priority is null then
      update public.games set priority = top.owner_id, passes = 0 where id = p_game;
    elsif top.id is null and g.sd_bf is not null and g.priority is distinct from g.focus then
      update public.games set priority = g.focus where id = p_game;
    elsif top.id is null and g.sd_bf is null and g.priority is not null then
      update public.games set priority = null, passes = 0 where id = p_game;
    end if;
  end if;
end;
$$;

revoke execute on function
  public.partie_bonus(text), public.partie_puissance(bigint), public.partie_letal(bigint),
  public.partie_unites(uuid, bigint, uuid), public.partie_tuer(uuid), public.partie_ouvrir(uuid, bigint),
  public.partie_camp(uuid, bigint, uuid), public.partie_affrontement_fin(uuid), public.partie_combat_degats(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Priorité : qui peut agir maintenant (310, 312-313)
-- ---------------------------------------------------------------------

-- Raison du refus, ou null si p_user peut agir (jouer, déplacer, passer)
create function public.partie_attente(p_game uuid, p_user uuid)
returns text language plpgsql stable security definer set search_path = ''
as $$
declare
  g public.games;
  chaine boolean;
begin
  select * into g from public.games where id = p_game;
  chaine := exists (select 1 from public.game_cards where game_id = p_game and zone = 'chaine');
  if g.resolving is not null then
    return format('%s se résout : %s applique son effet puis clique « Résolu ».',
                  public.partie_nom((select card_id from public.game_cards where id = g.resolving)),
                  public.partie_pseudo((select owner_id from public.game_cards where id = g.resolving)));
  end if;
  if g.sd_step = 'attribution' then return 'Répartition des dégâts du combat en cours.'; end if;
  if chaine or g.sd_bf is not null then
    if g.priority is distinct from p_user then
      return format('C''est à %s %s.', public.partie_pseudo(g.priority),
                    case when chaine then 'de répondre ou de passer (priorité)' else 'de jouer ou de passer (focus de l''affrontement)' end);
    end if;
    return null;
  end if;
  if g.turn_player is distinct from p_user then
    return 'Ce n''est pas ton tour : tu joues quand tu as la priorité (réponse à un sort) ou le focus (affrontement).';
  end if;
  if g.phase is distinct from 'action' then return 'Les actions se font pendant la phase Action.'; end if;
  return null;
end;
$$;
revoke execute on function public.partie_attente(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 6. Actions des joueurs
-- ---------------------------------------------------------------------

-- Passer la priorité (chaîne) ou le focus (affrontement) — 338-340, 347
create function public.partie_passer(p_game uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  g public.games;
  autre uuid := public.partie_autre(p_game, me);
  attente text;
  top public.game_cards;
  n int;
begin
  select * into g from public.games where id = p_game for update;
  if g.status <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  attente := public.partie_attente(p_game, me);
  if attente is not null then raise exception '%', attente; end if;
  select * into top from public.game_cards where game_id = p_game and zone = 'chaine' order by position desc, id desc limit 1;
  if top.id is null and g.sd_bf is null then
    raise exception 'Rien à passer : pour finir ton tour, utilise « Passer le tour ».';
  end if;
  n := g.passes + 1;
  if top.id is not null then
    if n >= 2 then
      update public.games set resolving = top.id, priority = null, passes = 0, updated_at = now() where id = p_game;
      perform public.partie_noter(p_game, me, 'evenement',
        format('Les deux joueurs passent : %s se résout — %s applique son effet puis clique « Résolu ».',
               public.partie_nom(top.card_id), public.partie_pseudo(top.owner_id)));
    else
      update public.games set priority = autre, passes = n, updated_at = now() where id = p_game;
      perform public.partie_noter(p_game, me, 'geste', format('%s passe la priorité à %s.', public.partie_pseudo(me), public.partie_pseudo(autre)));
    end if;
  else
    perform public.partie_noter(p_game, me, 'geste', format('%s passe (affrontement).', public.partie_pseudo(me)));
    if n >= 2 then
      perform public.partie_affrontement_fin(p_game);
    else
      update public.games set focus = autre, priority = autre, passes = n, updated_at = now() where id = p_game;
    end if;
  end if;
  perform public.partie_apres(p_game, me);
end;
$$;

-- Déplacement standard (144) : une ou plusieurs unités vers une même destination
create function public.partie_bouger(p_game uuid, p_cartes bigint[], p_zone text, p_bf bigint default null, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  g public.games;
  ids bigint[] := coalesce(p_cartes, '{}');
  attente text;
  u record;
  noms text;
  origines text;
begin
  select * into g from public.games where id = p_game for update;
  if g.status <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  if cardinality(ids) = 0 then raise exception 'Choisis au moins une unité.'; end if;
  if (select count(*) from public.game_cards gc join public.cards c on c.id = gc.card_id
       where gc.id = any (ids) and gc.game_id = p_game and gc.owner_id = me and gc.zone in ('base', 'champ_bataille')
         and not gc.face_down and 'unit' = any (c.card_types)) <> (select count(distinct x) from unnest(ids) x)
     or (select count(distinct x) from unnest(ids) x) <> cardinality(ids) then
    raise exception 'Seules tes unités en jeu (face visible, en base ou sur un champ de bataille) se déplacent.';
  end if;
  if p_zone = 'base' then
    p_bf := null;
  elsif p_zone = 'champ_bataille' then
    if p_bf is null or not exists (select 1 from public.game_cards where id = p_bf and game_id = p_game and zone = 'champ_bataille' and bf_id is null) then
      raise exception 'Champ de bataille introuvable.';
    end if;
  else
    raise exception 'Destination : ta base ou un champ de bataille.';
  end if;
  if exists (select 1 from public.game_cards where id = any (ids) and zone = p_zone and bf_id is not distinct from p_bf) then
    raise exception 'Une des unités est déjà à cet endroit.';
  end if;
  if not p_force then
    if g.phase = 'mulligan' then raise exception 'Mulligan en cours.'; end if;
    if g.sd_bf is not null or exists (select 1 from public.game_cards where game_id = p_game and zone = 'chaine') then
      raise exception 'Pas de déplacement pendant un affrontement ou quand un sort attend sur la chaîne (règle 144.1).';
    end if;
    attente := public.partie_attente(p_game, me);
    if attente is not null then raise exception '%', attente; end if;
    if exists (select 1 from public.game_cards where id = any (ids) and exhausted) then
      raise exception 'Une unité épuisée ne se déplace pas : le déplacement épuise l''unité (règle 144.2).';
    end if;
    if p_zone = 'champ_bataille' and exists (select 1 from public.game_cards where id = any (ids) and zone = 'champ_bataille') then
      raise exception 'D''un champ de bataille à un autre, il faut le mot-clé [Ganking] (étape E) : passe par ta base.';
    end if;
  end if;
  select string_agg(public.partie_nom(card_id), ', ' order by position, id),
         string_agg(distinct public.partie_zone_lib(zone, bf_id), ' et ')
    into noms, origines from public.game_cards where id = any (ids);
  update public.game_cards gc set exhausted = true, zone = p_zone, bf_id = p_bf, updated_at = now(),
      position = x.base + x.n
    from (select y.id, row_number() over (order by y.position, y.id) n,
                 (select coalesce(max(position), 0) from public.game_cards where game_id = p_game and owner_id = me and zone = p_zone) base
            from public.game_cards y where y.id = any (ids)) x
   where gc.id = x.id;
  update public.game_cards set zone = p_zone, bf_id = p_bf, updated_at = now() where attached_to = any (ids);
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s déplace %s : %s → %s.', public.partie_pseudo(me), noms, origines, public.partie_zone_lib(p_zone, p_bf)), p_force);
  perform public.partie_apres(p_game, me);
end;
$$;

-- Répartition des dégâts d'un combat (467.2.c) : p_rep = { id de l'unité adverse : dégâts }
create function public.partie_attribuer(p_game uuid, p_rep jsonb, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  g public.games;
  opp uuid;
  tot int;
  s int;
  rep jsonb := '{}'::jsonb;
  txt text;
begin
  select * into g from public.games where id = p_game for update;
  if g.sd_step is distinct from 'attribution' then raise exception 'Pas de répartition de dégâts en cours.'; end if;
  if me is distinct from g.attacker and me is distinct from g.defender then raise exception 'Tu ne participes pas à ce combat.'; end if;
  if g.assign ? me::text then raise exception 'Ta répartition est déjà validée.'; end if;
  if not p_force and me = g.defender and not (g.assign ? g.attacker::text) then
    raise exception 'L''attaquant répartit ses dégâts d''abord (règle 467.2.c).';
  end if;
  opp := case when me = g.attacker then g.defender else g.attacker end;
  if jsonb_typeof(coalesce(p_rep, '{}'::jsonb)) <> 'object'
     or exists (select 1 from jsonb_each_text(coalesce(p_rep, '{}'::jsonb)) x
                 where x.value !~ '^[0-9]+$' or x.key !~ '^[0-9]+$'
                    or not exists (select 1 from public.partie_camp(p_game, g.sd_bf, opp) u where u.id = x.key::bigint)) then
    raise exception 'Répartition invalide : des dégâts (nombres positifs) sur les unités adverses du combat.';
  end if;
  select coalesce(jsonb_object_agg(key, value::int), '{}'::jsonb) into rep from jsonb_each_text(p_rep) where value::int > 0;
  select coalesce(sum(puissance), 0) into tot from public.partie_camp(p_game, g.sd_bf, me);
  select coalesce(sum(value::int), 0) into s from jsonb_each_text(rep);
  if not p_force then
    if s <> tot then
      raise exception 'Répartis exactement % dégâts (la Puissance totale de tes unités) : % répartis.', tot, s;
    end if;
    if (select count(*) from public.partie_camp(p_game, g.sd_bf, opp) u
         where coalesce((rep ->> u.id::text)::int, 0) between 1 and u.letal - 1) > 1 then
      raise exception 'Une unité reçoit des dégâts mortels avant que la suivante en reçoive (règle 467.2.c).';
    end if;
    if exists (select 1 from public.partie_camp(p_game, g.sd_bf, opp) u where coalesce((rep ->> u.id::text)::int, 0) > u.letal)
       and exists (select 1 from public.partie_camp(p_game, g.sd_bf, opp) u where coalesce((rep ->> u.id::text)::int, 0) < u.letal) then
      raise exception 'Pas plus que les dégâts mortels sur une unité tant qu''une autre n''a pas reçu les siens (règle 467.2.c).';
    end if;
  end if;
  update public.games set assign = assign || jsonb_build_object(me::text, rep), updated_at = now() where id = p_game;
  select string_agg(format('%s : %s', public.partie_nom(gc.card_id), x.value), ', ' order by gc.position, gc.id) into txt
    from jsonb_each_text(rep) x join public.game_cards gc on gc.id = x.key::bigint;
  perform public.partie_noter(p_game, me, case when p_force then 'evenement' else 'geste' end,
    format('%s répartit %s dégât%s (%s).', public.partie_pseudo(me), s, case when s > 1 then 's' else '' end, coalesce(txt, 'aucun')), p_force);
  if (select assign ? g.attacker::text and assign ? g.defender::text from public.games where id = p_game) then
    perform public.partie_combat_degats(p_game);
  end if;
  perform public.partie_apres(p_game, me);
end;
$$;

-- Gestes « Puissance ±1 (ce tour) » et « Dégâts ±1 » sur une unité en jeu (effets appliqués à la main
-- jusqu'à l'étape F ; permis sur les unités des deux joueurs, notés à l'historique)
create function public.partie_modifier(p_game uuid, p_card bigint, p_quoi text, p_delta int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards;
  avant int;
  apres int;
begin
  if p_delta not in (-1, 1) then raise exception 'Correction de +1 ou −1 seulement.'; end if;
  if p_quoi not in ('puissance', 'degats') then raise exception 'Modification inconnue.'; end if;
  if (select status from public.games where id = p_game) <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  select * into gc from public.game_cards where id = p_card and game_id = p_game for update;
  if gc.id is null or gc.zone not in ('base', 'champ_bataille', 'champion') or gc.face_down or not public.partie_type(gc.card_id, 'unit') then
    raise exception 'Seule une unité en jeu, face visible, se modifie.';
  end if;
  if p_quoi = 'puissance' then
    avant := public.partie_puissance(gc.id);
    update public.game_cards set might_mod = might_mod + p_delta, updated_at = now() where id = gc.id;
    apres := public.partie_puissance(gc.id);
    perform public.partie_noter(p_game, me, 'geste',
      format('%s : Puissance de %s (%s) %s → %s (ce tour).', public.partie_pseudo(me), public.partie_nom(gc.card_id),
             public.partie_pseudo(gc.owner_id), avant, apres));
  else
    if gc.damage + p_delta < 0 then raise exception 'Cette unité n''a pas de dégâts.'; end if;
    update public.game_cards set damage = damage + p_delta, updated_at = now() where id = gc.id;
    perform public.partie_noter(p_game, me, 'geste',
      format('%s : dégâts de %s (%s) %s → %s.', public.partie_pseudo(me), public.partie_nom(gc.card_id),
             public.partie_pseudo(gc.owner_id), gc.damage, gc.damage + p_delta));
  end if;
  perform public.partie_apres(p_game, me);
end;
$$;


-- ---------------------------------------------------------------------
-- 6 bis. Jouer une carte (étape C refaite) : priorité et focus
-- ---------------------------------------------------------------------

create or replace function public.partie_jouer(p_game uuid, p_card bigint, p_zone text, p_bf bigint default null,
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
  action boolean;
  chaine_av boolean;
  attente text;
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

  -- Moment (308-313, 155, 159) : priorité ou focus, puis types de carte permis
  reaction := public.partie_mot(c.id, 'Reaction');
  action := public.partie_mot(c.id, 'Action');
  chaine_av := exists (select 1 from public.game_cards where game_id = p_game and zone = 'chaine');
  if not p_force then
    attente := public.partie_attente(p_game, me);
    if attente is not null then raise exception '%', attente; end if;
    if chaine_av and not reaction then
      raise exception 'Un sort attend sur la chaîne : seules les cartes [Reaction] se jouent avant sa résolution.';
    end if;
    if g.sd_bf is not null and not chaine_av and not (reaction or action) then
      raise exception 'Pendant un affrontement, seules les cartes [Action] et [Reaction] se jouent.';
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

  -- Priorité (337) : l'auteur d'un sort garde la priorité ; une unité ou un équipement joué pendant
  -- un affrontement se résout aussitôt, puis le focus passe à l'autre joueur (346)
  if p_zone = 'chaine' then
    update public.games set priority = me, passes = 0, updated_at = now() where id = p_game;
  elsif g.sd_bf is not null and not chaine_av then
    update public.games set focus = public.partie_autre(p_game, me), priority = public.partie_autre(p_game, me), passes = 0, updated_at = now()
     where id = p_game;
  end if;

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

-- Résoudre le sort de la chaîne (étape C refaite) : seulement quand les deux joueurs ont passé
-- (sauf « Forcer »), par son auteur ; puis priorité au suivant, ou focus à l'autre joueur (346)
create or replace function public.partie_resoudre(p_game uuid, p_card bigint, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_card, me);
  g public.games;
  top public.game_cards;
begin
  select * into g from public.games where id = p_game for update;
  if gc.zone <> 'chaine' then raise exception 'Cette carte n''est pas sur la chaîne.'; end if;
  if not p_force then
    if g.resolving is not null and g.resolving <> gc.id then
      raise exception '% se résout d''abord.', public.partie_nom((select card_id from public.game_cards where id = g.resolving));
    end if;
    if g.resolving is null then
      raise exception 'Un sort se résout quand les deux joueurs ont passé la priorité (bouton « Passer »).';
    end if;
  end if;
  update public.game_cards set zone = 'defausse', targets = null, bf_id = null, exhausted = false, updated_at = now(),
      position = (select coalesce(max(position), 0) + 1 from public.game_cards where game_id = p_game and owner_id = me and zone = 'defausse')
    where id = gc.id;
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s résout %s (effet appliqué à la main), puis le met dans sa défausse.', public.partie_pseudo(me), public.partie_nom(gc.card_id)),
    p_force);
  select * into top from public.game_cards where game_id = p_game and zone = 'chaine' order by position desc, id desc limit 1;
  if top.id is not null then
    update public.games set resolving = null, passes = 0, priority = top.owner_id, updated_at = now() where id = p_game;
  elsif g.sd_bf is not null then
    update public.games set resolving = null, passes = 0, focus = public.partie_autre(p_game, coalesce(g.focus, me)),
        priority = public.partie_autre(p_game, coalesce(g.focus, me)), updated_at = now() where id = p_game;
  else
    update public.games set resolving = null, passes = 0, priority = null, updated_at = now() where id = p_game;
  end if;
  perform public.partie_apres(p_game, me);
end;
$$;

-- Passer le tour (étape B refaite) : affrontement, chaîne et contestations effacés (fin de tour
-- forcée), dégâts et modificateurs de Puissance du tour retirés (317.2)
create or replace function public.partie_passer_tour(p_game uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  g public.games;
begin
  select * into g from public.games where id = p_game for update;
  if g.phase = 'mulligan' then raise exception 'Le mulligan n''est pas terminé.'; end if;
  if g.turn_player is distinct from me then raise exception 'Ce n''est pas ton tour.'; end if;
  if g.phase is distinct from 'action' then raise exception 'Le tour n''est pas en phase Action.'; end if;
  update public.games set phase = 'fin', sd_bf = null, sd_combat = false, sd_step = null, focus = null, priority = null,
      passes = 0, resolving = null, attacker = null, defender = null, assign = '{}'::jsonb, updated_at = now() where id = p_game;
  update public.game_cards set contested_by = null, updated_at = now() where game_id = p_game and contested_by is not null;
  update public.game_cards set damage = 0, might_mod = 0, updated_at = now() where game_id = p_game and (damage <> 0 or might_mod <> 0);
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s termine son tour (dégâts et bonus de Puissance du tour retirés).', public.partie_pseudo(me)));
  perform public.partie_tour_debut(p_game, public.partie_autre(p_game, me));
  perform public.partie_apres(p_game, me);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Lecture de l'état : priorité, affrontement, Puissance, contestation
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
      'game', (select jsonb_build_object('phase', g.phase, 'turn_player', g.turn_player, 'turn', g.turn_number,
                        'priority', g.priority, 'focus', g.focus, 'passes', g.passes, 'resolving', g.resolving,
                        'sd_bf', g.sd_bf, 'sd_combat', g.sd_combat, 'sd_step', g.sd_step,
                        'attacker', g.attacker, 'defender', g.defender, 'assign', g.assign)
                 from public.games g where g.id = p_game),
      'cards', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', gc.id, 'owner', gc.owner_id,
                 'card', case when gc.face_down and gc.owner_id <> me then null else gc.card_id end,
                 'zone', gc.zone, 'pos', gc.position, 'exhausted', gc.exhausted, 'damage', gc.damage,
                 'bf', gc.bf_id, 'att', gc.attached_to, 'down', gc.face_down, 'rev', gc.revealed,
                 'ctrl', gc.controller, 'scored', gc.scored, 'tg', gc.targets, 'cb', gc.contested_by, 'mm', gc.might_mod,
                 'pw', case when gc.zone in ('base', 'champ_bataille', 'champion') and not gc.face_down
                             and public.partie_type(gc.card_id, 'unit') then public.partie_puissance(gc.id) end)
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
-- 8. Parties en cours : état neutre, contrôle conservé
-- ---------------------------------------------------------------------
-- (aucune donnée à reprendre : les nouvelles colonnes valent « pas d'affrontement, priorité au joueur actif »)

revoke execute on function
  public.partie_passer(uuid), public.partie_bouger(uuid, bigint[], text, bigint, boolean),
  public.partie_attribuer(uuid, jsonb, boolean), public.partie_modifier(uuid, bigint, text, int)
  from public, anon;
grant execute on function
  public.partie_passer(uuid), public.partie_bouger(uuid, bigint[], text, bigint, boolean),
  public.partie_attribuer(uuid, jsonb, boolean), public.partie_modifier(uuid, bigint, text, int)
  to authenticated;

commit;
