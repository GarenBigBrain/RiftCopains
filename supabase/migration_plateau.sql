-- =====================================================================
-- Rift+ (dépôt RiftCopains) — plateau de jeu en ligne, étape 1 : salon et base
-- À exécuter une seule fois dans Supabase > SQL Editor > New query.
--
-- Cadrage validé par Bastien (2026-12-12) : 1v1 d'abord, PC seulement,
-- pas de moteur de règles (les joueurs appliquent les règles eux-mêmes),
-- seuls les decks complets peuvent lancer une partie (12 runes, 3 champs
-- de bataille). Choix de l'étape 1 : decks du joueur seulement ; les deux
-- autres comptes peuvent regarder une partie (zones visibles seulement).
--
-- Principes :
--  * Le site ne modifie jamais ces tables directement : tout passe par les
--    fonctions ci-dessous (security definer), qui vérifient qui appelle.
--  * Information cachée protégée par la base (RLS) : personne ne lit l'ordre
--    d'un deck ; seul son propriétaire lit sa main et ses champs de bataille
--    non tirés. Les nombres de cartes cachées sont tenus dans game_players.
--  * Mélanges et tirages au sort faits par la base (gen_random_uuid, tirage
--    cryptographique), jamais par le navigateur.
--  * Les decks sont recopiés au lancement : modifier ou supprimer un deck
--    ensuite ne change pas la partie.
-- Aucune donnée existante n'est modifiée.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------

create table public.games (
  id            uuid primary key default gen_random_uuid(),
  created_by    uuid not null references public.profiles (id) on delete cascade,
  format        text not null default '1v1' check (format in ('1v1')),
  status        text not null default 'invitation'
                check (status in ('invitation', 'preparation', 'en_cours', 'terminee', 'annulee')),
  first_player  uuid references public.profiles (id) on delete set null,
  winner        uuid references public.profiles (id) on delete set null,
  end_reason    text check (end_reason in ('refus', 'annulation', 'abandon', 'victoire')),
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  ended_at      timestamptz,
  updated_at    timestamptz not null default now()
);

create index games_status_idx on public.games (status, updated_at desc);

