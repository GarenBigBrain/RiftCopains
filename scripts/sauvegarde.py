"""Rift+ — phase 9 : sauvegarde des données personnelles (export JSON).

Exporte les tables remplies par les 4 joueurs, que le script d'import ne sait pas
reconstruire : profils, collections, historique de valeur, decks et leurs cartes.
Les cartes, prix et tournois ne sont pas sauvegardés : l'import nocturne les recrée.

Usage :
  python scripts/sauvegarde.py <dossier>      export dans <dossier>/*.json
  (variables SUPABASE_URL et SUPABASE_SECRET_KEY requises)

Restauration : python scripts/restaurer_sauvegarde.py <dossier> (essai par défaut).
"""
import json, os, sys, urllib.error, urllib.request
from datetime import datetime, timezone

# table -> colonnes de tri (clé primaire), dans l'ordre de restauration
TABLES = {
    "profiles": "id",
    "collection": "user_id,card_id,finish",
    "collection_value_history": "user_id,snapshot_date",
    "decks": "id",
    "deck_cards": "deck_id,card_id,zone",
}
PAQUET = 1000


def lire_table(table, tri):
    base = os.environ["SUPABASE_URL"].rstrip("/")
    cle = os.environ["SUPABASE_SECRET_KEY"]
    lignes, debut = [], 0
    while True:
        req = urllib.request.Request(
            f"{base}/rest/v1/{table}?select=*&order={tri}",
            headers={"apikey": cle, "Range-Unit": "items",
                     "Range": f"{debut}-{debut + PAQUET - 1}"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                lot = json.load(r)
        except urllib.error.HTTPError as e:
            sys.exit(f"Erreur {e.code} sur {table} : {e.read().decode()[:300]}")
        lignes += lot
        if len(lot) < PAQUET:
            return lignes
        debut += PAQUET


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    dossier = sys.argv[1]
    os.makedirs(dossier, exist_ok=True)
    resume = {}
    for table, tri in TABLES.items():
        lignes = lire_table(table, tri)
        with open(os.path.join(dossier, f"{table}.json"), "w", encoding="utf-8") as f:
            json.dump(lignes, f, ensure_ascii=False, indent=1, sort_keys=True)
        resume[table] = len(lignes)
        print(f"{table} : {len(lignes)} lignes")
    if resume["profiles"] == 0:
        sys.exit("Aucun profil lu : sauvegarde refusée (clé ou base en défaut ?)")
    with open(os.path.join(dossier, "resume.json"), "w", encoding="utf-8") as f:
        json.dump({"date_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                   "lignes": resume}, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
