-- =====================================================================
-- Rift+ (dépôt RiftCopains) — plateau en ligne, étape E2 : Hunt (XP),
-- Vision, Repeat, Flow, Empower
-- À exécuter une seule fois dans Supabase > SQL Editor > New query,
-- APRÈS migration_plateau_motscles.sql (étape E1).
--
-- Référence : Core Rules officielles du 9 octobre 2026 (310.1.a et
-- 338.1.a capacités activées ; 337.4 et 346.1 capacités déclenchées ;
-- 729-733 XP ; 817 Vision ; 820 Repeat ; 823 Hunt ; 827-828 Empower ;
-- 829 Flow).
--
-- Choix de Bastien (2026-12-13) : XP corrigée de ±1 librement (notée à
-- l'historique) ; Vision et Empower posés sur la chaîne (l'adversaire
-- peut répondre) ; Repeat proposé par une case décochée dans la fenêtre
-- « Jouer », sort marqué sur la chaîne ; Flow joué depuis la défausse,
-- puis banni.
--
-- Fonctionnement :
--  * XP : compteur par joueur (game_players.xp), public, jamais sous 0 ;
--    Hunt X : quand le joueur conquiert ou tient un champ, chaque unité
--    [Hunt] qu'il y a lui donne X XP (appliqué tout de suite, comme le
--    point) ; gains et dépenses des cartes : geste ±1 (partie_xp) ;
--  * Vision : quand une unité ou un équipement [Vision] est joué, une
--    capacité « Vision » est posée sur la chaîne (ligne de game_cards avec
--    effet = 'vision', jamais une carte) ; à sa résolution, son auteur
--    regarde le dessus de son deck et le recycle ou non (partie_vision) ;
--  * Empower : action « Empower » sur une carte en jeu (base, champ de
--    bataille, Légende) : son tour, priorité, état ouvert neutre ; coût
--    payé (épuiser la carte si le coût contient :rb_exhaust:), capacité
--    posée sur la chaîne, la carte devient Empowered à la résolution ;
--    statut perdu quand la carte quitte le plateau ; geste pour le
--    retirer ou le donner (effets de cartes) ;
--  * Repeat : coûts additionnels lus sur la ligne « [Repeat] … » (un ou
--    plusieurs, séparés par « / ») ; sort marqué « Repeat » sur la chaîne,
--    effet appliqué à la main une fois de plus par coût payé ;
--  * Flow : sort joué depuis sa défausse pour son coût de Flow (au lieu
--    de son coût), même moment que d'habitude ; banni au lieu de quitter
--    la chaîne vers une autre zone (829.1.b.1) ;
--  * coûts « spéciaux » (texte en plus des symboles : « Discard 1 »,
--    « Kill a friendly unit », coût réduit, choix entre deux coûts) :
--    réglés à la main avec « Forcer ».
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Colonnes
-- ---------------------------------------------------------------------

alter table public.game_players
  add column xp integer not null default 0 check (xp >= 0);            -- XP du joueur (729-733)

alter table public.game_cards
  add column effet     text check (effet in ('vision', 'empower')),    -- capacité posée sur la chaîne (pas une carte)
  add column source    bigint,                                         -- carte qui a produit la capacité
  add column repeats   integer not null default 0,                     -- coûts de Repeat payés (sort sur la chaîne)
  add column flow      boolean not null default false,                 -- sort joué par Flow (banni en quittant la chaîne)
  add column empowered boolean not null default false;                 -- statut Empowered (827.2)

-- Flow : banni au lieu de quitter la chaîne ; statuts perdus quand la carte quitte le plateau
create function public.game_cards_e2()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.zone = 'chaine' and new.zone <> 'chaine' and old.flow and old.effet is null then new.zone := 'bannissement'; end if;
  if new.zone <> 'chaine' then new.flow := false; new.repeats := 0; end if;
  if new.zone not in ('base', 'champ_bataille', 'legende') then new.empowered := false; end if;
  return new;
end;
$$;
create trigger game_cards_e2 before update of zone on public.game_cards
  for each row execute function public.game_cards_e2();

-- Une capacité retirée de la chaîne (résolue, ou retirée par un geste) disparaît
create function public.game_cards_effet_fin()
returns trigger language plpgsql set search_path = ''
as $$
begin
  delete from public.game_cards where id = new.id;
  return null;
end;
$$;
create trigger game_cards_effet_fin after update of zone on public.game_cards
  for each row when (new.effet is not null and new.zone <> 'chaine') execute function public.game_cards_effet_fin();

