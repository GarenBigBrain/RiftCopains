"""Rift+ — phase 8 : import des tournois Riftbound de TopDeck.gg dans Supabase.

Choix de Bastien (2026-12-06) : 90 jours glissants, tournois de 8 joueurs et plus,
région déduite du pays quand TopDeck.gg le donne. Forme des données :
rapports/reconnaissance-meta.md. Crédit TopDeck.gg affiché dans la page Meta.

Modes :
  python scripts/import_meta.py --essai   aucune écriture ; rapport rapports/essai-meta.md
  python scripts/import_meta.py           import (TOPDECK_API_KEY, SUPABASE_URL,
                                          SUPABASE_SECRET_KEY requises)
Les tournois sortis de la fenêtre de 90 jours sont supprimés (leurs classements aussi).
"""
import collections, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import date, datetime, timedelta, timezone

API = "https://topdeck.gg/api"
UA = "RiftPlus/0.1 (outil prive, github.com/GarenBigBrain/RiftCopains)"
JOURS, MIN_JOUEURS = 90, 8
FORMATS = ["Constructed", "2v2", "Free-for-All"]
SECTIONS = {"Legend": None, "Champion": "champion", "Runes": "runes", "Battlefields": "champs_de_bataille",
            "Mainboard": "principal", "Sideboard": "reserve"}

EUROPE = set("""Albania Andorra Austria Belarus Belgium Bosnia and Herzegovina Bulgaria Croatia Cyprus Czechia
Czech Republic Denmark Estonia Finland France Germany Greece Hungary Iceland Ireland Italy Kosovo Latvia
Liechtenstein Lithuania Luxembourg Malta Moldova Monaco Montenegro Netherlands North Macedonia Norway Poland
Portugal Romania Russia San Marino Serbia Slovakia Slovenia Spain Sweden Switzerland Ukraine United Kingdom""".replace("\n", " ").split(" "))
# Pays en plusieurs mots : reconstitués ci-dessous
EUROPE_NOMS = {"Bosnia and Herzegovina", "Czech Republic", "North Macedonia", "San Marino", "United Kingdom"}
AMERIQUE = {"United States", "Canada", "Mexico", "Brazil", "Argentina", "Chile", "Colombia", "Peru", "Uruguay",
            "Venezuela", "Ecuador", "Bolivia", "Paraguay", "Costa Rica", "Panama", "Guatemala", "Puerto Rico",
            "Dominican Republic", "Cuba", "Honduras", "El Salvador", "Nicaragua", "Jamaica"}
ASIE_OCEANIE = {"China", "Japan", "South Korea", "Korea", "Taiwan", "Hong Kong", "Singapore", "Malaysia", "Thailand",
                "Vietnam", "Philippines", "Indonesia", "India", "Australia", "New Zealand", "Israel", "Turkey",
                "United Arab Emirates", "Saudi Arabia", "Qatar", "Kazakhstan"}
AFRIQUE = {"South Africa", "Morocco", "Egypt", "Tunisia", "Algeria", "Nigeria", "Kenya"}

journal = []
def log(*a):
    s = " ".join(str(x) for x in a)
    print(s)
    journal.append(s)


def region(pays):
    if not pays:
        return "inconnue"
    if pays in EUROPE_NOMS or pays in EUROPE:
        return "europe"
    for nom, ens in (("amerique", AMERIQUE), ("asie_oceanie", ASIE_OCEANIE), ("afrique", AFRIQUE)):
        if pays in ens:
            return nom
    log(f"  pays sans région connue : {pays}")
    return "inconnue"


