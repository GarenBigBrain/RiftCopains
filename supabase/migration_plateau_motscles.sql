-- =====================================================================
-- Rift+ (dépôt RiftCopains) — plateau en ligne, étape E1 : mots-clés de
-- combat et de placement
-- À exécuter une seule fois dans Supabase > SQL Editor > New query,
-- APRÈS migration_plateau_combat.sql (étape D).
--
-- Référence : Core Rules officielles du 9 octobre 2026 (323.5a cartes
-- cachées ; 805 Accelerate ; 807 Assault ; 809 Deflect ; 810 Ganking ;
-- 811 Hidden ; 814 Shield ; 815 Tank ; 816 Temporary ; 818 Equip ;
-- 819 Quick-Draw ; 821 Weaponmaster ; 822 Ambush ; 826 Backline ;
-- 830 Deploy ; 831 Disarm).
--
-- Choix de Bastien (2026-12-13) : étape E découpée en E1 (combat et
-- placement, ce fichier) puis E2 (Hunt, Vision, Repeat, Flow, Empower) ;
-- mots-clés à texte d'effet (Deathknell, Legion, Level, Empowered,
-- Show Off) traités à l'étape F ; coûts optionnels (Accelerate,
-- Weaponmaster) proposés par une case décochée dans la fenêtre « Jouer ».
--
-- Fonctionnement :
--  * mots-clés lus sur les lignes de mots-clés du texte de la carte
--    (« [Tank] (rappel) », « [Assault 2] », « [Equip] :rb_rune_calm: ») ;
--    un mot-clé donné par l'effet d'une autre carte se donne à la main
--    (geste « Mots-clés (ce tour) », retiré en fin de tour) ;
--  * Assault / Shield : Puissance en plus pour l'attaquant / le défenseur
--    du combat ; Tank / Backline : ordre de la répartition des dégâts ;
--    Disarm : à l'ouverture du combat, l'attaquant choisit une unité
--    adverse du champ (−X Puissance ce tour ; automatique s'il n'y en a
--    qu'une) ; Ganking : déplacement d'un champ de bataille à un autre ;
--  * Accelerate : coût en plus, l'unité entre prête ; Weaponmaster : un
--    équipement attaché en jouant l'unité, coût d'Equip moins une
--    puissance toute couleur ; Quick-Draw : [Reaction], attaché à une
--    unité en le jouant ; Equip : action « Équiper » (coût payé, attache
--    l'équipement à une de ses unités) ; Ambush : unité jouée en réaction
--    sur un champ où l'on a des unités ; Deploy : équipement joué sur un
--    champ de bataille, jamais rappelé, détruit quand l'adversaire tient
--    ce champ ; Deflect : chaque cible adverse avec Deflect X coûte X
--    puissance toute couleur en plus ;
--  * Hidden : action « Cacher » (son tour, état ouvert, champ contrôlé
--    sans carte face cachée, 1 puissance toute couleur) ; à un tour
--    suivant, jouée depuis face cachée sans son coût, avec [Reaction],
--    sur ce champ (sort : cibles sur ce champ) ; défaussée si le joueur ne
--    contrôle plus le champ (323.5a) ;
--  * Temporary : détruit au début de la phase Début de son contrôleur,
--    avant les points.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Colonnes
-- ---------------------------------------------------------------------

alter table public.game_cards
  add column kw_mod      jsonb not null default '{}'::jsonb,  -- mots-clés donnés ce tour { mot : ±n }
  add column hidden_turn integer;                             -- tour où la carte a été cachée (Hidden)

alter table public.games
  add column disarm jsonb not null default '[]'::jsonb;       -- Disarm en attente [{ src, x }]

-- Carte qui quitte le plateau : mots-clés du tour retirés ; carte face visible : plus « cachée »
create function public.game_cards_motscles()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.zone not in ('base', 'champ_bataille') then new.kw_mod := '{}'::jsonb; end if;
  if not new.face_down then new.hidden_turn := null; end if;
  return new;
end;
$$;
create trigger game_cards_motscles before update of zone, face_down on public.game_cards
  for each row execute function public.game_cards_motscles();

-- ---------------------------------------------------------------------
-- 2. Lecture des mots-clés
-- ---------------------------------------------------------------------

-- Coût écrit en symboles Riot : :rb_energy_N: (énergie), :rb_rune_<domaine>: (1 puissance ;
-- rainbow = toute couleur). Renvoie { e : énergie, p : { domaine ou any : n } }.
create function public.partie_cout(p_txt text)
returns jsonb language plpgsql immutable set search_path = ''
as $$
declare
  res jsonb := jsonb_build_object('e', 0, 'p', '{}'::jsonb);
  m text[];
  d text;
begin
  for m in select regexp_matches(coalesce(p_txt, ''), ':rb_energy_([0-9]+):', 'g') loop
    res := jsonb_set(res, '{e}', to_jsonb((res ->> 'e')::int + m[1]::int));
  end loop;
  for m in select regexp_matches(coalesce(p_txt, ''), ':rb_rune_([a-z]+):', 'g') loop
    d := case when m[1] = 'rainbow' then 'any' else m[1] end;
    res := jsonb_set(res, array['p', d], to_jsonb(coalesce((res #>> array['p', d])::int, 0) + 1));
  end loop;
  return res;
end;
$$;

-- Mots-clés propres à une carte : lignes qui ne contiennent que des mots-clés (et leur rappel
-- entre parenthèses). Valeurs : nombre (Assault 2 → 2, mot-clé sans valeur → 1) ;
-- accelerate et equip : coût { e, p } (equip : « alt » si le coût contient autre chose que des symboles
-- d'énergie et de puissance : réglé avec « Forcer »).
create function public.partie_kw(p_card text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  t text;
  ln text;
  rest text;
  m text[];
  k text;
  loc jsonb;
  ok boolean;
  got boolean;
  res jsonb := '{}'::jsonb;
  connus constant text[] := array['accelerate', 'action', 'reaction', 'assault', 'shield', 'tank', 'backline', 'ganking',
    'deflect', 'temporary', 'hidden', 'ambush', 'deploy', 'equip', 'quick-draw', 'weaponmaster', 'disarm',
    'vision', 'unique', 'hunt', 'repeat', 'flow'];
  valeur constant text[] := array['assault', 'shield', 'deflect', 'disarm', 'hunt'];
  avant text;
begin
  select text_en into t from public.cards where id = p_card;
  if t is null then return res; end if;
  t := replace(replace(t, '&gt;', '>'), '&amp;', '&');
  for ln in select regexp_split_to_table(t, '<br\s*/?>|</?p>|</?li>|</?ul>') loop
    rest := btrim(regexp_replace(ln, '</?(em|i|b|strong)>', '', 'g'));
    continue when rest !~ '^\[';
    loc := '{}'::jsonb; ok := true; got := false;
    loop
      m := regexp_match(rest, '^\[([A-Za-z-]+)(?:\s+([0-9]+))?\]\s*');
      exit when m is null;
      k := lower(m[1]);
      if not (k = any (connus)) then ok := false; exit; end if;
      got := true;
      rest := regexp_replace(rest, '^\[[^\]]*\]\s*(,\s*|and\s+)?', '');
      if k = 'equip' then
        avant := split_part(rest, '(', 1);
        loc := loc || jsonb_build_object('equip', public.partie_cout(avant)
                 || case when regexp_replace(avant, ':rb_[a-z0-9_]+:', '', 'g') ~ '[A-Za-z]{2,}' then jsonb_build_object('alt', true) else '{}'::jsonb end);
        rest := '';
        exit;
      elsif k = 'accelerate' then
        loc := loc || jsonb_build_object('accelerate',
          public.partie_cout(coalesce(substring(rest from '^\(([^)]*?) as an additional'), ':rb_energy_1::rb_rune_rainbow:')));
      else
        loc := loc || jsonb_build_object(replace(k, '-', ''), case when k = any (valeur) then coalesce(m[2]::int, 1) else 1 end);
      end if;
    end loop;
    if ok and got and (rest = '' or rest ~ '^\(') then res := res || loc; end if;
  end loop;
  return res;
end;
$$;

-- Mots-clés d'une carte en jeu : ceux de la carte + ceux donnés ce tour (kw_mod) ;
-- une carte face cachée n'en a aucun (811.5.a)
create function public.partie_kwe(p_gc bigint)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  gc public.game_cards;
  res jsonb;
  k text;
  v int;
  b int;
begin
  select * into gc from public.game_cards where id = p_gc;
  if gc.id is null or gc.face_down then return '{}'::jsonb; end if;
  res := public.partie_kw(gc.card_id);
  for k, v in select key, value::int from jsonb_each_text(gc.kw_mod) loop
    b := case when jsonb_typeof(res -> k) = 'number' then (res ->> k)::int when res ? k then 1 else 0 end;
    res := case when b + v > 0 then jsonb_set(res, array[k], to_jsonb(b + v)) else res - k end;
  end loop;
  return res;
end;
$$;

-- Valeur numérique d'un mot-clé d'une carte en jeu (0 si absent ; 1 pour un coût)
create function public.partie_kwn(p_gc bigint, p_mot text)
returns int language sql stable security definer set search_path = ''
as $$
  select case jsonb_typeof(k -> p_mot) when 'number' then (k ->> p_mot)::int when 'object' then 1 else 0 end
    from (select public.partie_kwe(p_gc) k) x
$$;

revoke execute on function public.partie_cout(text), public.partie_kw(text), public.partie_kwe(bigint),
  public.partie_kwn(bigint, text), public.game_cards_motscles() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Puissance (Assault, Shield) et camps du combat (Tank, Backline)
-- ---------------------------------------------------------------------

-- Puissance : imprimée + modificateur du tour + équipements + Assault (attaquant) / Shield (défenseur)
create or replace function public.partie_puissance(p_gc bigint)
returns int language sql stable security definer set search_path = ''
as $$
  select greatest(0, coalesce(c.might, 0) + gc.might_mod
           + coalesce((select sum(public.partie_bonus(e.card_id)) from public.game_cards e where e.attached_to = gc.id), 0)
           + case when g.sd_combat and gc.zone = 'champ_bataille' and gc.bf_id = g.sd_bf then
               case when gc.owner_id = g.attacker then public.partie_kwn(gc.id, 'assault')
                    when gc.owner_id = g.defender then public.partie_kwn(gc.id, 'shield') else 0 end
             else 0 end)::int
    from public.game_cards gc join public.cards c on c.id = gc.card_id join public.games g on g.id = gc.game_id
   where gc.id = p_gc
$$;

-- Camp d'un joueur sur le champ du combat ; rang : 0 Tank, 1 sans, 2 Backline (815, 826)
drop function public.partie_camp(uuid, bigint, uuid);
create function public.partie_camp(p_game uuid, p_bf bigint, p_user uuid)
returns table (id bigint, puissance int, letal int, pos int, rang int)
language sql stable security definer set search_path = ''
as $$
  select gc.id, public.partie_puissance(gc.id), public.partie_letal(gc.id), gc.position,
         case when public.partie_kwn(gc.id, 'tank') > 0 then 0 when public.partie_kwn(gc.id, 'backline') > 0 then 2 else 1 end
    from public.game_cards gc join public.cards c on c.id = gc.card_id
   where gc.game_id = p_game and gc.zone = 'champ_bataille' and gc.bf_id = p_bf and gc.owner_id = p_user
     and not gc.face_down and 'unit' = any (c.card_types)
   order by gc.position, gc.id
$$;
revoke execute on function public.partie_camp(uuid, bigint, uuid) from public, anon, authenticated;

-- Destruction d'une carte en jeu (Temporary, Deploy, carte cachée) : équipements détachés et rappelés
create function public.partie_detruire(p_game uuid, p_gc bigint, p_raison text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  gc public.game_cards;
begin
  select * into gc from public.game_cards where id = p_gc and game_id = p_game for update;
  if gc.id is null then return; end if;
  update public.game_cards set attached_to = null, zone = 'base', bf_id = null, updated_at = now() where attached_to = gc.id;
  update public.game_cards set zone = 'defausse', bf_id = null, damage = 0, might_mod = 0, exhausted = false, attached_to = null,
      face_down = false, revealed = false, updated_at = now(),
      position = (select coalesce(max(position), 0) + 1 from public.game_cards where game_id = p_game and owner_id = gc.owner_id and zone = 'defausse')
    where id = gc.id;
  perform public.partie_noter(p_game, gc.owner_id, 'evenement',
    format('%s (%s) %s.', case when gc.face_down then 'Une carte face cachée' else public.partie_nom(gc.card_id) end,
           public.partie_pseudo(gc.owner_id), p_raison));
end;
$$;
revoke execute on function public.partie_detruire(uuid, bigint, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Disarm (831) : à l'ouverture du combat
-- ---------------------------------------------------------------------

create function public.partie_desarm_init(p_game uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  g public.games;
  u record;
  x int;
  cible bigint;
  n int;
  attente jsonb := '[]'::jsonb;
begin
  select * into g from public.games where id = p_game for update;
  if not g.sd_combat or g.attacker is null then return; end if;
  for u in select id, card_id from public.partie_camp(p_game, g.sd_bf, g.attacker) c
             join public.game_cards gc using (id) order by c.pos, c.id loop
    x := public.partie_kwn(u.id, 'disarm');
    continue when x = 0;
    select count(*), min(id) into n, cible from public.partie_camp(p_game, g.sd_bf, g.defender);
    continue when n = 0;
    if n = 1 then
      update public.game_cards set might_mod = might_mod - x, updated_at = now() where id = cible;
      perform public.partie_noter(p_game, g.attacker, 'evenement',
        format('Disarm %s de %s : %s (%s) −%s Puissance ce tour.', x, public.partie_nom(u.card_id),
               public.partie_nom((select card_id from public.game_cards where id = cible)), public.partie_pseudo(g.defender), x));
    else
      attente := attente || jsonb_build_array(jsonb_build_object('src', u.id, 'x', x));
    end if;
  end loop;
  update public.games set disarm = attente, updated_at = now() where id = p_game;
  if jsonb_array_length(attente) > 0 then
    perform public.partie_noter(p_game, g.attacker, 'evenement',
      format('Disarm : %s choisit l''unité adverse qui perd de la Puissance.', public.partie_pseudo(g.attacker)));
  end if;
end;
$$;
revoke execute on function public.partie_desarm_init(uuid) from public, anon, authenticated;

-- Ouverture d'un affrontement ou d'un combat (étape D) + Disarm
create or replace function public.partie_ouvrir(p_game uuid, p_bf bigint)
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
      attacker = case when combat then att end, defender = case when combat then def end, assign = '{}'::jsonb,
      disarm = '[]'::jsonb, updated_at = now()
   where id = p_game;
  perform public.partie_noter(p_game, att, 'evenement',
    case when combat
      then format('Combat sur %s : %s attaque, %s défend. Affrontement : %s a le focus (cartes [Action] et [Reaction]).',
                  public.partie_nom(bf.card_id), public.partie_pseudo(att), public.partie_pseudo(def), public.partie_pseudo(att))
      else format('Affrontement sur %s : %s a le focus (cartes [Action] et [Reaction] ; passer deux fois de suite le termine).',
                  public.partie_nom(bf.card_id), public.partie_pseudo(att)) end);
  if combat then perform public.partie_desarm_init(p_game); end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Nettoyage (étape D) : cartes cachées (323.5a), Deploy, Disarm
-- ---------------------------------------------------------------------

create or replace function public.partie_controle(p_game uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  g public.games;
  bf record;
  qui uuid[];
  top public.game_cards;
  h record;
  tour int := 0;
  change boolean := true;
begin
  if (select status <> 'en_cours' or phase is null or phase = 'mulligan' from public.games where id = p_game) then return; end if;
  while change and tour < 6 loop
    change := false; tour := tour + 1;
    select * into g from public.games where id = p_game for update;
    if g.sd_step is distinct from 'attribution' and public.partie_tuer(p_game) > 0 then change := true; end if;
    for bf in select * from public.game_cards where game_id = p_game and zone = 'champ_bataille' and bf_id is null order by id for update loop
      if bf.controller is not null and g.sd_bf is distinct from bf.id and public.partie_unites(p_game, bf.id, bf.controller) = 0 then
        update public.game_cards set controller = null, updated_at = now() where id = bf.id;
        perform public.partie_noter(p_game, bf.controller, 'evenement',
          format('%s n''est plus contrôlé (aucune unité).', public.partie_nom(bf.card_id)));
        bf.controller := null; change := true;
      end if;
      -- Équipements non attachés rappelés en base (323.5, 459), sauf [Deploy] (830.1.b.3)
      update public.game_cards e set zone = 'base', bf_id = null, updated_at = now()
        from public.cards c
       where c.id = e.card_id and e.game_id = p_game and e.zone = 'champ_bataille' and e.bf_id = bf.id
         and e.attached_to is null and not e.face_down and 'gear' = any (c.card_types)
         and public.partie_kwn(e.id, 'deploy') = 0;
      -- Carte cachée sur un champ que son propriétaire ne contrôle pas : défaussée (323.5a)
      for h in select id from public.game_cards
                where game_id = p_game and zone = 'champ_bataille' and bf_id = bf.id and face_down
                  and owner_id is distinct from bf.controller order by id loop
        perform public.partie_detruire(p_game, h.id,
          format('est défaussée : son propriétaire ne contrôle pas %s (règle 323.5a)', public.partie_nom(bf.card_id)));
        change := true;
      end loop;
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
      elsif g.sd_bf is distinct from bf.id and public.partie_unites(p_game, bf.id, bf.contested_by) = 0 then
        update public.game_cards set contested_by = null, updated_at = now() where id = bf.id;
        change := true;
      end if;
    end loop;
    select * into g from public.games where id = p_game;
    if g.sd_bf is not null and not g.sd_combat and g.sd_step = 'affrontement'
       and (select count(distinct gc.owner_id) from public.game_cards gc join public.cards c on c.id = gc.card_id
             where gc.game_id = p_game and gc.zone = 'champ_bataille' and gc.bf_id = g.sd_bf and not gc.face_down and 'unit' = any (c.card_types)) = 2 then
      select * into top from public.game_cards where id = g.sd_bf;
      update public.games set sd_combat = true, attacker = coalesce(top.contested_by, g.focus),
          defender = public.partie_autre(p_game, coalesce(top.contested_by, g.focus)), updated_at = now() where id = p_game;
      perform public.partie_noter(p_game, coalesce(top.contested_by, g.focus), 'evenement',
        format('L''affrontement sur %s devient un combat : %s attaque.', public.partie_nom(top.card_id), public.partie_pseudo(coalesce(top.contested_by, g.focus))));
      perform public.partie_desarm_init(p_game);
      change := true;
    end if;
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
  select * into g from public.games where id = p_game for update;
  -- Disarm sans objet hors combat, ou source / cible disparue
  if jsonb_array_length(g.disarm) > 0 and (not g.sd_combat or g.sd_step = 'attribution') then
    update public.games set disarm = '[]'::jsonb where id = p_game;
  end if;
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

-- ---------------------------------------------------------------------
-- 6. Début de tour : Temporary (816) et Deploy (830)
-- ---------------------------------------------------------------------

create or replace function public.partie_tour_debut(p_game uuid, p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  t int;
  n int;
  k int;
  bf record;
  x record;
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
  -- Temporary : ses cartes sont détruites au début de sa phase Début, avant les points (816)
  for x in select id from public.game_cards
            where game_id = p_game and owner_id = p_user and zone in ('base', 'champ_bataille') and not face_down
              and public.partie_kwn(id, 'temporary') > 0 order by id loop
    perform public.partie_detruire(p_game, x.id, 'est détruit ([Temporary], début du tour)');
  end loop;
  for bf in select id from public.game_cards
             where game_id = p_game and zone = 'champ_bataille' and bf_id is null and controller = p_user order by id loop
    perform public.partie_marquer(p_game, p_user, bf.id, 'tenue');
    -- Deploy : équipements adverses détruits quand ce joueur tient le champ (830.1)
    for x in select id from public.game_cards
              where game_id = p_game and zone = 'champ_bataille' and bf_id = bf.id and owner_id <> p_user
                and not face_down and attached_to is null and public.partie_kwn(id, 'deploy') > 0 order by id loop
      perform public.partie_detruire(p_game, x.id, format('est détruit ([Deploy] : %s tient ce champ)', qui));
    end loop;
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

-- ---------------------------------------------------------------------
-- 7. Paiement commun (jouer, cacher, équiper)
-- ---------------------------------------------------------------------
-- p_need : { e : énergie, choix : { doms : [domaines], n : puissance d'un de ces domaines (vide = toute couleur) },
--            dom : { domaine : n } (puissance d'un domaine précis), any : n (puissance toute couleur) }
-- Runes : épuiser = +1 énergie (runes prêtes), recycler = +1 puissance du domaine de la rune (164, 166).
-- Renvoie { e, p : { domaine : n }, manque : [textes], reserve_energie, reserve_puissance } ; l'appelant refuse
-- (exception, donc tout est annulé) s'il manque quelque chose et que l'action n'est pas forcée.
create function public.partie_payer(p_game uuid, p_me uuid, p_ep bigint[], p_rc bigint[], p_need jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  ep bigint[] := coalesce(p_ep, '{}');
  rc bigint[] := coalesce(p_rc, '{}');
  gp public.game_players;
  pool_e int; pool_p jsonb;
  need_e int := coalesce((p_need ->> 'e')::int, 0);
  doms text[] := array(select jsonb_array_elements_text(coalesce(p_need #> '{choix,doms}', '[]'::jsonb)));
  pay_e int; paye jsonb := '{}'::jsonb;
  manque text[] := '{}';
  d text; v int; nx int; reste int; k text;
begin
  if (select count(distinct x) from unnest(ep) x) <> cardinality(ep) or (select count(distinct x) from unnest(rc) x) <> cardinality(rc)
     or (select count(*) from public.game_cards r join public.cards rd on rd.id = r.card_id
          where r.id = any (ep) and r.game_id = p_game and r.owner_id = p_me and r.zone = 'runes' and not r.exhausted and 'rune' = any (rd.card_types)) <> cardinality(ep)
     or (select count(*) from public.game_cards r join public.cards rd on rd.id = r.card_id
          where r.id = any (rc) and r.game_id = p_game and r.owner_id = p_me and r.zone = 'runes' and 'rune' = any (rd.card_types)) <> cardinality(rc) then
    raise exception 'Runes invalides : choisis tes runes en jeu (épuiser : runes prêtes).';
  end if;
  select * into gp from public.game_players where game_id = p_game and user_id = p_me for update;
  pool_e := gp.pool_energy + cardinality(ep);
  pool_p := gp.pool_power;
  for d in select coalesce(rd.domains[1], 'any') from public.game_cards r join public.cards rd on rd.id = r.card_id where r.id = any (rc) loop
    pool_p := jsonb_set(pool_p, array[d], to_jsonb(coalesce((pool_p ->> d)::int, 0) + 1));
  end loop;
  if cardinality(ep) > 0 then update public.game_cards set exhausted = true, updated_at = now() where id = any (ep); end if;
  if cardinality(rc) > 0 then
    update public.game_cards gc2 set zone = 'deck_runes', exhausted = false, position = x.base + x.n, updated_at = now()
      from (select r.id, row_number() over (order by r.position, r.id) n,
                   (select coalesce(max(position), 0) from public.game_cards where game_id = p_game and owner_id = p_me and zone = 'deck_runes') base
              from public.game_cards r where r.id = any (rc)) x
     where gc2.id = x.id;
  end if;
  -- Énergie
  pay_e := least(need_e, pool_e);
  pool_e := pool_e - pay_e;
  if need_e > pay_e then manque := manque || format('%s énergie', need_e - pay_e); end if;
  -- Puissance d'un domaine précis (Accelerate, Equip) : ce domaine, puis « toute couleur »
  for d, v in select key, value::int from jsonb_each_text(coalesce(p_need -> 'dom', '{}'::jsonb)) loop
    reste := v;
    foreach k in array array[d, 'any'] loop
      nx := least(reste, coalesce((pool_p ->> k)::int, 0));
      if nx > 0 then
        pool_p := case when (pool_p ->> k)::int - nx = 0 then pool_p - k else jsonb_set(pool_p, array[k], to_jsonb((pool_p ->> k)::int - nx)) end;
        paye := jsonb_set(paye, array[k], to_jsonb(coalesce((paye ->> k)::int, 0) + nx));
        reste := reste - nx;
      end if;
    end loop;
    if reste > 0 then manque := manque || format('%s puissance %s', reste, public.partie_dom_lib(d)); end if;
  end loop;
  -- Puissance de la carte : un de ses domaines (toute couleur en dernier)
  reste := coalesce((p_need #>> '{choix,n}')::int, 0);
  for k in select x from jsonb_object_keys(pool_p) x
            order by (x = 'any'), (cardinality(doms) > 0 and not (x = any (doms))), x loop
    exit when reste <= 0;
    continue when k <> 'any' and cardinality(doms) > 0 and not (k = any (doms));
    nx := least(reste, (pool_p ->> k)::int);
    if nx > 0 then
      pool_p := case when (pool_p ->> k)::int - nx = 0 then pool_p - k else jsonb_set(pool_p, array[k], to_jsonb((pool_p ->> k)::int - nx)) end;
      paye := jsonb_set(paye, array[k], to_jsonb(coalesce((paye ->> k)::int, 0) + nx));
      reste := reste - nx;
    end if;
  end loop;
  if reste > 0 then
    manque := manque || format('%s puissance %s', reste,
      coalesce((select string_agg(public.partie_dom_lib(x), ' ou ') from unnest(doms) x), 'toute couleur'));
  end if;
  -- Puissance toute couleur (Hidden, Deflect, Equip « rainbow ») : n'importe quel domaine, le plus fourni d'abord
  reste := coalesce((p_need ->> 'any')::int, 0);
  for k in select key from jsonb_each_text(pool_p) order by value::int desc, (key = 'any'), key loop
    exit when reste <= 0;
    nx := least(reste, (pool_p ->> k)::int);
    if nx > 0 then
      pool_p := case when (pool_p ->> k)::int - nx = 0 then pool_p - k else jsonb_set(pool_p, array[k], to_jsonb((pool_p ->> k)::int - nx)) end;
      paye := jsonb_set(paye, array[k], to_jsonb(coalesce((paye ->> k)::int, 0) + nx));
      reste := reste - nx;
    end if;
  end loop;
  if reste > 0 then manque := manque || format('%s puissance toute couleur', reste); end if;
  update public.game_players set pool_energy = pool_e, pool_power = pool_p, updated_at = now()
   where game_id = p_game and user_id = p_me;
  return jsonb_build_object('e', pay_e, 'p', paye, 'manque', to_jsonb(manque), 'reserve_energie', pool_e, 'reserve_puissance', pool_p,
    'runes', concat_ws(', ',
      case when cardinality(ep) > 0 then format('%s épuisée%s', cardinality(ep), case when cardinality(ep) > 1 then 's' else '' end) end,
      case when cardinality(rc) > 0 then format('%s recyclée%s', cardinality(rc), case when cardinality(rc) > 1 then 's' else '' end) end));
end;
$$;
revoke execute on function public.partie_payer(uuid, uuid, bigint[], bigint[], jsonb) from public, anon, authenticated;

-- Texte du paiement pour le journal
create function public.partie_paye_txt(p_pay jsonb, p_energie boolean)
returns text language sql immutable set search_path = ''
as $$
  select concat_ws(', ',
    case when p_energie or (p_pay ->> 'e')::int > 0 then format('%s énergie', (p_pay ->> 'e')::int) end,
    (select string_agg(format('%s %s', value, public.partie_dom_lib(key)), ', ') from jsonb_each_text(p_pay -> 'p')))
  || case when coalesce(p_pay ->> 'runes', '') <> '' then ' ; runes : ' || (p_pay ->> 'runes') else '' end
$$;

-- Ajoute un coût { e, p } à un besoin ; p_moins_any : retire une puissance toute couleur (Weaponmaster)
create function public.partie_need_add(p_need jsonb, p_cout jsonb, p_moins_any boolean default false)
returns jsonb language plpgsql immutable set search_path = ''
as $$
declare
  res jsonb := p_need;
  d text; v int;
  ok boolean := not p_moins_any;
begin
  res := jsonb_set(res, '{e}', to_jsonb(coalesce((res ->> 'e')::int, 0) + coalesce((p_cout ->> 'e')::int, 0)));
  for d, v in select key, value::int from jsonb_each_text(coalesce(p_cout -> 'p', '{}'::jsonb)) loop
    if d = 'any' then
      if not ok and v > 0 then v := v - 1; ok := true; end if;
      res := jsonb_set(res, '{any}', to_jsonb(coalesce((res ->> 'any')::int, 0) + v));
    else
      res := jsonb_set(res, array['dom'], coalesce(res -> 'dom', '{}'::jsonb));
      res := jsonb_set(res, array['dom', d], to_jsonb(coalesce((res #>> array['dom', d])::int, 0) + v));
    end if;
  end loop;
  return res;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Jouer une carte (étape D refaite) : options, placements et coûts des mots-clés
-- ---------------------------------------------------------------------
-- p_opts : { accelerate : true (Accelerate payé), arme : carte (Weaponmaster), hote : unité (Quick-Draw) }

drop function public.partie_jouer(uuid, bigint, text, bigint, bigint[], bigint[], bigint[], boolean);

create function public.partie_jouer(p_game uuid, p_card bigint, p_zone text, p_bf bigint default null,
                                    p_epuiser bigint[] default '{}', p_recycler bigint[] default '{}',
                                    p_cibles bigint[] default '{}', p_force boolean default false,
                                    p_opts jsonb default '{}'::jsonb)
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
  kw jsonb;
  tg bigint[] := coalesce(p_cibles, '{}');
  quoi text;
  doms text[];
  cachee boolean;
  embusc boolean := false;
  reaction boolean;
  action boolean;
  chaine_av boolean;
  attente text;
  accel boolean := coalesce((p_opts ->> 'accelerate')::boolean, false);
  arme public.game_cards;
  hote public.game_cards;
  need jsonb;
  defl int := 0;
  pay jsonb;
  manque text[];
  pos int;
  bf public.game_cards;
  ou text;
  cibles text;
  extra text[] := '{}';
begin
  select * into g from public.games where id = p_game for update;
  if g.status <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  select * into c from public.cards where id = gc.card_id;
  kw := public.partie_kw(c.id);
  cachee := gc.zone = 'champ_bataille' and gc.face_down and gc.bf_id is not null;
  if gc.zone not in ('main', 'champion') and not cachee then
    raise exception 'Une carte se joue depuis ta main, ta zone du Champion ou face cachée (Hidden).';
  end if;
  quoi := case when 'unit' = any (c.card_types) then 'unit' when 'gear' = any (c.card_types) then 'gear'
               when 'spell' = any (c.card_types) then 'spell' end;
  if quoi is null then raise exception 'Seuls les unités, équipements et sorts se jouent.'; end if;
  if g.phase is null and not p_force then raise exception 'Partie lancée avant le moteur de règles.'; end if;
  if g.phase = 'mulligan' and not p_force then raise exception 'Mulligan en cours.'; end if;
  if cachee and not p_force then
    if not (kw ? 'hidden') then raise exception 'Seule une carte [Hidden] se joue depuis face cachée.'; end if;
    if coalesce(gc.hidden_turn, 0) >= g.turn_number then
      raise exception 'Une carte cachée se joue à partir du tour suivant (règle 811.6).';
    end if;
  end if;

  -- Emplacement (355.2, 149) et mots-clés de placement (Ambush 822, Deploy 830, Quick-Draw 819, Hidden 811.1.d)
  if cachee then
    p_bf := gc.bf_id;
    p_zone := case when quoi = 'spell' then 'chaine' else 'champ_bataille' end;
    select * into bf from public.game_cards where id = p_bf;
  elsif quoi = 'spell' then
    p_zone := 'chaine'; p_bf := null;
  elsif p_zone = 'base' then
    p_bf := null;
    if not p_force and quoi = 'gear' and kw ? 'deploy' then raise exception 'Un équipement [Deploy] se joue sur un champ de bataille (règle 830).'; end if;
  elsif p_zone = 'champ_bataille' then
    select * into bf from public.game_cards where id = p_bf and game_id = p_game and zone = 'champ_bataille' and bf_id is null;
    if bf.id is null then raise exception 'Champ de bataille introuvable.'; end if;
    if quoi = 'gear' then
      if not p_force and not (kw ? 'deploy') then raise exception 'Un équipement se joue dans ta base (sauf [Deploy]).'; end if;
    elsif bf.controller is distinct from me then
      if kw ? 'ambush' and public.partie_unites(p_game, bf.id, me) > 0 then embusc := true;
      elsif not p_force then
        raise exception 'Une unité se joue dans ta base ou sur un champ de bataille que tu contrôles (ou, avec [Ambush], où tu as des unités).';
      end if;
    end if;
  else
    raise exception 'Emplacement inconnu.';
  end if;

  -- Moment (308-313) : priorité ou focus, puis [Action] / [Reaction] (Quick-Draw, Ambush, Hidden donnent [Reaction])
  reaction := kw ? 'reaction' or kw ? 'quickdraw' or embusc or cachee;
  action := kw ? 'action';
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

  -- Cibles : cartes en jeu dans une zone publique (355.8-355.10), pas la carte elle-même ;
  -- sort joué depuis face cachée : cibles sur son champ de bataille (811.1.d.2)
  if cardinality(tg) > 6 or (select count(distinct x) from unnest(tg) x) <> cardinality(tg)
     or exists (select 1 from unnest(tg) t
                 where t = gc.id or not exists (select 1 from public.game_cards o where o.id = t and o.game_id = p_game
                   and o.zone in ('base', 'champ_bataille', 'legende', 'champion', 'defausse', 'chaine'))) then
    raise exception 'Cibles invalides : choisis des cartes en jeu (bases, champs de bataille, Légendes, Champions, défausses, chaîne).';
  end if;
  if cachee and not p_force and exists (select 1 from unnest(tg) t join public.game_cards o on o.id = t
                                         where o.id <> gc.bf_id and o.bf_id is distinct from gc.bf_id) then
    raise exception 'Carte jouée depuis face cachée : ses cibles sont sur %s (règle 811.1.d).', public.partie_nom(bf.card_id);
  end if;

  -- Options : Accelerate (805), Weaponmaster (821), Quick-Draw (819)
  if accel and (quoi <> 'unit' or not (kw ? 'accelerate')) then raise exception 'Cette carte n''a pas [Accelerate].'; end if;
  if p_opts ? 'arme' and p_opts ->> 'arme' is not null then
    if quoi <> 'unit' or not (kw ? 'weaponmaster') then raise exception 'Cette carte n''a pas [Weaponmaster].'; end if;
    select * into arme from public.game_cards where id = (p_opts ->> 'arme')::bigint and game_id = p_game for update;
    if arme.id is null or arme.owner_id <> me or arme.zone not in ('base', 'champ_bataille') or arme.face_down
       or not (public.partie_kw(arme.card_id) ? 'equip') then
      raise exception 'Weaponmaster : choisis un de tes équipements en jeu qui a [Equip] (règle 821.1.c).';
    end if;
  end if;
  if quoi = 'gear' and kw ? 'quickdraw' and not cachee then
    if p_opts ->> 'hote' is not null then
      select * into hote from public.game_cards where id = (p_opts ->> 'hote')::bigint and game_id = p_game;
      if hote.id is null or hote.owner_id <> me or hote.zone not in ('base', 'champ_bataille') or hote.face_down
         or not public.partie_type(hote.card_id, 'unit') then
        raise exception 'Quick-Draw : choisis une de tes unités en jeu.';
      end if;
    elsif not p_force and exists (select 1 from public.game_cards u join public.cards uc on uc.id = u.card_id
                                   where u.game_id = p_game and u.owner_id = me and u.zone in ('base', 'champ_bataille')
                                     and not u.face_down and 'unit' = any (uc.card_types)) then
      raise exception 'Quick-Draw : choisis l''unité à laquelle attacher l''équipement (règle 819).';
    end if;
  end if;

  -- Coût : carte (rien depuis face cachée, 811.1), Accelerate, Weaponmaster (Equip moins une puissance
  -- toute couleur), Deflect des cibles adverses (809)
  doms := array(select x from unnest(c.domains) x where x <> 'colorless');
  need := jsonb_build_object('e', case when cachee then 0 else greatest(coalesce(c.energy, 0), 0) end,
                             'choix', jsonb_build_object('doms', to_jsonb(doms), 'n', case when cachee then 0 else greatest(coalesce(c.power, 0), 0) end));
  if accel then need := public.partie_need_add(need, kw -> 'accelerate'); extra := extra || 'Accelerate (entre prête)'::text; end if;
  if arme.id is not null then need := public.partie_need_add(need, public.partie_kw(arme.card_id) -> 'equip', true); end if;
  select coalesce(sum(public.partie_kwn(o.id, 'deflect')), 0) into defl
    from unnest(tg) t join public.game_cards o on o.id = t where o.owner_id <> me;
  if defl > 0 then
    need := jsonb_set(need, '{any}', to_jsonb(coalesce((need ->> 'any')::int, 0) + defl));
    extra := extra || format('Deflect +%s', defl);
  end if;
  pay := public.partie_payer(p_game, me, p_epuiser, p_recycler, need);
  manque := array(select jsonb_array_elements_text(pay -> 'manque'));
  if cardinality(manque) > 0 and not p_force then
    raise exception 'Ressources insuffisantes : il manque %.', array_to_string(manque, ' et ');
  end if;

  -- La carte entre en jeu (143.4 unités épuisées, sauf Accelerate ; 149.1 équipements prêts) ou va sur la chaîne
  if hote.id is not null then p_zone := hote.zone; p_bf := hote.bf_id; end if;
  if p_zone = 'chaine' then
    select coalesce(max(position), 0) + 1 into pos from public.game_cards where game_id = p_game and zone = 'chaine';
  else
    select coalesce(max(position), 0) + 1 into pos from public.game_cards where game_id = p_game and owner_id = me and zone = p_zone;
  end if;
  update public.game_cards set zone = p_zone, bf_id = p_bf, position = pos, exhausted = (quoi = 'unit' and not accel),
      damage = 0, attached_to = hote.id, face_down = false, revealed = false,
      targets = case when p_zone = 'chaine' and cardinality(tg) > 0 then tg end, updated_at = now()
    where id = gc.id;
  if hote.id is not null then extra := extra || format('attaché à %s', public.partie_nom(hote.card_id)); end if;
  if arme.id is not null then
    update public.game_cards set attached_to = gc.id, zone = p_zone, bf_id = p_bf, updated_at = now() where id = arme.id;
    extra := extra || format('Weaponmaster : %s attaché', public.partie_nom(arme.card_id));
  end if;
  if embusc then extra := extra || 'Ambush'::text; end if;
  if cachee then extra := extra || 'depuis face cachée'::text; end if;

  if p_zone = 'chaine' then
    update public.games set priority = me, passes = 0, updated_at = now() where id = p_game;
  elsif g.sd_bf is not null and not chaine_av then
    update public.games set focus = public.partie_autre(p_game, me), priority = public.partie_autre(p_game, me), passes = 0, updated_at = now()
     where id = p_game;
  end if;

  ou := case p_zone when 'chaine' then 'sur la chaîne' when 'base' then 'en base'
             else 'sur ' || public.partie_nom(bf.card_id) end;
  if hote.id is not null then ou := case when p_zone = 'base' then 'en base' else 'sur ' || public.partie_zone_lib(p_zone, p_bf) end; end if;
  select string_agg(case when o.face_down then 'une carte face cachée' else public.partie_nom(o.card_id) end
                    || case when o.owner_id <> me then format(' (%s)', public.partie_pseudo(o.owner_id)) else '' end, ', ' order by t.i)
    into cibles
    from unnest(tg) with ordinality t(id, i) join public.game_cards o on o.id = t.id;
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s joue %s %s (%s)%s%s%s.', public.partie_pseudo(me), c.name_en, ou,
           public.partie_paye_txt(pay, (need ->> 'e')::int > 0 or (need #>> '{choix,n}')::int = 0),
           case when cardinality(extra) > 0 then ' — ' || array_to_string(extra, ' ; ') else '' end,
           case when cibles is not null then ' — cibles : ' || cibles else '' end,
           case when cardinality(manque) > 0 then format(' — coût non payé : %s', array_to_string(manque, ' et ')) else '' end),
    p_force);
  perform public.partie_apres(p_game, me);
  return jsonb_build_object('energie', pay -> 'e', 'puissance', pay -> 'p', 'reserve_energie', pay -> 'reserve_energie',
                            'reserve_puissance', pay -> 'reserve_puissance');
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Nouvelles actions : cacher (Hidden), équiper (Equip), Disarm, mots-clés du tour
-- ---------------------------------------------------------------------

-- Cacher une carte [Hidden] (811.1) : son tour, état ouvert, champ qu'on contrôle sans carte face cachée, 1 puissance toute couleur
create function public.partie_cacher(p_game uuid, p_card bigint, p_bf bigint,
                                     p_epuiser bigint[] default '{}', p_recycler bigint[] default '{}', p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_card, me);
  g public.games;
  bf public.game_cards;
  attente text;
  pay jsonb;
  manque text[];
  pos int;
begin
  select * into g from public.games where id = p_game for update;
  if g.status <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  if gc.zone not in ('main', 'champion') then raise exception 'Une carte se cache depuis ta main ou ta zone du Champion.'; end if;
  if not (public.partie_type(gc.card_id, 'unit') or public.partie_type(gc.card_id, 'gear') or public.partie_type(gc.card_id, 'spell')) then
    raise exception 'Seuls les unités, équipements et sorts se cachent.';
  end if;
  select * into bf from public.game_cards where id = p_bf and game_id = p_game and zone = 'champ_bataille' and bf_id is null;
  if bf.id is null then raise exception 'Champ de bataille introuvable.'; end if;
  if not p_force then
    if not (public.partie_kw(gc.card_id) ? 'hidden') then raise exception 'Seule une carte [Hidden] se cache (règle 811).'; end if;
    attente := public.partie_attente(p_game, me);
    if attente is not null then raise exception '%', attente; end if;
    if g.turn_player is distinct from me or g.sd_bf is not null
       or exists (select 1 from public.game_cards where game_id = p_game and zone = 'chaine') then
      raise exception 'On cache une carte pendant son tour, hors chaîne et hors affrontement (règle 811.1).';
    end if;
    if bf.controller is distinct from me then raise exception 'On cache une carte sur un champ de bataille qu''on contrôle (règle 811.1).'; end if;
    if exists (select 1 from public.game_cards where game_id = p_game and zone = 'champ_bataille' and bf_id = bf.id and face_down) then
      raise exception '% a déjà une carte face cachée (règle 811.1).', public.partie_nom(bf.card_id);
    end if;
  end if;
  pay := public.partie_payer(p_game, me, p_epuiser, p_recycler, jsonb_build_object('e', 0, 'any', 1));
  manque := array(select jsonb_array_elements_text(pay -> 'manque'));
  if cardinality(manque) > 0 and not p_force then
    raise exception 'Ressources insuffisantes : il manque %.', array_to_string(manque, ' et ');
  end if;
  select coalesce(max(position), 0) + 1 into pos from public.game_cards where game_id = p_game and owner_id = me and zone = 'champ_bataille';
  update public.game_cards set zone = 'champ_bataille', bf_id = bf.id, face_down = true, revealed = false, exhausted = false,
      damage = 0, attached_to = null, position = pos, updated_at = now()
    where id = gc.id;
  update public.game_cards set hidden_turn = g.turn_number where id = gc.id;
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s cache une carte sur %s (%s)%s.', public.partie_pseudo(me), public.partie_nom(bf.card_id), public.partie_paye_txt(pay, false),
           case when cardinality(manque) > 0 then format(' — coût non payé : %s', array_to_string(manque, ' et ')) else '' end), p_force);
  perform public.partie_apres(p_game, me);
end;
$$;

-- Équiper (818) : payer le coût d'Equip pour attacher l'équipement à une de ses unités. Capacité sans
-- [Reaction] : son tour, état ouvert (hors chaîne et affrontement). Résolue aussitôt (choix de Claude).
create function public.partie_equiper(p_game uuid, p_card bigint, p_hote bigint,
                                      p_epuiser bigint[] default '{}', p_recycler bigint[] default '{}', p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_card, me);
  g public.games;
  hote public.game_cards;
  cout jsonb := public.partie_kw(gc.card_id) -> 'equip';
  attente text;
  pay jsonb;
  manque text[];
begin
  select * into g from public.games where id = p_game for update;
  if g.status <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  if cout is null then raise exception 'Cette carte n''a pas [Equip].'; end if;
  if gc.zone not in ('base', 'champ_bataille') or gc.face_down then raise exception 'L''équipement doit être en jeu, face visible.'; end if;
  select * into hote from public.game_cards where id = p_hote and game_id = p_game;
  if hote.id is null or hote.owner_id <> me or hote.zone not in ('base', 'champ_bataille') or hote.face_down
     or not public.partie_type(hote.card_id, 'unit') then
    raise exception 'Equip : choisis une de tes unités en jeu.';
  end if;
  if gc.attached_to = hote.id then raise exception 'Cet équipement est déjà attaché à cette unité.'; end if;
  if not p_force then
    attente := public.partie_attente(p_game, me);
    if attente is not null then raise exception '%', attente; end if;
    if g.sd_bf is not null or exists (select 1 from public.game_cards where game_id = p_game and zone = 'chaine') then
      raise exception 'Equip se fait pendant son tour, hors chaîne et hors affrontement.';
    end if;
  end if;
  pay := public.partie_payer(p_game, me, p_epuiser, p_recycler, public.partie_need_add(jsonb_build_object('e', 0), cout));
  manque := array(select jsonb_array_elements_text(pay -> 'manque'));
  if cardinality(manque) > 0 and not p_force then
    raise exception 'Ressources insuffisantes : il manque %.', array_to_string(manque, ' et ');
  end if;
  update public.game_cards set attached_to = hote.id, zone = hote.zone, bf_id = hote.bf_id, updated_at = now() where id = gc.id;
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s équipe %s de %s (%s)%s.', public.partie_pseudo(me), public.partie_nom(hote.card_id), public.partie_nom(gc.card_id),
           public.partie_paye_txt(pay, false),
           case when cardinality(manque) > 0 then format(' — coût non payé : %s', array_to_string(manque, ' et ')) else '' end), p_force);
  perform public.partie_apres(p_game, me);
end;
$$;

-- Disarm (831) : l'attaquant choisit l'unité adverse du champ qui perd X Puissance ce tour (p_cible nul + p_force : ignorer)
create function public.partie_desarmer(p_game uuid, p_src bigint, p_cible bigint, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  g public.games;
  it jsonb;
  x int;
  cb public.game_cards;
begin
  select * into g from public.games where id = p_game for update;
  if me is distinct from g.attacker then raise exception 'Seul l''attaquant choisit la cible de Disarm.'; end if;
  select e into it from jsonb_array_elements(g.disarm) e where (e ->> 'src')::bigint = p_src;
  if it is null then raise exception 'Aucun Disarm en attente pour cette unité.'; end if;
  x := (it ->> 'x')::int;
  if p_cible is null then
    if not p_force then raise exception 'Disarm : choisis une unité adverse du champ du combat.'; end if;
  else
    select * into cb from public.game_cards where id = p_cible and game_id = p_game;
    if cb.id is null or (not p_force and not exists (select 1 from public.partie_camp(p_game, g.sd_bf, g.defender) u where u.id = cb.id)) then
      raise exception 'Disarm : choisis une unité adverse du champ du combat (règle 831).';
    end if;
    update public.game_cards set might_mod = might_mod - x, updated_at = now() where id = cb.id;
  end if;
  update public.games set disarm = coalesce((select jsonb_agg(e) from jsonb_array_elements(g.disarm) e where (e ->> 'src')::bigint <> p_src), '[]'::jsonb),
      updated_at = now() where id = p_game;
  perform public.partie_noter(p_game, me, 'evenement',
    case when cb.id is null then format('Disarm de %s ignoré.', public.partie_nom((select card_id from public.game_cards where id = p_src)))
         else format('Disarm %s de %s : %s (%s) −%s Puissance ce tour.', x, public.partie_nom((select card_id from public.game_cards where id = p_src)),
                     public.partie_nom(cb.card_id), public.partie_pseudo(cb.owner_id), x) end, p_force);
  perform public.partie_apres(p_game, me);
end;
$$;

-- Geste « Mots-clés (ce tour) » : mot-clé donné ou retiré à une unité en jeu par un effet appliqué à la main
create function public.partie_motcle(p_game uuid, p_card bigint, p_mot text, p_delta int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards;
  lib constant jsonb := '{"assault":"Assault","shield":"Shield","tank":"Tank","backline":"Backline","ganking":"Ganking","deflect":"Deflect"}';
  avant int; apres int;
begin
  if not (lib ? p_mot) then raise exception 'Mot-clé inconnu.'; end if;
  if p_delta not in (-1, 1) then raise exception 'Correction de +1 ou −1 seulement.'; end if;
  if (select status from public.games where id = p_game) <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  select * into gc from public.game_cards where id = p_card and game_id = p_game for update;
  if gc.id is null or gc.zone not in ('base', 'champ_bataille') or gc.face_down or not public.partie_type(gc.card_id, 'unit') then
    raise exception 'Seule une unité en jeu, face visible, reçoit un mot-clé.';
  end if;
  avant := public.partie_kwn(gc.id, p_mot);
  if p_delta < 0 and avant = 0 then raise exception 'Cette unité n''a pas ce mot-clé.'; end if;
  update public.game_cards set kw_mod = jsonb_set(kw_mod, array[p_mot], to_jsonb(coalesce((kw_mod ->> p_mot)::int, 0) + p_delta)),
      updated_at = now() where id = gc.id;
  apres := public.partie_kwn(gc.id, p_mot);
  perform public.partie_noter(p_game, me, 'geste',
    format('%s : %s (%s) %s [%s]%s (ce tour).', public.partie_pseudo(me), public.partie_nom(gc.card_id), public.partie_pseudo(gc.owner_id),
           case when apres > avant then 'gagne' else 'perd' end, lib ->> p_mot,
           case when p_mot in ('assault', 'shield', 'deflect') then format(' → %s', apres) else '' end));
  perform public.partie_apres(p_game, me);
end;
$$;

-- ---------------------------------------------------------------------
-- 10. Actions de l'étape D refaites : Ganking, Disarm, fin du tour
-- ---------------------------------------------------------------------

create or replace function public.partie_bouger(p_game uuid, p_cartes bigint[], p_zone text, p_bf bigint default null, p_force boolean default false)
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
  noms text;
  origines text;
  sans text;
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
    if p_zone = 'champ_bataille' then
      select string_agg(public.partie_nom(card_id), ', ') into sans from public.game_cards
       where id = any (ids) and zone = 'champ_bataille' and public.partie_kwn(id, 'ganking') = 0;
      if sans is not null then
        raise exception 'D''un champ de bataille à un autre, il faut [Ganking] (règle 810) : % doit passer par ta base.', sans;
      end if;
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

-- Passer (étape D refaite) : l'attaquant choisit d'abord la cible de son Disarm
create or replace function public.partie_passer(p_game uuid)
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
  if me = g.attacker and jsonb_array_length(g.disarm) > 0 then
    raise exception 'Disarm : choisis d''abord l''unité adverse qui perd de la Puissance (clic sur l''unité).';
  end if;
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

-- Passer le tour (étape D refaite) : mots-clés donnés ce tour et Disarm en attente retirés aussi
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
      passes = 0, resolving = null, attacker = null, defender = null, assign = '{}'::jsonb, disarm = '[]'::jsonb, updated_at = now() where id = p_game;
  update public.game_cards set contested_by = null, updated_at = now() where game_id = p_game and contested_by is not null;
  update public.game_cards set damage = 0, might_mod = 0, kw_mod = '{}'::jsonb, updated_at = now()
   where game_id = p_game and (damage <> 0 or might_mod <> 0 or kw_mod <> '{}'::jsonb);
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s termine son tour (dégâts, bonus de Puissance et mots-clés du tour retirés).', public.partie_pseudo(me)));
  perform public.partie_tour_debut(p_game, public.partie_autre(p_game, me));
  perform public.partie_apres(p_game, me);
end;
$$;

-- Répartition des dégâts (étape D refaite) : Tank d'abord, Backline en dernier (815, 826)
create or replace function public.partie_attribuer(p_game uuid, p_rep jsonb, p_force boolean default false)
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
    if exists (select 1 from public.partie_camp(p_game, g.sd_bf, opp) u, public.partie_camp(p_game, g.sd_bf, opp) v
                where coalesce((rep ->> u.id::text)::int, 0) > 0 and v.rang < u.rang and coalesce((rep ->> v.id::text)::int, 0) < v.letal) then
      raise exception 'Les unités avec [Tank] reçoivent leurs dégâts mortels avant les autres, celles avec [Backline] après les autres (règles 815, 826).';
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

-- ---------------------------------------------------------------------
-- 11. Lecture de l'état : mots-clés, carte cachée, Disarm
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
                        'attacker', g.attacker, 'defender', g.defender, 'assign', g.assign, 'disarm', g.disarm)
                 from public.games g where g.id = p_game),
      'cards', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', gc.id, 'owner', gc.owner_id,
                 'card', case when gc.face_down and gc.owner_id <> me then null else gc.card_id end,
                 'zone', gc.zone, 'pos', gc.position, 'exhausted', gc.exhausted, 'damage', gc.damage,
                 'bf', gc.bf_id, 'att', gc.attached_to, 'down', gc.face_down, 'rev', gc.revealed,
                 'ctrl', gc.controller, 'scored', gc.scored, 'tg', gc.targets, 'cb', gc.contested_by, 'mm', gc.might_mod,
                 'pw', case when gc.zone in ('base', 'champ_bataille', 'champion') and not gc.face_down
                             and public.partie_type(gc.card_id, 'unit') then public.partie_puissance(gc.id) end,
                 'kw', case when gc.face_down then case when gc.owner_id = me then public.partie_kw(gc.card_id) end
                            when gc.zone in ('base', 'champ_bataille') then public.partie_kwe(gc.id)
                            else public.partie_kw(gc.card_id) end,
                 'km', case when gc.kw_mod <> '{}'::jsonb then gc.kw_mod end,
                 'ht', case when gc.owner_id = me then gc.hidden_turn end)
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
-- 12. Droits
-- ---------------------------------------------------------------------

revoke execute on function public.partie_paye_txt(jsonb, boolean), public.partie_need_add(jsonb, jsonb, boolean)
  from public, anon, authenticated;
revoke execute on function
  public.partie_jouer(uuid, bigint, text, bigint, bigint[], bigint[], bigint[], boolean, jsonb),
  public.partie_cacher(uuid, bigint, bigint, bigint[], bigint[], boolean),
  public.partie_equiper(uuid, bigint, bigint, bigint[], bigint[], boolean),
  public.partie_desarmer(uuid, bigint, bigint, boolean),
  public.partie_motcle(uuid, bigint, text, int)
  from public, anon;
grant execute on function
  public.partie_jouer(uuid, bigint, text, bigint, bigint[], bigint[], bigint[], boolean, jsonb),
  public.partie_cacher(uuid, bigint, bigint, bigint[], bigint[], boolean),
  public.partie_equiper(uuid, bigint, bigint, bigint[], bigint[], boolean),
  public.partie_desarmer(uuid, bigint, bigint, boolean),
  public.partie_motcle(uuid, bigint, text, int)
  to authenticated;

commit;
