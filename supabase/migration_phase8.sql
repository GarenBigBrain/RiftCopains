-- =====================================================================
-- Rift+ (dépôt RiftCopains) — phase 8 : meta et tournois (TopDeck.gg)
-- À exécuter une seule fois dans Supabase > SQL Editor > New query.
-- Les tables meta_* sont encore vides : rien n'est perdu.
--
-- Forme des données relevée le 2026-12-06 (rapports/reconnaissance-meta.md) :
--  * tournoi : TID, nom, date (secondes Unix), format, rondes suisses, top cut,
--    lieu (pays connu pour 49 tournois sur 181) ;
--  * classement : joueur, victoires / nuls / défaites, taux de victoire,
--    Légende et decklist (si l'organisateur les publie).
-- =====================================================================

begin;

alter table public.meta_tournaments
  add column swiss_rounds integer,
  add column top_cut      integer,
  add column city         text,
  add column country      text,
  add column region       text not null default 'inconnue'
    check (region in ('europe', 'amerique', 'asie_oceanie', 'afrique', 'inconnue')),
  add column decklists    integer not null default 0,   -- nombre de decklists publiées
  add column updated_at   timestamptz not null default now();

create index meta_tournaments_date_idx on public.meta_tournaments (start_date);

alter table public.meta_decks
  add column player_id   text,                  -- identifiant TopDeck.gg du joueur
  add column wins        integer,
  add column draws       integer,
  add column losses      integer,
  add column win_rate    numeric(5, 4),
  add column legend_name text,                  -- « Nom, Sous-titre » donné par TopDeck.gg
  add column cards       jsonb,                 -- [{ "id": id Rift+, "zone": zone Rift+, "n": quantité }]
  add column unmatched   integer not null default 0,  -- cartes de la liste non reconnues
  add constraint meta_decks_place_unique unique (tournament_id, standing);

-- Le script supprime les tournois sortis de la fenêtre de 90 jours (cascade sur meta_decks)
grant all on public.meta_tournaments, public.meta_decks to service_role;

commit;
