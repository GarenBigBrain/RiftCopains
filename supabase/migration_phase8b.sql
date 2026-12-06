-- =====================================================================
-- Rift+ (dépôt RiftCopains) — phase 8, seconde migration : finitions réelles
-- À exécuter une seule fois dans Supabase > SQL Editor > New query.
--
-- Constat du 2026-12-06 (rapports/diagnostic-phase8.md) : Rares et Épiques n'existent
-- qu'en foil, certaines cartes qu'en normale. La colonne `finishes` liste les finitions
-- qui existent pour chaque carte ; elle est remplie par le script d'import à partir de
-- RiftHunt (valeur par défaut : les deux, tant que l'import n'est pas passé).
-- Aucune donnée existante n'est supprimée par cette migration.
-- =====================================================================

begin;

alter table public.cards
  add column finishes text[] not null default '{normale,foil}'
    check (finishes <@ array['normale', 'foil']::text[] and cardinality(finishes) between 1 and 2);

commit;
