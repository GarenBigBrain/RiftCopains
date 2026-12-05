"""Rift+ — phase 4, étape 1 : reconnaissance des sources (lecture seule).

Télécharge le flux Riot, RiftHunt et les fichiers Cardmarket, puis écrit
un rapport de statistiques dans rapports/reconnaissance.md.
Aucune écriture en base, aucune clé, aucune donnée brute enregistrée.
Bibliothèque standard Python uniquement.
"""
import collections, gzip, json, re, sys, time, urllib.request
from datetime import datetime, timezone

UA = "RiftPlus/0.1 (outil prive, github.com/GarenBigBrain/RiftCopains)"
RIOT = ("https://content.publishing.riotgames.com/publishing-content/v2.0/public/"
        "channel/riftbound_website/list/riftbound_gallery_cards?locale=fr_FR&from={f}&limit={l}")
RH_CARDS = "https://api.rifthunt.com/bulk/cards"
RH_PRICES = "https://api.rifthunt.com/bulk/prices"
CM_PRICES = "https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_22.json"
CM_PRODUCTS = "https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_22.json"

out = []
def p(*a):
    s = " ".join(str(x) for x in a)
    print(s); out.append(s)

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
    with urllib.request.urlopen(req, timeout=120) as r:
        b = r.read()
        if r.headers.get("Content-Encoding") == "gzip":
            b = gzip.decompress(b)
    return json.loads(b)

def ex(lst, n=5):
    return ", ".join(f"`{x}`" for x in lst[:n])

def val(o, *path):
    for k in path:
        if not isinstance(o, dict):
            return None
        o = o.get(k)
    return o

# ------------------------------------------------------------------ Riot
p("# Reconnaissance des sources — phase 4")
p("")
p(f"Exécuté le {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC par GitHub Actions.")
p("")
p("## 1. Flux officiel Riot (galerie, locale fr_FR)")
riot, f, total, limit = [], 0, None, 500
try:
    while total is None or f < total:
        d = get(RIOT.format(f=f, l=limit))
        total = d["metadata"]["totalItems"]
        riot += d["data"]
        f += limit
        time.sleep(0.5)
    p(f"- totalItems annoncé : {total} ; entrées reçues : {len(riot)}")
except Exception as e:
    p(f"- ERREUR : {e!r}")

if riot:
    ids = [c["id"] for c in riot]
    dup = [k for k, v in collections.Counter(ids).items() if v > 1]
    p(f"- identifiants en double : {len(dup)} {ex(dup)}")
    keys = collections.Counter(k for c in riot for k in c)
    p("- clés présentes (nombre d'entrées) : " + ", ".join(f"{k} {v}" for k, v in keys.most_common()))
    sets = collections.Counter((val(c, "set", "value", "id"), val(c, "set", "value", "label")) for c in riot)
    p("- sets : " + ", ".join(f"{a} « {b} » {n}" for (a, b), n in sorted(sets.items(), key=lambda x: str(x[0]))))
    for name, path in [("types", ("cardType", "type")), ("super-types", ("cardType", "superType")),
                       ("domaines", ("domain", "values"))]:
        cnt = collections.Counter()
        for c in riot:
            v = val(c, *path)
            for t in (v if isinstance(v, list) else [v] if v else []):
                cnt[(t.get("id"), t.get("label"))] += 1
        p(f"- {name} : " + ", ".join(f"{a} « {b} » {n}" for (a, b), n in cnt.most_common()))
    rar = collections.Counter((val(c, "rarity", "value", "id"), val(c, "rarity", "value", "label")) for c in riot)
    p("- raretés : " + ", ".join(f"{a} « {b} » {n}" for (a, b), n in rar.most_common()))
    for k in ("energy", "might", "power"):
        vs = collections.Counter(str(val(c, k, "value", "id")) for c in riot if k in c)
        p(f"- {k} (valeurs) : " + ", ".join(f"{a}:{n}" for a, n in sorted(vs.items())))
    p(f"- exemple `power` brut : `{json.dumps(next((c['power'] for c in riot if 'power' in c), None), ensure_ascii=False)[:300]}`")
    p(f"- exemples `tags` : {ex([json.dumps(c['tags'], ensure_ascii=False) for c in riot if 'tags' in c], 3)}")
    p(f"- exemples `subtitle` : {ex([json.dumps(c['subtitle'], ensure_ascii=False)[:80] for c in riot if 'subtitle' in c], 3)}")
    p(f"- orientations : {dict(collections.Counter(c.get('orientation') for c in riot))}")

    # Classes d'identifiants
    p("")
    p("### Formes d'identifiant (repérage des variantes)")
    rx = re.compile(r"^([a-z0-9]+)-(.+)-(\d+)$")
    classes = collections.defaultdict(list)
    for c in riot:
        m = rx.match(c["id"])
        if not m:
            classes["autre"].append(c); continue
        mid = m.group(2)
        if re.fullmatch(r"\d+", mid):
            k = "numéro seul"
        elif re.fullmatch(r"\d+[a-z]", mid):
            k = "numéro + lettre (" + mid[-1] + ")"
        elif re.fullmatch(r"\d+-star", mid):
            k = "numéro + -star"
        elif re.fullmatch(r"sp\d+", mid):
            k = "sp + numéro"
        else:
            k = "autre milieu : " + re.sub(r"\d+", "N", mid)
        classes[k].append(c)
    p("| Forme | Nombre | Exemples (id · publicCode · rareté · n° > total du set) |")
    p("|---|---|---|")
    for k, lst in sorted(classes.items(), key=lambda x: -len(x[1])):
        exs = []
        for c in lst[:4]:
            m = rx.match(c["id"])
            over = ""
            if m and str(c.get("collectorNumber", "")).isdigit():
                over = "oui" if int(c["collectorNumber"]) > int(m.group(3)) else "non"
            exs.append(f"`{c['id']}` · {c.get('publicCode')} · {val(c,'rarity','value','id')} · {over}")
        p(f"| {k} | {len(lst)} | {'<br>'.join(exs)} |")
    over = [c for c in riot if (m := rx.match(c["id"])) and isinstance(c.get("collectorNumber"), int)
            and c["collectorNumber"] > int(m.group(3))]
    p(f"\n- numéro de collection > total du set : {len(over)} {ex([c['id'] for c in over])}")

