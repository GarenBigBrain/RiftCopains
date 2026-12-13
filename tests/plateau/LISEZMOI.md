# Banc d'essai du plateau en ligne (hors ligne, non publié par Pages)

Sert aux sessions de Claude ; rien ici n'est utilisé par le site.

1. Postgres 16 local (initdb refuse root) :
   `su postgres -c "initdb -D /tmp/pgdata -A trust && pg_ctl -D /tmp/pgdata -o '-p 5433 -k /tmp/pg' -l /tmp/pg/log start"`
2. Base `rift` : `auth.sql` (schéma auth simulé, rôles, publication), puis `supabase/schema.sql` et les migrations dans l'ordre :
   phase4, phase8, phase8b, accueil, plateau, plateau_choix, plateau_jeu, plateau_moteur, plateau_jouer, plateau_combat.
   Pour refaire la base dans le même serveur : `auth.sql` sans ses lignes `create role`.
3. `pip install psycopg2-binary` puis `python3 test_moteur.py` (étape B) et `python3 test_jouer.py` (étape C : jouer une carte,
   paiement, réserve, moments, chaîne, cibles) et `python3 test_combat.py` (étape D : déplacement standard, affrontements,
   combats, répartition des dégâts, priorité et focus, gestes Puissance / dégâts) : contrôles SQL du moteur. Depuis l'étape D,
   `test_moteur.py` et `test_jouer.py` passent la priorité comme le veulent les règles (affrontement à chaque arrivée).
4. `npm i pg` puis `python3 prep.py > game.txt` et `node server.js` (port 8090) : site réel avec un faux client Supabase
   (`?as=<uid>` choisit le compte, `?online=<uid>,<uid>` simule la présence, temps réel par sondage, images SVG d'essai).
5. `python3 pw_moteur.py` : essai à deux navigateurs et un spectateur (Playwright, `/usr/bin/google-chrome`).
   Étape C : `python3 prep_jouer.py > game.txt` (tour 1 d'Alice, runes et mains connues) puis `python3 pw_jouer.py`
   (scénario d'avant l'étape D : la réaction de Bob au tour d'Alice est désormais refusée sans priorité).
   Étape D : `python3 prep_combat.py > game.txt` puis `python3 pw_combat.py` (affrontement, chaîne, résolution, combat).

Les chemins `/home/claude/banc` et `/home/claude/riftcopains` des scripts sont ceux de la session ; à adapter.
