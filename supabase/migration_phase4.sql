-- =====================================================================
-- Rift+ (dépôt RiftCopains) — phase 4 : ajouts au schéma des cartes
-- À exécuter une seule fois dans Supabase > SQL Editor > New query,
-- après schema.sql. La table cards est encore vide : rien n'est perdu.
--
--  * super_types : 'champion', 'signature', 'basic', 'token' (ids Riot),
--    indispensable au deckbuilder (phase 7)
--  * subtitle    : sous-titre des champions (ex. 'Inquisitive')
--  * tags        : étiquettes (ex. 'Noxus', 'Mech')
--  * origine     : 'riot' (flux officiel) ou 'rifthunt' (promos absentes
--                  du flux officiel, données non officielles)
--  * variant     : liste fermée de valeurs, fixée d'après la reconnaissance
--                  du 2026-12-05 (rapports/reconnaissance.md)
-- =====================================================================

begin;

alter table public.cards
  add column super_types text[] not null default '{}',
  add column subtitle    text,
  add column tags        text[] not null default '{}',
  add column origine     text   not null default 'riot'
    check (origine in ('riot', 'rifthunt'));

alter table public.cards
  add constraint cards_variant_check
    check (variant in ('normale', 'alt_art', 'overnumbered', 'signee', 'speciale'));

alter table public.sets
  add column origine text not null default 'riot'
    check (origine in ('riot', 'rifthunt'));

commit;
