"""Rift+ — phase 8, étape 1 : reconnaissance de l'API TopDeck.gg (lecture seule).

But : connaître la forme exacte des données Riftbound avant d'écrire l'import
(noms des formats, lieu des tournois, champ `leader`, decklists texte et `deckObj`).
Aucune écriture en base. Rapport : rapports/reconnaissance-meta.md
Clé lue dans la variable TOPDECK_API_KEY (secret du dépôt), jamais écrite dans le rapport.
Limite TopDeck : 5 recherches POST par minute -> pause de 13 s entre deux recherches.
"""
import collections, json, os, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timezone

API = "https://topdeck.gg/api"
CLE = os.environ.get("TOPDECK_API_KEY", "").strip()
UA = "RiftPlus/0.1 (outil prive, github.com/GarenBigBrain/RiftCopains)"
L = [f"# Reconnaissance TopDeck.gg — phase 8", "",
     f"Exécuté le {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC par GitHub Actions. Lecture seule.", ""]
dernier_post = [0.0]


def appel(chemin, corps=None, params=None):
    url = API + chemin + ("?" + urllib.parse.urlencode(params) if params else "")
    data = None
    if corps is not None:
        attente = 13 - (time.time() - dernier_post[0])
        if attente > 0:
            time.sleep(attente)
        dernier_post[0] = time.time()
        data = json.dumps(corps).encode()
    req = urllib.request.Request(url, data=data, method="POST" if data else "GET",
                                 headers={"Authorization": CLE, "Content-Type": "application/json",
                                          "Accept": "application/json", "User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"null")
        except Exception:
            return e.code, None


def apercu(o, n=700):
    return json.dumps(o, ensure_ascii=False)[:n]


def cles(objs):
    c = collections.Counter()
    for o in objs:
        if isinstance(o, dict):
            c.update(o.keys())
    return ", ".join(f"{k} {v}" for k, v in c.most_common())


def main():
    global L
    if not CLE:
        L.append("**Secret TOPDECK_API_KEY absent : rien n'a été interrogé.**")
        return

    # 1. Tournois à venir : révèle les libellés exacts de jeu et de formats
    L += ["## 1. Tournois à venir (GET /v2/tournaments?game=Riftbound)", ""]
    st, d = appel("/v2/tournaments", params={"game": "Riftbound", "perPage": 50})
    L.append(f"- statut HTTP : {st}")
    a_venir = (d or {}).get("tournaments", []) if isinstance(d, dict) else []
    if isinstance(d, dict):
        L.append(f"- found : {d.get('found')} ; reçus : {len(a_venir)}")
    else:
        L.append(f"- réponse : {apercu(d)}")
    L.append(f"- clés : {cles(a_venir)}")
    L.append(f"- formats : {dict(collections.Counter(t.get('format') for t in a_venir))}")
    L.append(f"- online : {dict(collections.Counter(str(t.get('online')) for t in a_venir))}")
    for t in a_venir[:3]:
        L.append(f"- exemple : `{apercu(t, 900)}`")
    L.append("")

    # 2. Tournois terminés, 90 jours, 8 joueurs et plus, par format candidat
    formats = ["Constructed", "2v2", "Free-for-All", "Free for All", "FFA", "Multiplayer"]
    formats += [f for f in collections.Counter(t.get("format") for t in a_venir) if f and f not in formats]
    tous = {}
    L += ["## 2. Tournois terminés (POST /v2/tournaments, last = 90, participantMin = 8)", "",
          "| Format demandé | HTTP | Tournois | Remarque |", "|---|---|---|---|"]
    for f in formats:
        st, d = appel("/v2/tournaments", corps={"game": "Riftbound", "format": f, "last": 90, "participantMin": 8,
                                                "columns": ["name", "id", "decklist", "wins", "draws", "losses", "winRate"]})
        liste = d if isinstance(d, list) else (d or {}).get("data") if isinstance(d, dict) else None
        if isinstance(liste, list):
            for t in liste:
                tous[(f, t.get("TID") or t.get("tid"))] = t
            L.append(f"| {f} | {st} | {len(liste)} | |")
        else:
            L.append(f"| {f} | {st} | — | `{apercu(d, 200)}` |")
    L.append("")
    if not tous:
        return

    ts = list(tous.values())
    L += ["## 3. Forme d'un tournoi terminé", "",
          f"- tournois distincts : {len({k[1] for k in tous})}",
          f"- clés : {cles(ts)}"]
    for k in ("eventData", "location"):
        sous = [t.get(k) for t in ts if isinstance(t.get(k), dict)]
        if sous:
            L.append(f"- clés de `{k}` : {cles(sous)}")
            L.append(f"- exemples `{k}` : " + " ; ".join(f"`{apercu(x, 250)}`" for x in sous[:5]))
    L.append(f"- participants (min / max) : {min((t.get('participants') or 0) for t in ts)} / {max((t.get('participants') or 0) for t in ts)}")
    ex = dict(ts[0]); ex["standings"] = f"[{len(ts[0].get('standings') or [])} lignes]"
    L.append(f"- exemple (classement abrégé) : `{apercu(ex, 1200)}`")
    L.append("")

    lignes = [s for t in ts for s in (t.get("standings") or []) if isinstance(s, dict)]
    avec_liste = [s for s in lignes if s.get("decklist")]
    avec_obj = [s for s in lignes if s.get("deckObj")]
    L += ["## 4. Classements et decklists", "",
          f"- lignes de classement : {len(lignes)} ; clés : {cles(lignes)}",
          f"- avec `decklist` : {len(avec_liste)} ; avec `deckObj` : {len(avec_obj)}",
          f"- tournois avec au moins une decklist : {sum(1 for t in ts if any(s.get('decklist') for s in t.get('standings') or []))} / {len(ts)}",
          f"- forme de `decklist` : {dict(collections.Counter('url' if str(s['decklist']).startswith('http') else 'texte' for s in avec_liste))}"]
    leaders = collections.Counter(json.dumps(s.get("leader"), ensure_ascii=False) for s in lignes if s.get("leader"))
    L.append(f"- `leader` renseigné : {sum(leaders.values())} ; valeurs les plus fréquentes : {leaders.most_common(12)}")
    for s in avec_liste[:2]:
        L.append("- exemple de `decklist` :\n```\n" + str(s["decklist"])[:1500] + "\n```")
    for s in avec_obj[:2]:
        L.append(f"- exemple de `deckObj` : `{apercu(s['deckObj'], 1500)}`")
    sections = collections.Counter()
    for s in avec_obj:
        if isinstance(s["deckObj"], dict):
            sections.update(s["deckObj"].keys())
    L.append(f"- sections de `deckObj` : {dict(sections)}")
    L.append("")

    # 5. Détail d'un tournoi (GET), pour comparer avec la recherche
    tid = next((k[1] for k, t in tous.items() if any(s.get("decklist") for s in t.get("standings") or [])), next(iter(tous))[1])
    st, d = appel(f"/v2/tournaments/{tid}/info")
    L += ["## 5. Détail d'un tournoi", "", f"- GET /v2/tournaments/{tid}/info : HTTP {st} : `{apercu(d, 1200)}`"]


if __name__ == "__main__":
    try:
        main()
    finally:
        os.makedirs("rapports", exist_ok=True)
        with open("rapports/reconnaissance-meta.md", "w", encoding="utf-8") as fh:
            fh.write("\n".join(L) + "\n")
        print("\n".join(L))