# ------------------------------------------------------------------ RiftHunt
p("")
p("## 2. RiftHunt")
rh = rhp = None
try:
    rh = get(RH_CARDS)
    cards = rh["cards"]
    p(f"- /bulk/cards : fetched {rh.get('fetched')} ; {len(cards)} impressions ; sets : "
      + ", ".join(f"{s.get('id')} {s.get('count')}" for s in rh.get("sets", [])))
    p("- clés d'une impression : " + ", ".join(sorted(cards[0].keys())))
    p("- variantes : " + ", ".join(f"{k} {v}" for k, v in collections.Counter(str(c.get('variant')) for c in cards).most_common()))
    p("- finitions : " + ", ".join(f"{k} {v}" for k, v in collections.Counter(json.dumps(c.get('finishes')) for c in cards).most_common()))
    p(f"- cardmarketId renseigné : {sum(1 for c in cards if c.get('cardmarketId'))} / {len(cards)}")
    rid = collections.Counter(c.get("riftboundId") for c in cards)
    dups = [k for k, v in rid.items() if v > 1]
    p(f"- riftboundId en double : {len(dups)} {ex(dups)}")
    for k in dups[:3]:
        p(f"  - `{k}` : " + " ; ".join(f"{c.get('variant')} {c.get('finishes')} cm={c.get('cardmarketId')}" for c in cards if c.get('riftboundId') == k))
    if riot:
        sr, sh = set(c["id"] for c in riot), set(rid)
        p(f"- correspondance id Riot ↔ riftboundId : communs {len(sr & sh)} ; Riot seul {len(sr - sh)} {ex(sorted(sr - sh))} ; RiftHunt seul {len(sh - sr)} {ex(sorted(str(x) for x in sh - sr))}")
        byvar = collections.Counter(str(c.get("variant")) for c in cards if c.get("riftboundId") in sr)
        p("- variantes RiftHunt des cartes communes : " + ", ".join(f"{k} {v}" for k, v in byvar.most_common()))
        # Lien entre la forme d'identifiant Riot et la variante RiftHunt
        cls = {}
        for k, lst in classes.items():
            for c in lst:
                cls[c["id"]] = k
        cross = collections.Counter((cls.get(c.get("riftboundId")), str(c.get("variant"))) for c in cards if c.get("riftboundId") in sr)
        p("")
        p("| Forme d'identifiant Riot | Variante RiftHunt | Nombre |")
        p("|---|---|---|")
        for (a, b), n in sorted(cross.items(), key=lambda x: (str(x[0][0]), -x[1])):
            p(f"| {a} | {b} | {n} |")
except Exception as e:
    p(f"- ERREUR cards : {e!r}")
try:
    rhp = get(RH_PRICES)
    cmrows = val(rhp, "cardmarket", "prices") or []
    p(f"- /bulk/prices : fetched {rhp.get('fetched')} ; lignes TCGplayer {len(rhp.get('prices', []))} ; lignes Cardmarket {len(cmrows)}")
    if cmrows:
        p(f"- exemple ligne Cardmarket : `{json.dumps(cmrows[0], ensure_ascii=False)[:400]}`")
        p(f"- lignes Cardmarket avec tendance normale : {sum(1 for r in cmrows if val(r,'finishes','normal','trend') is not None)} ; foil : {sum(1 for r in cmrows if val(r,'finishes','foil','trend') is not None)}")
except Exception as e:
    p(f"- ERREUR prices : {e!r}")

# ------------------------------------------------------------------ Cardmarket
p("")
p("## 3. Fichiers publics Cardmarket (jeu 22)")
for name, url in [("price_guide_22", CM_PRICES), ("products_singles_22", CM_PRODUCTS)]:
    try:
        d = get(url)
        top = list(d.keys()) if isinstance(d, dict) else type(d).__name__
        rows = next((v for v in d.values() if isinstance(v, list)), []) if isinstance(d, dict) else d
        p(f"- {name} : clés {top} ; {len(rows)} lignes ; createdAt {d.get('createdAt') if isinstance(d, dict) else ''}")
        if rows:
            p(f"  - exemple : `{json.dumps(rows[0], ensure_ascii=False)[:400]}`")
            if rh:
                cm = set(str(c.get("cardmarketId")) for c in rh["cards"] if c.get("cardmarketId"))
                ids = set(str(r.get("idProduct")) for r in rows)
                p(f"  - idProduct présents parmi les cardmarketId de RiftHunt : {len(cm & ids)} / {len(cm)}")
    except Exception as e:
        p(f"- {name} : ERREUR {e!r}")

with open("rapports/reconnaissance.md", "w", encoding="utf-8") as fh:
    fh.write("\n".join(out) + "\n")
