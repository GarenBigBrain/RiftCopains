"""Rift+ — phase 9 : restauration d'une sauvegarde (voir scripts/sauvegarde.py).

Usage :
  python scripts/restaurer_sauvegarde.py <dossier>            essai : lit et contrôle, n'écrit rien
  python scripts/restaurer_sauvegarde.py <dossier> --ecrire   réécrit les lignes dans Supabase
  (variables SUPABASE_URL et SUPABASE_SECRET_KEY requises pour --ecrire)

Les lignes sont fusionnées (upsert) : rien n'est effacé dans la base.
Limite : un profil ne se restaure que si le compte (auth.users) de même identifiant
existe encore. Un compte supprimé puis recréé a un nouvel identifiant : il faut
alors remplacer l'ancien identifiant par le nouveau dans les fichiers JSON.
"""
import json, os, sys, urllib.error, urllib.request

ORDRE = [  # parents avant enfants
    ("profiles", "id"),
    ("decks", "id"),
    ("deck_cards", "deck_id,card_id,zone"),
    ("collection", "user_id,card_id,finish"),
    ("collection_value_history", "user_id,snapshot_date"),
]


def envoyer(table, conflit, lignes, paquet=200):
    base = os.environ["SUPABASE_URL"].rstrip("/")
    cle = os.environ["SUPABASE_SECRET_KEY"]
    for i in range(0, len(lignes), paquet):
        req = urllib.request.Request(
            f"{base}/rest/v1/{table}?on_conflict={conflit}", method="POST",
            data=json.dumps(lignes[i:i + paquet]).encode(),
            headers={"apikey": cle, "Content-Type": "application/json",
                     "Prefer": "resolution=merge-duplicates,return=minimal"})
        try:
            urllib.request.urlopen(req, timeout=120).read()
        except urllib.error.HTTPError as e:
            sys.exit(f"Erreur {e.code} sur {table} : {e.read().decode()[:300]}")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    ecrire = "--ecrire" in sys.argv
    if len(args) != 1:
        sys.exit(__doc__)
    dossier = args[0]
    donnees = {}
    for table, _ in ORDRE:
        with open(os.path.join(dossier, f"{table}.json"), encoding="utf-8") as f:
            donnees[table] = json.load(f)
    # Contrôles de cohérence avant toute écriture
    profils = {p["id"] for p in donnees["profiles"]}
    decks = {d["id"] for d in donnees["decks"]}
    orphelins = (sum(d["author_id"] not in profils for d in donnees["decks"])
                 + sum(c["deck_id"] not in decks for c in donnees["deck_cards"])
                 + sum(c["user_id"] not in profils for c in donnees["collection"])
                 + sum(h["user_id"] not in profils for h in donnees["collection_value_history"]))
    for table, _ in ORDRE:
        print(f"{table} : {len(donnees[table])} lignes")
    if orphelins:
        sys.exit(f"{orphelins} lignes sans parent dans la sauvegarde : restauration arrêtée")
    if not ecrire:
        print("Essai : aucune écriture (ajouter --ecrire pour restaurer)")
        return
    for table, conflit in ORDRE:
        envoyer(table, conflit, donnees[table])
        print(f"{table} : restauré")


if __name__ == "__main__":
    main()
