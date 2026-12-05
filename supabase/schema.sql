-- =====================================================================
-- Rift+ (dépôt RiftCopains) — schéma de la base Supabase, phase 3
-- Projet Supabase : rukdergjehjezwlvlals
-- À exécuter une seule fois dans Supabase > SQL Editor > New query.
--
-- Principes :
--  * Données de référence (sets, cartes, prix, meta, historique de valeur) :
--    lisibles par les comptes connectés, écrites seulement par le script
--    quotidien (clé secrète / service_role, qui ignore les règles RLS).
--  * Données personnelles (profil, collection, decks) : lisibles par les
--    4 comptes, modifiables uniquement par leur propriétaire.
--  * Visiteur non connecté (rôle anon) : aucun accès.
--  * Depuis le 2026-05-30, les nouvelles tables ne sont plus exposées
--    d'office à l'API : les droits sont donnés explicitement en fin de script.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Données de référence
-- ---------------------------------------------------------------------

create table public.sets (
  code          text primary key,              -- id Riot, ex. 'UNL'
  name_fr       text not null,                 -- ex. 'Déchaînement'
  release_date  date
);

create table public.cards (
  id                text primary key,          -- id Riot, ex. 'unl-131-219'
  set_code          text not null references public.sets (code),
  collector_number  integer,                   -- ex. 131
  public_code       text,                      -- ex. 'UNL-131/219'
  name_en           text not null,             -- nom officiel (anglais)
  name_fr           text,                      -- vide tant qu'aucune source FR n'existe
  card_types        text[] not null default '{}',  -- ids Riot : 'unit', 'spell'…
  domains           text[] not null default '{}',  -- ids Riot : 'chaos', 'fury'…
  energy            integer,                   -- coût en énergie
  power             integer,                   -- coût en puissance (runes)
  might             integer,                   -- puissance de combat des unités
  rarity            text,                      -- id Riot : 'common', 'uncommon'…
  text_en           text,                      -- texte de la carte (HTML d'origine)
  image_url         text,                      -- lien vers le CDN de Riot
  variant           text not null default 'normale',  -- normale, alt_art, overnumbered, signee (valeurs fixées en phase 4)
  cardmarket_id     bigint,                    -- produit Cardmarket (via RiftHunt)
  source            jsonb,                     -- entrée brute du flux Riot, gardée pour l'import
  updated_at        timestamptz not null default now()
);

create index cards_set_code_idx on public.cards (set_code);

create table public.prices (
  card_id         text not null references public.cards (id) on delete cascade,
  finish          text not null check (finish in ('normale', 'foil')),
  price_date      date not null,
  trend_eur       numeric(10, 2),              -- prix tendance Cardmarket
  cardmarket_url  text,
  tcg_usd         numeric(10, 2),              -- secours TCGplayer
  primary key (card_id, finish, price_date)
);

create table public.meta_tournaments (
  id          text primary key,                -- id TopDeck.gg
  name        text not null,
  format      text not null,                   -- format TopDeck.gg (Constructed, 2v2…)
  start_date  date,
  players     integer,
  url         text,
  source      jsonb
);

create table public.meta_decks (
  id             bigint generated always as identity primary key,
  tournament_id  text not null references public.meta_tournaments (id) on delete cascade,
  player         text,
  standing       integer,
  legend_id      text references public.cards (id),
  decklist       jsonb                          -- liste publiée par l'organisateur, si elle existe
);

create index meta_decks_tournament_idx on public.meta_decks (tournament_id);

-- ---------------------------------------------------------------------
-- 2. Données personnelles
-- ---------------------------------------------------------------------

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  pseudo      text not null check (char_length(pseudo) between 1 and 32),
  devise      text not null default 'EUR' check (devise in ('EUR', 'USD')),
  theme       text not null default 'sombre' check (theme in ('sombre', 'clair')),
  couleur     text not null default '#8A8F98' check (couleur ~ '^#[0-9A-Fa-f]{6}$'),  -- anneau de l'icône profil
  created_at  timestamptz not null default now()
);

create table public.collection (
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  card_id     text not null references public.cards (id),
  finish      text not null default 'normale' check (finish in ('normale', 'foil')),
  quantity    integer not null check (quantity > 0),
  updated_at  timestamptz not null default now(),
  primary key (user_id, card_id, finish)
);

create index collection_card_idx on public.collection (card_id);

