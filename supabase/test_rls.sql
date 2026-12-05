-- =====================================================================
-- Rift+ — test des règles d'accès (phase 3)
-- À exécuter dans Supabase > SQL Editor, après la création des deux
-- comptes de test. Le script crée une carte de test, fait les essais,
-- puis efface tout ce qu'il a créé (les deux comptes restent).
-- =====================================================================

-- Comptes de test (changer les adresses ici si besoin)
select set_config('t.a', (select id::text from auth.users where email = 'test-a@riftplus.test'), false),
       set_config('t.b', (select id::text from auth.users where email = 'test-b@riftplus.test'), false);

-- Données de test (écrites en administrateur, comme le futur script quotidien)
insert into public.sets (code, name_fr) values ('ZZT', 'Set de test');
insert into public.cards (id, set_code, name_en) values ('zzt-1', 'ZZT', 'Carte de test');

set role authenticated;

-- ----- Compte A -----
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.a'), 'role', 'authenticated')::text, false);
select set_config('t.r1', (select count(*) from public.cards where id = 'zzt-1')::text, false);
do $$ begin
  insert into public.collection (card_id, quantity) values ('zzt-1', 2);
  perform set_config('t.r2', 'accepté', false);
exception when others then perform set_config('t.r2', 'refusé', false); end $$;

-- ----- Compte B -----
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.b'), 'role', 'authenticated')::text, false);
select set_config('t.r3', (select count(*) from public.collection where user_id = current_setting('t.a')::uuid)::text, false);
update public.collection set quantity = 99 where user_id = current_setting('t.a')::uuid;
delete from public.collection where user_id = current_setting('t.a')::uuid;
do $$ begin
  insert into public.collection (user_id, card_id, finish, quantity) values (current_setting('t.a')::uuid, 'zzt-1', 'foil', 5);
  perform set_config('t.r4', 'accepté', false);
exception when others then perform set_config('t.r4', 'refusé', false); end $$;
do $$ begin
  insert into public.cards (id, set_code, name_en) values ('zzt-2', 'ZZT', 'Intrus');
  perform set_config('t.r5', 'accepté', false);
exception when others then perform set_config('t.r5', 'refusé', false); end $$;

-- ----- Visiteur non connecté -----
set role anon;
select set_config('request.jwt.claims', '', false);
do $$ begin
  perform count(*) from public.cards;
  perform set_config('t.r6', 'accepté', false);
exception when others then perform set_config('t.r6', 'refusé', false); end $$;

reset role;

-- État final de la collection de A, puis nettoyage
select set_config('t.r7', coalesce((select string_agg(finish || ' x' || quantity, ', ') from public.collection where user_id = current_setting('t.a')::uuid), 'vide'), false);
delete from public.collection where card_id like 'zzt-%';
delete from public.cards where id like 'zzt-%';
delete from public.sets where code = 'ZZT';

select * from (values
  ('0. Comptes de test trouvés',               'oui',        case when current_setting('t.a', true) <> '' and current_setting('t.b', true) <> '' then 'oui' else 'non' end),
  ('1. A lit la carte de test',                '1',          current_setting('t.r1')),
  ('2. A ajoute la carte à sa collection',     'accepté',    current_setting('t.r2')),
  ('3. B voit la collection de A',             '1',          current_setting('t.r3')),
  ('4. B ajoute dans la collection de A',      'refusé',     current_setting('t.r4')),
  ('5. B crée une carte',                      'refusé',     current_setting('t.r5')),
  ('6. Visiteur non connecté lit les cartes',  'refusé',     current_setting('t.r6')),
  ('7. Collection de A après les essais de B', 'normale x2', current_setting('t.r7'))
) as r (essai, attendu, obtenu);