# ---------------------------------------------------------------- TopDeck.gg
dernier_post = [0.0]
def topdeck(chemin, corps):
    attente = 13 - (time.time() - dernier_post[0])     # 5 recherches par minute au plus
    if attente > 0:
        time.sleep(attente)
    dernier_post[0] = time.time()
    req = urllib.request.Request(API + chemin, data=json.dumps(corps).encode(), method="POST",
                                 headers={"Authorization": os.environ["TOPDECK_API_KEY"].strip(), "User-Agent": UA,
                                          "Content-Type": "application/json", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.loads(r.read())


# ---------------------------------------------------------------- Supabase
def sb(methode, table, requete="", corps=None, entetes=None):
    base = os.environ["SUPABASE_URL"].rstrip("/")
    cle = os.environ["SUPABASE_SECRET_KEY"]
    h = {"apikey": cle, "Content-Type": "application/json"}
    h.update(entetes or {})
    req = urllib.request.Request(f"{base}/rest/v1/{table}?{requete}", method=methode, headers=h,
                                 data=json.dumps(corps, ensure_ascii=False).encode() if corps is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            b = r.read()
            return json.loads(b) if b else None
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Supabase a refusé {methode} {table} ({e.code}) : {e.read().decode()[:500]}")

def lire(table, requete, paquet=1000):
    out, debut = [], 0
    while True:
        lot = sb("GET", table, requete, entetes={"Range-Unit": "items", "Range": f"{debut}-{debut + paquet - 1}"})
        out += lot
        if len(lot) < paquet:
            return out
        debut += paquet

def envoyer(table, lignes, conflit, paquet=200):
    for i in range(0, len(lignes), paquet):
        sb("POST", table, f"on_conflict={conflit}", lignes[i:i + paquet],
           {"Prefer": "resolution=merge-duplicates,return=minimal"})
    log(f"{table} : {len(lignes)} lignes envoyées")


# ---------------------------------------------------------------- rapprochement des cartes
class Cartes:
    """Code TopDeck « UNL-183 » -> carte Rift+ (version normale de la galerie Riot en priorité)."""
    def __init__(self, cartes):
        self.par_code, self.par_nom = {}, {}
        rang = lambda c: (c["origine"] != "riot", c["variant"] != "normale", c["id"])
        for c in sorted(cartes, key=rang):
            code = (c.get("public_code") or "").split("/")[0].upper()
            if code:
                self.par_code.setdefault(code, c["id"])
                m = re.fullmatch(r"([A-Z]+)-0*(\d+)", code)
                if m:
                    self.par_code.setdefault(f"{m.group(1)}-{int(m.group(2))}", c["id"])
            nom = c["name_en"].strip().lower()
            if c.get("subtitle") and "," not in nom:
                nom = f"{nom}, {c['subtitle'].strip().lower()}"
            self.par_nom.setdefault(nom, c["id"])

    def trouver(self, code, nom):
        code = (code or "").upper()
        m = re.fullmatch(r"([A-Z]+)-0*(\d+)([A-Z]?)", code)
        cles = [code] + ([f"{m.group(1)}-{int(m.group(2))}{m.group(3)}", f"{m.group(1)}-{int(m.group(2))}"] if m else [])
        for k in cles:
            if k in self.par_code:
                return self.par_code[k]
        return self.par_nom.get((nom or "").strip().lower())


def liste_deck(obj, cartes):
    """deckObj TopDeck -> (id de la Légende, [{id, zone, n}], cartes non reconnues)."""
    legende, out, manquees = None, collections.Counter(), 0
    for section, contenu in (obj or {}).items():
        if section not in SECTIONS or not isinstance(contenu, dict):
            continue
        for nom, v in contenu.items():
            cid = cartes.trouver((v or {}).get("id"), nom)
            n = int((v or {}).get("count") or 0)
            if not cid:
                manquees += n or 1
                continue
            if section == "Legend":
                legende = cid
            else:
                out[(cid, SECTIONS[section])] += n
    return legende, [{"id": c, "zone": z, "n": n} for (c, z), n in out.items()], manquees


# ---------------------------------------------------------------- programme
def main():
    essai = "--essai" in sys.argv
    log(f"# {'Essai d’import meta (aucune écriture)' if essai else 'Import meta'} — {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC")
    cartes = Cartes(lire("cards", "select=id,public_code,name_en,subtitle,variant,origine&order=id"))

    tournois, decks, stats = [], [], collections.Counter()
    non_reconnues = collections.Counter()
    for fmt in FORMATS:
        lot = topdeck("/v2/tournaments", {"game": "Riftbound", "format": fmt, "last": JOURS, "participantMin": MIN_JOUEURS,
                                          "columns": ["name", "id", "decklist", "wins", "draws", "losses", "winRate"]})
        log(f"TopDeck.gg {fmt} : {len(lot)} tournois")
        for t in lot:
            ev = t.get("eventData") or {}
            classement = [s for s in t.get("standings") or [] if isinstance(s, dict)]
            tid = t["TID"]
            publies = 0
            for i, s in enumerate(classement, 1):
                obj = s.get("deckObj") if isinstance(s.get("deckObj"), dict) else None
                legende, liste, manquees = liste_deck(obj, cartes) if obj else (None, None, 0)
                if obj:
                    publies += 1
                    stats["decklists"] += 1
                    stats["cartes_non_reconnues"] += manquees
                    if manquees:
                        for sec, cont in obj.items():
                            if sec in SECTIONS and isinstance(cont, dict):
                                for nom, v in cont.items():
                                    if not cartes.trouver((v or {}).get("id"), nom):
                                        non_reconnues[f"{nom} ({(v or {}).get('id')})"] += 1
                decks.append({"tournament_id": tid, "standing": i, "player": s.get("name"), "player_id": s.get("id"),
                              "wins": s.get("wins"), "draws": s.get("draws"), "losses": s.get("losses"),
                              "win_rate": s.get("winRate"), "legend_name": s.get("leader"), "legend_id": legende,
                              # decklist brute non gardée : la liste rapprochée (cards) suffit et allège la base
                              "cards": liste, "unmatched": manquees})
            debut = datetime.fromtimestamp(t["startDate"], timezone.utc).date().isoformat() if t.get("startDate") else None
            tournois.append({"id": tid, "name": t.get("tournamentName") or tid, "format": t.get("format") or fmt,
                             "start_date": debut, "players": len(classement), "url": f"https://topdeck.gg/event/{tid}",
                             "swiss_rounds": t.get("swissNum"), "top_cut": t.get("topCut"),
                             "city": ev.get("city"), "country": ev.get("country"), "region": region(ev.get("country")),
                             "decklists": publies, "updated_at": datetime.now(timezone.utc).isoformat(),
                             "source": {k: v for k, v in t.items() if k != "standings"}})

    log(f"Tournois : {len(tournois)} ; classements : {len(decks)} ; decklists : {stats['decklists']} ; "
        f"exemplaires non reconnus : {stats['cartes_non_reconnues']}")
    log(f"Régions : {dict(collections.Counter(t['region'] for t in tournois))}")
    if non_reconnues:
        log("Cartes non reconnues (les plus fréquentes) : " + ", ".join(f"{k} ×{v}" for k, v in non_reconnues.most_common(15)))
    if len(tournois) < 20:
        raise SystemExit(f"Réponse TopDeck.gg anormale ({len(tournois)} tournois) : import annulé, la base garde ses données.")

    if essai:
        os.makedirs("rapports", exist_ok=True)
        with open("rapports/essai-meta.md", "w", encoding="utf-8") as fh:
            fh.write("\n".join(journal) + "\n\n## Exemples\n")
            for d in [d for d in decks if d["cards"]][:2]:
                fh.write("```json\n" + json.dumps({k: v for k, v in d.items() if k != "decklist"}, ensure_ascii=False)[:1500] + "\n```\n")
        return

    envoyer("meta_tournaments", tournois, "id")
    # Classements : remplacés tournoi par tournoi (l'ordre d'un classement peut changer)
    for t in tournois:
        sb("DELETE", "meta_decks", "tournament_id=eq." + urllib.parse.quote(t["id"], safe=""))
    envoyer("meta_decks", decks, "tournament_id,standing")
    limite = (date.today() - timedelta(days=JOURS)).isoformat()
    sb("DELETE", "meta_tournaments", f"start_date=lt.{limite}")
    log(f"Tournois antérieurs au {limite} supprimés")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as fh:
            fh.write("\n".join(journal) + "\n")


if __name__ == "__main__":
    main()