-- Valeur de chaque collection, relevée chaque jour par le script (à partir de la mise en ligne)
create table public.collection_value_history (
  user_id        uuid not null references public.profiles (id) on delete cascade,
  snapshot_date  date not null,
  value_eur      numeric(12, 2) not null,
  primary key (user_id, snapshot_date)
);

create table public.decks (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  format      text not null check (format in ('construit', '2v2', 'multijoueur')),
  legend_id   text references public.cards (id),
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index decks_author_idx on public.decks (author_id);

create table public.deck_cards (
  deck_id   uuid not null references public.decks (id) on delete cascade,
  card_id   text not null references public.cards (id),
  zone      text not null check (zone in ('principal', 'champion', 'runes', 'champs_de_bataille', 'reserve')),
  quantity  integer not null check (quantity > 0),
  primary key (deck_id, card_id, zone)
);

create index deck_cards_card_idx on public.deck_cards (card_id);

-- ---------------------------------------------------------------------
-- 3. Profil créé automatiquement à la création d'un compte
-- ---------------------------------------------------------------------

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, pseudo)
  values (new.id, split_part(new.email, '@', 1));
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- 4. Sécurité au niveau des lignes (RLS)
-- ---------------------------------------------------------------------

alter table public.sets                     enable row level security;
alter table public.cards                    enable row level security;
alter table public.prices                   enable row level security;
alter table public.meta_tournaments         enable row level security;
alter table public.meta_decks               enable row level security;
alter table public.profiles                 enable row level security;
alter table public.collection               enable row level security;
alter table public.collection_value_history enable row level security;
alter table public.decks                    enable row level security;
alter table public.deck_cards               enable row level security;

-- Lecture par tout compte connecté (aucune politique d'écriture : seul le script écrit)
create policy "lecture comptes connectés" on public.sets                     for select to authenticated using (true);
create policy "lecture comptes connectés" on public.cards                    for select to authenticated using (true);
create policy "lecture comptes connectés" on public.prices                   for select to authenticated using (true);
create policy "lecture comptes connectés" on public.meta_tournaments         for select to authenticated using (true);
create policy "lecture comptes connectés" on public.meta_decks               for select to authenticated using (true);
create policy "lecture comptes connectés" on public.collection_value_history for select to authenticated using (true);
create policy "lecture comptes connectés" on public.profiles                 for select to authenticated using (true);
create policy "lecture comptes connectés" on public.collection               for select to authenticated using (true);
create policy "lecture comptes connectés" on public.decks                    for select to authenticated using (true);
create policy "lecture comptes connectés" on public.deck_cards               for select to authenticated using (true);

-- Profil : chacun modifie le sien (création par le déclencheur ci-dessus)
create policy "modif de son profil" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Collection : chacun gère la sienne
create policy "ajout dans sa collection" on public.collection
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "modif de sa collection" on public.collection
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "retrait de sa collection" on public.collection
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Decks : chacun gère les siens
create policy "création de ses decks" on public.decks
  for insert to authenticated
  with check ((select auth.uid()) = author_id);
create policy "modif de ses decks" on public.decks
  for update to authenticated
  using ((select auth.uid()) = author_id)
  with check ((select auth.uid()) = author_id);
create policy "suppression de ses decks" on public.decks
  for delete to authenticated
  using ((select auth.uid()) = author_id);

-- Cartes d'un deck : seulement l'auteur du deck
create policy "ajout dans ses decks" on public.deck_cards
  for insert to authenticated
  with check (exists (select 1 from public.decks d where d.id = deck_id and d.author_id = (select auth.uid())));
create policy "modif dans ses decks" on public.deck_cards
  for update to authenticated
  using (exists (select 1 from public.decks d where d.id = deck_id and d.author_id = (select auth.uid())))
  with check (exists (select 1 from public.decks d where d.id = deck_id and d.author_id = (select auth.uid())));
create policy "retrait dans ses decks" on public.deck_cards
  for delete to authenticated
  using (exists (select 1 from public.decks d where d.id = deck_id and d.author_id = (select auth.uid())));

-- ---------------------------------------------------------------------
-- 5. Droits d'accès à l'API (exposition explicite)
-- ---------------------------------------------------------------------

revoke all on all tables in schema public from anon;

grant select on public.sets, public.cards, public.prices,
                public.meta_tournaments, public.meta_decks,
                public.collection_value_history
  to authenticated;

grant select, update                 on public.profiles   to authenticated;
grant select, insert, update, delete on public.collection to authenticated;
grant select, insert, update, delete on public.decks      to authenticated;
grant select, insert, update, delete on public.deck_cards to authenticated;

-- Script quotidien (clé secrète)
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;

commit;