revoke execute on function public.game_cards_e2(), public.game_cards_effet_fin() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Lecture des mots-clés : coûts de Flow, Repeat et Empower
-- ---------------------------------------------------------------------
-- flow, empower : { e, p } (+ alt : coût spécial ; empower : x = épuiser la carte, once = « Use only if not Empowered ») ;
-- repeat : liste de coûts [{ e, p, alt? }] (« [Repeat] — :rb_energy_1: / :rb_rune_rainbow: »)

create or replace function public.partie_kw(p_card text)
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
    'vision', 'unique', 'hunt', 'repeat', 'flow', 'empower'];
  valeur constant text[] := array['assault', 'shield', 'deflect', 'disarm', 'hunt'];
  avant text;
  morceau text;
  lst jsonb;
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
      elsif k in ('flow', 'repeat', 'empower') then
        -- coût après le mot-clé (symboles, ou « — » suivi d'un coût) ; sinon ce n'est pas une ligne de mot-clé
        if rest !~ '^(—|-|:rb_)' then ok := false; exit; end if;
        avant := split_part(rest, '(', 1);
        if k = 'repeat' then
          lst := '[]'::jsonb;
          foreach morceau in array string_to_array(avant, '/') loop
            lst := lst || jsonb_build_array(public.partie_cout(split_part(morceau, '. ', 1))
                     || case when regexp_replace(morceau, ':rb_[a-z0-9_]+:', '', 'g') ~ '[A-Za-z]{2,}' then jsonb_build_object('alt', true) else '{}'::jsonb end);
          end loop;
          loc := loc || jsonb_build_object('repeat', lst);
        else
          loc := loc || jsonb_build_object(k, public.partie_cout(split_part(avant, '. ', 1))
                   || case when regexp_replace(avant, ':rb_[a-z0-9_]+:', '', 'g') ~ '[A-Za-z]{2,}' then jsonb_build_object('alt', true) else '{}'::jsonb end
                   || case when k = 'empower' and avant ~ ':rb_exhaust:' then jsonb_build_object('x', true) else '{}'::jsonb end
                   || case when k = 'empower' then jsonb_build_object('once', rest ~* 'only if not') else '{}'::jsonb end);
        end if;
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

-- Nom d'un élément de la chaîne (carte, ou capacité « Vision de X » / « Empower de X »)
create function public.partie_chaine_nom(p_gc bigint)
returns text language sql stable security definer set search_path = ''
as $$
  select case gc.effet when 'vision' then 'Vision de ' when 'empower' then 'Empower de ' else '' end || public.partie_nom(gc.card_id)
    from public.game_cards gc where gc.id = p_gc
$$;
revoke execute on function public.partie_chaine_nom(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Points et Hunt ; priorité et chaîne (noms des capacités)
-- ---------------------------------------------------------------------

-- Marquer un champ de bataille (étape B refaite) : Hunt (823)
create or replace function public.partie_marquer(p_game uuid, p_user uuid, p_bf bigint, p_mode text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  t int := (select turn_number from public.games where id = p_game);
  bf public.game_cards;
  pts int;
  nom text;
  hunt int;
  noms text;
  tot int;
begin
  select * into bf from public.game_cards where id = p_bf for update;
  if coalesce((bf.scored ->> p_user::text)::int, -1) = t then return; end if;   -- déjà marqué ce tour
  update public.game_cards set scored = scored || jsonb_build_object(p_user::text, t), updated_at = now() where id = p_bf;
  nom := public.partie_nom(bf.card_id);
  -- Hunt (823) : chaque unité [Hunt X] du joueur sur ce champ, quand il conquiert ou tient, lui fait gagner X XP
  select coalesce(sum(h.n), 0), string_agg(public.partie_nom(h.card_id) || case when h.n > 1 then ' ' || h.n else '' end, ', ' order by h.id)
    into hunt, noms
    from (select u.id, u.card_id, public.partie_kwn(u.id, 'hunt') n from public.game_cards u
           where u.game_id = p_game and u.zone = 'champ_bataille' and u.bf_id = p_bf and u.owner_id = p_user and not u.face_down) h
   where h.n > 0;
  if hunt > 0 then
    update public.game_players set xp = xp + hunt, updated_at = now() where game_id = p_game and user_id = p_user returning xp into tot;
    perform public.partie_noter(p_game, p_user, 'evenement',
      format('%s %s %s : +%s XP (Hunt : %s) → %s XP.', public.partie_pseudo(p_user),
             case when p_mode = 'tenue' then 'tient' else 'conquiert' end, nom, hunt, noms, tot));
  end if;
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

-- Raison d'attendre (étape D refaite) : nom des capacités
create or replace function public.partie_attente(p_game uuid, p_user uuid)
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
                  public.partie_chaine_nom(g.resolving),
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

-- Passer la priorité ou le focus (étape E1 refaite) : nom des capacités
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
               public.partie_chaine_nom(top.id), public.partie_pseudo(top.owner_id)));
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

-- Résoudre l'élément de la chaîne (étape D refaite) : capacités (Vision, Empower), Repeat, Flow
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
  src public.game_cards;
begin
  select * into g from public.games where id = p_game for update;
  if gc.zone <> 'chaine' then raise exception 'Cette carte n''est pas sur la chaîne.'; end if;
  if not p_force then
    if g.resolving is not null and g.resolving <> gc.id then
      raise exception '% se résout d''abord.', public.partie_chaine_nom(g.resolving);
    end if;
    if g.resolving is null then
      raise exception 'Un sort se résout quand les deux joueurs ont passé la priorité (bouton « Passer »).';
    end if;
  end if;
  if gc.effet is not null then
    -- Capacité (Vision, Empower) : appliquée, puis retirée de la chaîne (ce n'est pas une carte)
    if gc.effet = 'empower' then
      select * into src from public.game_cards where id = gc.source;
      if src.id is not null and src.zone in ('base', 'champ_bataille', 'legende') and not src.face_down then
        update public.game_cards set empowered = true, updated_at = now() where id = src.id;
        perform public.partie_noter(p_game, me, 'evenement',
          format('%s résout Empower : %s devient Empowered.', public.partie_pseudo(me), public.partie_nom(gc.card_id)), p_force);
      else
        perform public.partie_noter(p_game, me, 'evenement',
          format('%s résout Empower de %s : sans effet, la carte n''est plus en jeu.', public.partie_pseudo(me), public.partie_nom(gc.card_id)), p_force);
      end if;
    else
      perform public.partie_noter(p_game, me, 'evenement',
        format('%s résout Vision de %s.', public.partie_pseudo(me), public.partie_nom(gc.card_id)), p_force);
    end if;
    delete from public.game_cards where id = gc.id;
  else
    update public.game_cards set zone = 'defausse', targets = null, bf_id = null, exhausted = false, updated_at = now(),
        position = (select coalesce(max(position), 0) + 1 from public.game_cards where game_id = p_game and owner_id = me and zone = 'defausse')
      where id = gc.id;                     -- un sort joué par Flow est banni à la place (déclencheur game_cards_e2)
    perform public.partie_noter(p_game, me, 'evenement',
      format('%s résout %s (effet appliqué à la main%s), puis le %s.', public.partie_pseudo(me), public.partie_nom(gc.card_id),
             case when gc.repeats > 0 then format(' %s fois : Repeat', gc.repeats + 1) else '' end,
             case when gc.flow then 'bannit (Flow)' else 'met dans sa défausse' end),
      p_force);
  end if;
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

-- ---------------------------------------------------------------------
-- 4. Jouer une carte (étape E1 refaite) : Flow, Repeat, Vision ; état de la partie
-- ---------------------------------------------------------------------
-- p_opts : { accelerate, arme, hote (étape E1), repeat : [numéros des coûts de Repeat payés] }

create or replace function public.partie_jouer(p_game uuid, p_card bigint, p_zone text, p_bf bigint default null,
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
  flowp boolean;
  rp int[] := '{}';
  i int;
  vis boolean := false;
  vpos int;
begin
  select * into g from public.games where id = p_game for update;
  if g.status <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  select * into c from public.cards where id = gc.card_id;
  kw := public.partie_kw(c.id);
  cachee := gc.zone = 'champ_bataille' and gc.face_down and gc.bf_id is not null;
  flowp := gc.zone = 'defausse';
  if gc.zone not in ('main', 'champion', 'defausse') and not cachee then
    raise exception 'Une carte se joue depuis ta main, ta zone du Champion, face cachée (Hidden) ou ta défausse (Flow).';
  end if;
  quoi := case when 'unit' = any (c.card_types) then 'unit' when 'gear' = any (c.card_types) then 'gear'
               when 'spell' = any (c.card_types) then 'spell' end;
  if quoi is null then raise exception 'Seuls les unités, équipements et sorts se jouent.'; end if;
  -- Flow (829) : un sort [Flow] se joue depuis la défausse pour son coût de Flow, puis il est banni
  if flowp and quoi <> 'spell' then raise exception 'Seul un sort [Flow] se joue depuis la défausse (règle 829).'; end if;
  if flowp and not p_force and not (kw ? 'flow') then raise exception 'Seul un sort [Flow] se joue depuis la défausse (règle 829).'; end if;
  if flowp and not p_force and coalesce((kw #>> '{flow,alt}')::boolean, false) then
    raise exception 'Coût de Flow spécial (voir le texte de la carte) : règle-le à la main, puis « Forcer ».';
  end if;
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

  -- Repeat (820) : coûts additionnels optionnels, chacun payé une fois au plus (p_opts.repeat = numéros des coûts)
  if jsonb_typeof(p_opts -> 'repeat') = 'array' and jsonb_array_length(p_opts -> 'repeat') > 0 then
    if quoi <> 'spell' or jsonb_typeof(kw -> 'repeat') is distinct from 'array' then raise exception 'Cette carte n''a pas [Repeat].'; end if;
    rp := array(select x::int from jsonb_array_elements_text(p_opts -> 'repeat') x);
    if (select count(distinct x) from unnest(rp) x) <> cardinality(rp)
       or exists (select 1 from unnest(rp) x where x < 0 or x >= jsonb_array_length(kw -> 'repeat')) then
      raise exception 'Repeat : chaque coût ne se paie qu''une fois (règle 820.1.c).';
    end if;
    if not p_force and exists (select 1 from unnest(rp) x where coalesce((kw -> 'repeat' -> x ->> 'alt')::boolean, false)) then
      raise exception 'Coût de Repeat spécial (voir le texte de la carte) : règle-le à la main, puis « Forcer ».';
    end if;
  end if;

  -- Coût : carte (rien depuis face cachée, 811.1), Accelerate, Weaponmaster (Equip moins une puissance
  -- toute couleur), Deflect des cibles adverses (809)
  doms := array(select x from unnest(c.domains) x where x <> 'colorless');
  need := jsonb_build_object('e', case when cachee then 0 else greatest(coalesce(c.energy, 0), 0) end,
                             'choix', jsonb_build_object('doms', to_jsonb(doms), 'n', case when cachee then 0 else greatest(coalesce(c.power, 0), 0) end));
  if flowp and kw ? 'flow' then         -- coût de Flow à la place du coût de la carte (829.1.c)
    need := public.partie_need_add(jsonb_build_object('e', 0, 'choix', jsonb_build_object('doms', to_jsonb(doms), 'n', 0)), kw -> 'flow');
  end if;
  if flowp then extra := extra || 'Flow : depuis la défausse, banni ensuite'::text; end if;
  foreach i in array rp loop need := public.partie_need_add(need, kw -> 'repeat' -> i); end loop;
  if cardinality(rp) > 0 then extra := extra || format('Repeat payé : effet appliqué %s fois', cardinality(rp) + 1); end if;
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
      targets = case when p_zone = 'chaine' and cardinality(tg) > 0 then tg end,
      flow = (p_zone = 'chaine' and flowp), repeats = case when p_zone = 'chaine' then cardinality(rp) else 0 end, updated_at = now()
    where id = gc.id;
  if hote.id is not null then extra := extra || format('attaché à %s', public.partie_nom(hote.card_id)); end if;
  if arme.id is not null then
    update public.game_cards set attached_to = gc.id, zone = p_zone, bf_id = p_bf, updated_at = now() where id = arme.id;
    extra := extra || format('Weaponmaster : %s attaché', public.partie_nom(arme.card_id));
  end if;
  if embusc then extra := extra || 'Ambush'::text; end if;
  if cachee then extra := extra || 'depuis face cachée'::text; end if;
  -- Vision (817) : capacité déclenchée quand le permanent est joué, posée sur la chaîne (choix de Bastien)
  vis := quoi in ('unit', 'gear') and kw ? 'vision' and p_zone <> 'chaine';
  if vis then
    select coalesce(max(position), 0) + 1 into vpos from public.game_cards where game_id = p_game and zone = 'chaine';
    insert into public.game_cards (game_id, owner_id, card_id, zone, position, effet, source)
      values (p_game, me, gc.card_id, 'chaine', vpos, 'vision', gc.id);
    extra := extra || 'Vision sur la chaîne'::text;
  end if;

  -- Une chaîne ouverte par une capacité déclenchée (Vision) ne fait pas passer le focus (346.1) : il passe après sa résolution
  if p_zone = 'chaine' or vis then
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

-- État de la partie (étape E1 refaite) : capacités, Repeat, Flow, Empowered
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
                 'kw', case when gc.effet is not null then null when gc.face_down then case when gc.owner_id = me then public.partie_kw(gc.card_id) end
                            when gc.zone in ('base', 'champ_bataille') then public.partie_kwe(gc.id)
                            else public.partie_kw(gc.card_id) end,
                 'km', case when gc.kw_mod <> '{}'::jsonb then gc.kw_mod end,
                 'ht', case when gc.owner_id = me then gc.hidden_turn end,
                 'effet', gc.effet, 'src', gc.source,
                 'rp', case when gc.repeats > 0 then gc.repeats end,
                 'fl', case when gc.flow then true end,
                 'emp', case when gc.empowered then true end)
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
-- 5. Nouvelles actions : XP, Vision, Empower
-- ---------------------------------------------------------------------

-- XP corrigée à la main (gains et dépenses des effets de cartes) : libre, notée à l'historique (choix de Bastien)
create function public.partie_xp(p_game uuid, p_delta int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  v int;
begin
  if (select status from public.games where id = p_game) <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 20 then raise exception 'Variation d''XP invalide.'; end if;
  select xp into v from public.game_players where game_id = p_game and user_id = me for update;
  if v + p_delta < 0 then raise exception 'L''XP ne descend pas sous 0 (tu en as %).', v; end if;
  update public.game_players set xp = xp + p_delta, updated_at = now() where game_id = p_game and user_id = me;
  perform public.partie_noter(p_game, me, 'geste',
    format('%s : %s%s XP (effet de carte appliqué à la main) → %s XP.', public.partie_pseudo(me),
           case when p_delta > 0 then '+' else '−' end, abs(p_delta), v + p_delta));
  perform public.partie_apres(p_game, me);
end;
$$;

-- Vision (817) : à la résolution, son auteur regarde le dessus de son deck et le recycle ou non, puis la capacité se résout
create function public.partie_vision(p_game uuid, p_effet bigint, p_recycler boolean, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_effet, me);
  g public.games;
  dessus bigint;
begin
  select * into g from public.games where id = p_game for update;
  if gc.effet is distinct from 'vision' or gc.zone <> 'chaine' then raise exception 'Ce n''est pas une Vision sur la chaîne.'; end if;
  if not p_force and g.resolving is distinct from gc.id then
    raise exception 'La Vision se résout quand les deux joueurs ont passé la priorité (bouton « Passer »).';
  end if;
  select id into dessus from public.game_cards where game_id = p_game and owner_id = me and zone = 'deck' order by position, id limit 1;
  if p_recycler and dessus is not null then
    update public.game_cards set position = (select max(position) + 1 from public.game_cards where game_id = p_game and owner_id = me and zone = 'deck'),
        updated_at = now() where id = dessus;
  end if;
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s regarde la carte du dessus de son deck (Vision) et %s.', public.partie_pseudo(me),
           case when dessus is null then 'n''en trouve aucune' when p_recycler then 'la recycle (dessous du deck)' else 'la laisse dessus' end));
  perform public.partie_resoudre(p_game, p_effet, p_force);
end;
$$;

-- Empower (827) : capacité activée d'une carte en jeu (base, champ de bataille, Légende), posée sur la chaîne
create function public.partie_empower(p_game uuid, p_card bigint, p_epuiser bigint[] default '{}', p_recycler bigint[] default '{}',
                                      p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards := public.partie_ma_carte(p_game, p_card, me);
  g public.games;
  cout jsonb := public.partie_kw(gc.card_id) -> 'empower';
  attente text;
  pay jsonb;
  manque text[];
  pos int;
begin
  select * into g from public.games where id = p_game for update;
  if g.status <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  if cout is null then raise exception 'Cette carte n''a pas [Empower].'; end if;
  if gc.zone not in ('base', 'champ_bataille', 'legende') or gc.face_down then
    raise exception 'Empower : la carte doit être en jeu, face visible (base, champ de bataille ou Légende).';
  end if;
  if not p_force then
    if gc.empowered and coalesce((cout ->> 'once')::boolean, true) then
      raise exception 'Cette carte est déjà Empowered (« Use only if not Empowered », règle 827.1.c).';
    end if;
    if exists (select 1 from public.game_cards where game_id = p_game and zone = 'chaine' and effet = 'empower' and source = gc.id) then
      raise exception 'Un Empower de cette carte attend déjà sur la chaîne.';
    end if;
    attente := public.partie_attente(p_game, me);
    if attente is not null then raise exception '%', attente; end if;
    if g.sd_bf is not null or exists (select 1 from public.game_cards where game_id = p_game and zone = 'chaine') then
      raise exception 'Une capacité activée se joue pendant son tour, hors chaîne et hors affrontement (règles 310.1.a, 338.1.a).';
    end if;
    if coalesce((cout ->> 'alt')::boolean, false) then
      raise exception 'Coût d''Empower spécial (voir le texte de la carte) : règle-le à la main, puis « Forcer ».';
    end if;
    if coalesce((cout ->> 'x')::boolean, false) and gc.exhausted then
      raise exception 'Le coût d''Empower épuise la carte : elle doit être prête (règle 415.4).';
    end if;
  end if;
  if coalesce((cout ->> 'x')::boolean, false) then update public.game_cards set exhausted = true, updated_at = now() where id = gc.id; end if;
  pay := public.partie_payer(p_game, me, p_epuiser, p_recycler, public.partie_need_add(jsonb_build_object('e', 0), cout));
  manque := array(select jsonb_array_elements_text(pay -> 'manque'));
  if cardinality(manque) > 0 and not p_force then
    raise exception 'Ressources insuffisantes : il manque %.', array_to_string(manque, ' et ');
  end if;
  select coalesce(max(position), 0) + 1 into pos from public.game_cards where game_id = p_game and zone = 'chaine';
  insert into public.game_cards (game_id, owner_id, card_id, zone, position, effet, source)
    values (p_game, me, gc.card_id, 'chaine', pos, 'empower', gc.id);
  update public.games set priority = me, passes = 0, updated_at = now() where id = p_game;
  perform public.partie_noter(p_game, me, 'evenement',
    format('%s active Empower de %s (%s%s) : sur la chaîne%s.', public.partie_pseudo(me), public.partie_nom(gc.card_id),
           public.partie_paye_txt(pay, (cout ->> 'e')::int > 0 or cout -> 'p' = '{}'::jsonb),
           case when coalesce((cout ->> 'x')::boolean, false) then ' ; carte épuisée' else '' end,
           case when cardinality(manque) > 0 then format(' — coût non payé : %s', array_to_string(manque, ' et ')) else '' end), p_force);
  perform public.partie_apres(p_game, me);
end;
$$;

-- Geste : donner ou retirer le statut Empowered (effets de cartes appliqués à la main, ex. Lacerate) ; toute carte en jeu
create function public.partie_empowered(p_game uuid, p_card bigint, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.partie_moi(p_game);
  gc public.game_cards;
begin
  if (select status from public.games where id = p_game) <> 'en_cours' then raise exception 'La partie est terminée.'; end if;
  select * into gc from public.game_cards where id = p_card and game_id = p_game for update;
  if gc.id is null or gc.effet is not null or gc.zone not in ('base', 'champ_bataille', 'legende') or gc.face_down then
    raise exception 'Empowered : choisis une carte en jeu, face visible.';
  end if;
  update public.game_cards set empowered = coalesce(p_on, false), updated_at = now() where id = gc.id;
  perform public.partie_noter(p_game, me, 'geste',
    format('%s %s %s%s (effet de carte appliqué à la main).', public.partie_pseudo(me),
           case when p_on then 'rend Empowered' else 'retire le statut Empowered de' end, public.partie_nom(gc.card_id),
           case when gc.owner_id <> me then format(' (%s)', public.partie_pseudo(gc.owner_id)) else '' end));
  perform public.partie_apres(p_game, me);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Droits
-- ---------------------------------------------------------------------

revoke execute on function
  public.partie_xp(uuid, int),
  public.partie_vision(uuid, bigint, boolean, boolean),
  public.partie_empower(uuid, bigint, bigint[], bigint[], boolean),
  public.partie_empowered(uuid, bigint, boolean)
  from public, anon;
grant execute on function
  public.partie_xp(uuid, int),
  public.partie_vision(uuid, bigint, boolean, boolean),
  public.partie_empower(uuid, bigint, bigint[], bigint[], boolean),
  public.partie_empowered(uuid, bigint, boolean)
  to authenticated;

commit;
