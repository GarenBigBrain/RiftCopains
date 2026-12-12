# Banc d'essai du plateau en ligne (hors ligne, non publié par Pages)

Sert aux sessions de Claude ; rien ici n'est utilisé par le site.

1. Postgres 16 local (initdb refuse root) :
   `su postgres -c "initdb -D /tmp/pgdata -A trust && pg_ctl -D /tmp/pgdata -o '-p 5433 -k /tmp/pg' -l /tmp/pg/log start"`
2. Base `rift` : `auth.sql` (schéma auth simulé, rôles, publication), puis `supabase/schema.sql` et les migrations dans l'ordre :
   phase4, phase8, phase8b, accueil, plateau, plateau_choix, plateau_jeu, plateau_moteur.
3. `pip install psycopg2-binary` puis `python3 test_moteur.py` : contrôles SQL du moteur (étape B).
4. `npm i pg` puis `python3 prep.py > game.txt` et `node server.js` (port 8090) : site réel avec un faux client Supabase
   (`?as=<uid>` choisit le compte, `?online=<uid>,<uid>` simule la présence, temps réel par sondage, images SVG d'essai).
5. `python3 pw_moteur.py` : essai à deux navigateurs et un spectateur (Playwright, `/usr/bin/google-chrome`).

Les chemins `/home/claude/banc` et `/home/claude/riftcopains` des scripts sont ceux de la session ; à adapter.