create table public.game_players (
  game_id          uuid not null references public.games (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  seat             smallint not null check (seat in (1, 2)),
  accepted         boolean not null default false,
  deck_id          uuid references public.decks (id) on delete set null,
  deck_name        text,                       -- copie au choix du deck
  legend_id        text references public.cards (id),
  battlefield_id   text references public.cards (id),  -- champ de bataille tiré au lancement
  points           integer not null default 0 check (points >= 0),
  deck_count       integer not null default 0,
  rune_deck_count  integer not null default 0,
  hand_count       integer not null default 0,
  updated_at       timestamptz not null default now(),
  primary key (game_id, user_id),
  unique (game_id, seat)
);

create index game_players_user_idx on public.game_players (user_id);

-- Une ligne par carte physique de la partie
create table public.game_cards (
  id         bigint generated always as identity primary key,
  game_id    uuid not null references public.games (id) on delete cascade,
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  card_id    text not null references public.cards (id),
  zone       text not null check (zone in (
               'legende', 'champion', 'deck', 'deck_runes', 'main', 'base', 'runes',
               'champ_bataille', 'defausse', 'bannissement', 'hors_jeu')),
  position   integer not null default 0,     -- ordre dans la zone (deck : 1 = dessus)
  exhausted  boolean not null default false,
  damage     integer not null default 0 check (damage >= 0),
  updated_at timestamptz not null default now()
);

create index game_cards_game_idx on public.game_cards (game_id, owner_id, zone, position);

-- ---------------------------------------------------------------------
-- 2. Sécurité (RLS) : lecture seulement, écriture par les fonctions
-- ---------------------------------------------------------------------

alter table public.games        enable row level security;
alter table public.game_players enable row level security;
alter table public.game_cards   enable row level security;

create policy "lecture comptes connectés" on public.games        for select to authenticated using (true);
create policy "lecture comptes connectés" on public.game_players for select to authenticated using (true);
-- Zones visibles de tous ; main et champs non tirés pour leur seul propriétaire ;
-- deck et deck de runes illisibles (ordre secret, même pour le propriétaire).
create policy "zones visibles" on public.game_cards for select to authenticated
  using (zone not in ('deck', 'deck_runes', 'main', 'hors_jeu')
         or (zone in ('main', 'hors_jeu') and owner_id = (select auth.uid())));

grant select on public.games, public.game_players, public.game_cards to authenticated;
grant all on public.games, public.game_players, public.game_cards to service_role;

-- ---------------------------------------------------------------------
-- 3. Fonctions internes
-- ---------------------------------------------------------------------

-- Vérifie qu'un deck peut lancer une partie ; renvoie un message d'erreur ou null.
-- Structure seulement : légalité complète (domaines, interdictions, exemplaires)
-- contrôlée par le site avant l'envoi.
create function public.partie_deck_incomplet(p_deck uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d public.decks;
  n_ch int; n_main int; n_runes int; n_bf int; n_bf_noms int; n_bf_types int;
begin
  select * into d from public.decks where id = p_deck;
  if d.id is null then return 'Deck introuvable.'; end if;
  if d.format <> 'construit' then return 'Seuls les decks du format Construit se jouent en 1v1.'; end if;
  if d.legend_id is null then return 'Le deck n''a pas de Légende.'; end if;
  select coalesce(sum(quantity) filter (where zone = 'champion'), 0),
         coalesce(sum(quantity) filter (where zone in ('principal', 'champion')), 0),
         coalesce(sum(quantity) filter (where zone = 'runes'), 0),
         coalesce(sum(quantity) filter (where zone = 'champs_de_bataille'), 0)
    into n_ch, n_main, n_runes, n_bf
    from public.deck_cards where deck_id = p_deck;
  select count(distinct c.name_en), count(*) filter (where 'battlefield' = any (c.card_types))
    into n_bf_noms, n_bf_types
    from public.deck_cards dc join public.cards c on c.id = dc.card_id
   where dc.deck_id = p_deck and dc.zone = 'champs_de_bataille';
  if n_ch <> 1 then return 'Il faut un Champion choisi.'; end if;
  if n_main < 40 then return format('Deck principal : %s / 40 cartes.', n_main); end if;
  if n_runes <> 12 then return format('Runes : %s / 12.', n_runes); end if;
  if n_bf <> 3 or n_bf_noms <> 3 or n_bf_types <> 3 then return 'Il faut 3 champs de bataille de noms différents.'; end if;
  return null;
end;
$$;

-- Lancement : recopie des decks, mélanges, tirage des champs de bataille et du premier joueur
create function public.partie_lancer(p_game uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p record;
  bf text;
begin
  for p in select * from public.game_players where game_id = p_game loop
    -- Légende et Champion choisi
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, d.legend_id, 'legende', 1 from public.decks d where d.id = p.deck_id;
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, dc.card_id, 'champion', 1
        from public.deck_cards dc where dc.deck_id = p.deck_id and dc.zone = 'champion';
    -- Deck principal et deck de runes mélangés (une ligne par exemplaire)
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, x.card_id, 'deck', row_number() over (order by gen_random_uuid())
        from (select dc.card_id from public.deck_cards dc, generate_series(1, dc.quantity)
               where dc.deck_id = p.deck_id and dc.zone = 'principal') x;
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, x.card_id, 'deck_runes', row_number() over (order by gen_random_uuid())
        from (select dc.card_id from public.deck_cards dc, generate_series(1, dc.quantity)
               where dc.deck_id = p.deck_id and dc.zone = 'runes') x;
    -- Champ de bataille : 1 tiré au sort parmi les 3, les 2 autres hors jeu
    select dc.card_id into bf from public.deck_cards dc
     where dc.deck_id = p.deck_id and dc.zone = 'champs_de_bataille' order by gen_random_uuid() limit 1;
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, dc.card_id, case when dc.card_id = bf then 'champ_bataille' else 'hors_jeu' end, 1
        from public.deck_cards dc where dc.deck_id = p.deck_id and dc.zone = 'champs_de_bataille';
    update public.game_players gp set
        battlefield_id = bf,
        deck_count = (select count(*) from public.game_cards where game_id = p_game and owner_id = p.user_id and zone = 'deck'),
        rune_deck_count = (select count(*) from public.game_cards where game_id = p_game and owner_id = p.user_id and zone = 'deck_runes'),
        hand_count = 0, points = 0, updated_at = now()
      where gp.game_id = p_game and gp.user_id = p.user_id;
  end loop;
  update public.games set
      status = 'en_cours', started_at = now(), updated_at = now(),
      first_player = (select user_id from public.game_players where game_id = p_game order by gen_random_uuid() limit 1)
    where id = p_game;
end;
$$;

revoke execute on function public.partie_deck_incomplet(uuid), public.partie_lancer(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Fonctions appelées par le site
-- ---------------------------------------------------------------------

-- Créer une partie et inviter un joueur
create function public.partie_creer(p_adversaire uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  g uuid;
begin
  if me is null then raise exception 'Connexion requise.'; end if;
  if p_adversaire is null or p_adversaire = me or not exists (select 1 from public.profiles where id = p_adversaire) then
    raise exception 'Adversaire invalide.';
  end if;
  if exists (select 1 from public.games ga
               join public.game_players a on a.game_id = ga.id and a.user_id = me
               join public.game_players b on b.game_id = ga.id and b.user_id = p_adversaire
              where ga.status in ('invitation', 'preparation', 'en_cours')) then
    raise exception 'Une partie est déjà ouverte avec ce joueur.';
  end if;
  insert into public.games (created_by) values (me) returning id into g;
  insert into public.game_players (game_id, user_id, seat, accepted) values (g, me, 1, true), (g, p_adversaire, 2, false);
  return g;
end;
$$;

-- Accepter ou refuser une invitation
create function public.partie_repondre(p_game uuid, p_accepte boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if not exists (select 1 from public.games ga join public.game_players gp on gp.game_id = ga.id
                  where ga.id = p_game and ga.status = 'invitation' and gp.user_id = me and gp.seat = 2) then
    raise exception 'Invitation introuvable ou déjà traitée.';
  end if;
  if p_accepte then
    update public.game_players set accepted = true, updated_at = now() where game_id = p_game and user_id = me;
    update public.games set status = 'preparation', updated_at = now() where id = p_game;
  else
    update public.games set status = 'annulee', end_reason = 'refus', ended_at = now(), updated_at = now() where id = p_game;
  end if;
end;
$$;

-- Choisir son deck (modifiable tant que l'adversaire n'a pas choisi le sien) ;
-- la partie se lance dès que les deux decks sont choisis.
create function public.partie_choisir_deck(p_game uuid, p_deck uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  err text;
  st text;
begin
  select ga.status into st from public.games ga join public.game_players gp on gp.game_id = ga.id
   where ga.id = p_game and gp.user_id = me
   for update of ga;
  if st is null then raise exception 'Partie introuvable.'; end if;
  if st = 'invitation' then raise exception 'L''invitation n''a pas encore été acceptée.'; end if;
  if st <> 'preparation' then raise exception 'Le choix des decks est terminé pour cette partie.'; end if;
  if not exists (select 1 from public.decks where id = p_deck and author_id = me) then
    raise exception 'Choisis un de tes decks.';
  end if;
  err := public.partie_deck_incomplet(p_deck);
  if err is not null then raise exception 'Deck incomplet : %', err; end if;
  update public.game_players gp set deck_id = p_deck, updated_at = now(),
      deck_name = (select name from public.decks where id = p_deck),
      legend_id = (select legend_id from public.decks where id = p_deck)
    where gp.game_id = p_game and gp.user_id = me;
  if (select count(*) from public.game_players where game_id = p_game and deck_id is not null) = 2 then
    perform public.partie_lancer(p_game);
    return 'en_cours';
  end if;
  return 'preparation';
end;
$$;

-- Quitter : annule une invitation ou une préparation ; abandonne une partie en cours
create function public.partie_quitter(p_game uuid)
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
  else
    raise exception 'Cette partie est déjà terminée.';
  end if;
end;
$$;

revoke execute on function public.partie_creer(uuid), public.partie_repondre(uuid, boolean),
  public.partie_choisir_deck(uuid, uuid), public.partie_quitter(uuid) from public, anon;
grant execute on function public.partie_creer(uuid), public.partie_repondre(uuid, boolean),
  public.partie_choisir_deck(uuid, uuid), public.partie_quitter(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Temps réel (Supabase Realtime) : changements envoyés aux pages ouvertes,
--    filtrés par les règles de lecture ci-dessus
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table public.games, public.game_players, public.game_cards;

commit;
