-- =====================================================================
-- Rift+ (dépôt RiftCopains) — page d'accueil : fil « Activité des joueurs »
-- À exécuter une seule fois dans Supabase > SQL Editor > New query.
--
-- Demande de Bastien (2026-12-07) : le fil montre
--  * les annonces du système : nouvelle extension, nouvelles cartes ajoutées
--    par l'import nocturne ;
--  * les ajouts à une collection, sans détail : « <pseudo> a ajouté N cartes
--    à sa collection ».
--
-- Le fil est rempli par la base elle-même (déclencheurs), jamais par le site :
--  * collection : seuls les ajouts faits par le joueur lui-même comptent
--    (auth.uid() = propriétaire) ; les retraits, les bascules de finition du
--    script d'import et une restauration de sauvegarde ne créent rien.
--    Les ajouts d'un même joueur à moins d'une heure d'intervalle sont
--    regroupés sur une seule ligne (N augmente, l'heure est mise à jour).
--  * extensions et cartes : une extension insérée crée une annonce ; chaque
--    carte réellement nouvelle (pas les mises à jour) augmente le compteur de
--    l'annonce de son extension créée depuis moins de 12 h, sinon en crée une.
-- Aucune donnée existante n'est modifiée. Le fil est vide au départ.
-- =====================================================================

begin;

create table public.activity (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('collection', 'extension', 'cartes')),
  user_id     uuid references public.profiles (id) on delete cascade,  -- 'collection' seulement
  set_code    text,                                                    -- 'extension' et 'cartes'
  quantity    integer not null default 0 check (quantity >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index activity_updated_idx on public.activity (updated_at desc);

-- ---------------------------------------------------------------------
-- Ajouts à une collection
-- ---------------------------------------------------------------------
create function public.activity_collection()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  delta integer := new.quantity - case when tg_op = 'UPDATE' then old.quantity else 0 end;
  last_id bigint;
begin
  if delta <= 0 or auth.uid() is distinct from new.user_id then
    return null;
  end if;
  select id into last_id from public.activity
   where kind = 'collection' and user_id = new.user_id and updated_at > now() - interval '1 hour'
   order by updated_at desc limit 1;
  if last_id is null then
    insert into public.activity (kind, user_id, quantity) values ('collection', new.user_id, delta);
  else
    update public.activity set quantity = quantity + delta, updated_at = now() where id = last_id;
  end if;
  return null;
end;
$$;

create trigger activity_collection
  after insert or update of quantity on public.collection
  for each row execute function public.activity_collection();

-- ---------------------------------------------------------------------
-- Nouvelles extensions et nouvelles cartes (import nocturne)
-- ---------------------------------------------------------------------
create function public.activity_extension()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.activity (kind, set_code) values ('extension', new.code);
  return null;
end;
$$;

create trigger activity_extension
  after insert on public.sets
  for each row execute function public.activity_extension();

create function public.activity_cartes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  last_id bigint;
begin
  select id into last_id from public.activity
   where kind in ('extension', 'cartes') and set_code = new.set_code and created_at > now() - interval '12 hours'
   order by created_at desc limit 1;
  if last_id is null then
    insert into public.activity (kind, set_code, quantity) values ('cartes', new.set_code, 1);
  else
    update public.activity set quantity = quantity + 1, updated_at = now() where id = last_id;
  end if;
  return null;
end;
$$;

create trigger activity_cartes
  after insert on public.cards
  for each row execute function public.activity_cartes();

revoke execute on function public.activity_collection(), public.activity_extension(), public.activity_cartes()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Sécurité : lecture par les 4 comptes, écriture par les déclencheurs seuls
-- ---------------------------------------------------------------------
alter table public.activity enable row level security;
create policy "lecture comptes connectés" on public.activity for select to authenticated using (true);

grant select on public.activity to authenticated;
grant all on public.activity to service_role;

commit;
