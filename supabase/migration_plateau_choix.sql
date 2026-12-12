-- =====================================================================
-- Rift+ (dépôt RiftCopains) — plateau en ligne : choix du champ de bataille
-- À exécuter une seule fois dans Supabase > SQL Editor > New query,
-- APRÈS supabase/migration_plateau.sql.
--
-- Demande de Bastien (2026-12-12, 17 h 56) : en début de partie, chaque
-- joueur choisit le champ de bataille qu'il joue (au lieu d'un tirage au
-- sort). Comme en Match (Bo3) dans les règles officielles : choix secret,
-- révélé aux deux joueurs en même temps, au lancement de la partie.
--
--  * Le choix est gardé dans game_choices, lisible par son seul auteur ;
--    game_players.battlefield_id n'est rempli qu'au lancement.
--  * partie_choisir_deck prend désormais le champ de bataille choisi.
--  * Les parties en cours de préparation repartent au choix des decks.
--  * Le premier joueur reste tiré au sort par la base.
-- =====================================================================

begin;

create table public.game_choices (
  game_id        uuid not null references public.games (id) on delete cascade,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  battlefield_id text not null references public.cards (id),
  primary key (game_id, user_id)
);

alter table public.game_choices enable row level security;
create policy "lecture de son choix" on public.game_choices for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.game_choices to authenticated;
grant all on public.game_choices to service_role;

-- Parties en préparation : choix des decks à refaire (il manque le champ de bataille)
update public.game_players gp set deck_id = null, deck_name = null, legend_id = null, updated_at = now()
  from public.games g where g.id = gp.game_id and g.status = 'preparation';

-- Lancement : champ de bataille choisi par chaque joueur (les 2 autres hors jeu)
create or replace function public.partie_lancer(p_game uuid)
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
    select battlefield_id into bf from public.game_choices where game_id = p_game and user_id = p.user_id;
    if bf is null then raise exception 'Champ de bataille non choisi.'; end if;
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, d.legend_id, 'legende', 1 from public.decks d where d.id = p.deck_id;
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, dc.card_id, 'champion', 1
        from public.deck_cards dc where dc.deck_id = p.deck_id and dc.zone = 'champion';
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, x.card_id, 'deck', row_number() over (order by gen_random_uuid())
        from (select dc.card_id from public.deck_cards dc, generate_series(1, dc.quantity)
               where dc.deck_id = p.deck_id and dc.zone = 'principal') x;
    insert into public.game_cards (game_id, owner_id, card_id, zone, position)
      select p_game, p.user_id, x.card_id, 'deck_runes', row_number() over (order by gen_random_uuid())
        from (select dc.card_id from public.deck_cards dc, generate_series(1, dc.quantity)
               where dc.deck_id = p.deck_id and dc.zone = 'runes') x;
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
revoke execute on function public.partie_lancer(uuid) from public, anon, authenticated;

-- Choix du deck et de son champ de bataille (modifiable tant que l'adversaire n'a pas choisi)
drop function public.partie_choisir_deck(uuid, uuid);
create function public.partie_choisir_deck(p_game uuid, p_deck uuid, p_champ text)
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
  if not exists (select 1 from public.deck_cards where deck_id = p_deck and zone = 'champs_de_bataille' and card_id = p_champ) then
    raise exception 'Choisis un des 3 champs de bataille de ton deck.';
  end if;
  insert into public.game_choices (game_id, user_id, battlefield_id) values (p_game, me, p_champ)
    on conflict (game_id, user_id) do update set battlefield_id = excluded.battlefield_id;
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
revoke execute on function public.partie_choisir_deck(uuid, uuid, text) from public, anon;
grant execute on function public.partie_choisir_deck(uuid, uuid, text) to authenticated;

commit;
