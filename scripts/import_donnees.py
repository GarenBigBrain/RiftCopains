"""Rift+ — phase 4 : import des cartes et des prix dans Supabase.

Sources (voir rapports/reconnaissance.md) :
  * flux officiel de la galerie Riot (fr_FR) : cartes de référence ;
  * RiftHunt /bulk/cards : variantes, identifiant Cardmarket, et promos
    absentes du flux Riot (origine 'rifthunt') ;
  * Cardmarket price_guide_22.json : prix tendance en € (normal et foil) ;
  * RiftHunt /bulk/prices : prix TCGplayer en $ (secours).

Modes :
  python scripts/import_donnees.py --essai   aucune écriture en base ;
                                             rapport rapports/essai-import.md
  python scripts/import_donnees.py           import (variables SUPABASE_URL
                                             et SUPABASE_SECRET_KEY requises)

Bibliothèque standard Python uniquement. Rien n'est supprimé en base :
une carte disparue d'une source reste (elle peut être dans une collection).
"""
import collections, gzip, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

UA = "RiftPlus/0.1 (outil prive, github.com/GarenBigBrain/RiftCopains)"
RIOT = ("https://content.publishing.riotgames.com/publishing-content/v2.0/public/"
        "channel/riftbound_website/list/riftbound_gallery_cards?locale=fr_FR&from={f}&limit={l}")
RH_CARDS = "https://api.rifthunt.com/bulk/cards"
RH_PRICES = "https://api.rifthunt.com/bulk/prices"
CM_PRICES = "https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_22.json"

VARIANTES_RH = {"base": "normale", None: "normale", "alternate": "alt_art",
                "overnumbered": "overnumbered", "signature": "signee", "showcase": "speciale"}

journal = []
def log(*a):
    s = " ".join(str(x) for x in a)
    print(s)
    journal.append(s)


# ---------------------------------------------------------------- outils
def get(url, essais=3):
    for n in range(essais):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
            with urllib.request.urlopen(req, timeout=120) as r:
                b = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    b = gzip.decompress(b)
            return json.loads(b)
        except Exception as e:
            if n == essais - 1:
                raise
            log(f"  nouvel essai après erreur sur {url[:80]} : {e!r}")
            time.sleep(5 * (n + 1))

def val(o, *path):
    for k in path:
        if not isinstance(o, dict):
            return None
        o = o.get(k)
    return o

def liste(o):
    if o is None:
        return []
    return o if isinstance(o, list) else [o]

def ident(x):
    """Valeur RiftHunt ou Riot -> identifiant en minuscules ('Unit' -> 'unit')."""
    if x is None:
        return None
    if isinstance(x, dict):
        x = x.get("id") or x.get("name") or x.get("label")
    s = str(x).strip().lower()
    return re.sub(r"\s+", "_", s) or None

def idents(o):
    out = []
    for x in liste(o):
        if isinstance(x, str) and "," in x:
            out += [ident(y) for y in x.split(",")]
        else:
            out.append(ident(x))
    return [x for x in out if x]

def entier(x):
    if isinstance(x, dict):
        x = x.get("id", x.get("value", x.get("label")))
    try:
        return int(str(x).strip())
    except (TypeError, ValueError):
        return None

def norm_id(rid):
    """Identifiant RiftHunt -> forme Riot : 'kda-001*-005' -> 'kda-001-star-005'."""
    if not rid:
        return None
    return re.sub(r"\*", "-star", str(rid).strip().lower())

def variante_riot(c):
    """Variante déduite de l'identifiant Riot (aucun champ dédié dans le flux)."""
    parts = c["id"].split("-")
    if "star" in parts:
        return "signee"
    mid = parts[1] if len(parts) > 1 else ""
    if re.fullmatch(r"sp\d+", mid):
        return "speciale"
    if re.fullmatch(r"[a-z]?\d+[a-z]", mid):
        return "alt_art"
    total = entier(parts[-1]) if len(parts) >= 3 else None
    num = entier(c.get("collectorNumber"))
    if total and num and num > total:
        return "overnumbered"
    return "normale"

def variante_rh(c, nid):
    """Variante RiftHunt ; si elle est absente ou « base », règle de l'identifiant
    (ex. runes 'ogn-007b-298', seconde illustration alternative : variante null chez RiftHunt)."""
    v = VARIANTES_RH.get(c.get("variant"), "normale")
    if v == "normale":
        v = variante_riot({"id": nid, "collectorNumber": c.get("num")})
    return v

def image_rh(c):
    for k in ("imgUrl", "img", "images"):
        v = c.get(k)
        if isinstance(v, str) and v.startswith("http"):
            return v
        if isinstance(v, dict):
            for kk in ("large", "normal", "small", "url"):
                if isinstance(v.get(kk), str):
                    return v[kk]
    return None


# ---------------------------------------------------------------- sources
def lire_riot():
    cartes, f, total, limite = {}, 0, None, 100
    while total is None or f < total:
        d = get(RIOT.format(f=f, l=limite))
        total = d["metadata"]["totalItems"]
        for c in d["data"]:
            cartes[c["id"]] = c
        if not d["data"]:
            break
        f += limite
        time.sleep(0.3)
    log(f"Riot : {len(cartes)} cartes reçues pour {total} annoncées")
    return list(cartes.values()), total

DOMAINES_CORRIGES = []

def finitions(rh_fin):
    """Finitions RiftHunt (« normal », « foil ») -> finitions Rift+ ; inconnues = les deux."""
    f = [{"normal": "normale", "foil": "foil"}[x] for x in ("normal", "foil") if x in (rh_fin or [])]
    return f or ["normale", "foil"]


def construire(riot, rh, cm_prix, rh_prix, jour):
    rh_cartes = rh["cards"]
    par_id = collections.defaultdict(list)
    for c in rh_cartes:
        par_id[norm_id(c.get("riftboundId"))].append(c)

    def meilleur(lst):
        return sorted(lst, key=lambda c: (c.get("cardmarketId") is None, c.get("variant") is None))[0]

    # --- sets
    sorties_rh = {str(s.get("id")).upper(): s for s in rh.get("sets", [])}
    sets = {}
    for c in riot:
        code = str(val(c, "set", "value", "id")).upper()
        s = sorties_rh.get(code, {})
        sets[code] = {"code": code, "name_fr": val(c, "set", "value", "label") or code,
                      "release_date": s.get("released"), "origine": "riot"}

    # --- cartes Riot
    cartes, ecarts = {}, collections.Counter()
    for c in riot:
        rhc = meilleur(par_id[c["id"]]) if par_id.get(c["id"]) else None
        var = variante_riot(c)
        if rhc is not None:
            ecarts[(var, VARIANTES_RH.get(rhc.get("variant"), "?"))] += 1
        cartes[c["id"]] = {
            "id": c["id"],
            "set_code": str(val(c, "set", "value", "id")).upper(),
            "collector_number": entier(c.get("collectorNumber")),
            "public_code": c.get("publicCode"),
            "name_en": c.get("name"),
            "subtitle": c.get("subtitle"),
            "card_types": idents(val(c, "cardType", "type")),
            "super_types": idents(val(c, "cardType", "superType")),
            "domains": idents(val(c, "domain", "values")),
            "energy": entier(val(c, "energy", "value")),
            "power": entier(val(c, "power", "value")),
            "might": entier(val(c, "might", "value")),
            "rarity": ident(val(c, "rarity", "value")),
            "text_en": val(c, "text", "richText", "body"),
            "image_url": val(c, "cardImage", "url"),
            "tags": [str(t) for t in liste(val(c, "tags", "tags"))],
            "variant": var,
            "cardmarket_id": entier(rhc.get("cardmarketId")) if rhc else None,
            "origine": "riot",
            "source": {"riot": c, "rifthunt_printing_id": rhc.get("printing_id") if rhc else None},
        }
        # Phase 7 : quelques cartes arrivent du flux Riot sans type ni domaine
        # (15 au 2026-12-06, surtout Radiance). Complément par RiftHunt, sinon
        # type lu dans le texte d'accessibilité de l'image (« Riftbound Spell: … »).
        k = cartes[c["id"]]
        if not k["card_types"]:
            k["card_types"] = idents(rhc.get("type")) if rhc else []
            if not k["card_types"]:
                m = re.match(r"Riftbound (\w+):", str(val(c, "cardImage", "accessibilityText") or ""))
                if m:
                    k["card_types"] = [m.group(1).lower()]
            if k["card_types"]:
                ecarts[("complement", "type")] += 1
        if not k["domains"] and rhc and idents(rhc.get("domains")):
            k["domains"] = idents(rhc.get("domains"))
            ecarts[("complement", "domaine")] += 1
        # Phase 8 (choix de Bastien du 2026-12-06) : RiftHunt prioritaire quand les domaines
        # divergent ; le flux Riot est faux pour une trentaine de cartes de Radiance
        # (vérifié contre les decklists de tournoi TopDeck.gg).
        elif rhc and idents(rhc.get("domains")) and sorted(idents(rhc.get("domains"))) != sorted(k["domains"]):
            DOMAINES_CORRIGES.append(f"{k['id']} {k['name_en']} : Riot {k['domains']} -> RiftHunt {idents(rhc.get('domains'))}")
            k["domains"] = idents(rhc.get("domains"))
            ecarts[("remplacement", "domaine")] += 1
        k["finishes"] = finitions(rhc.get("finishes") if rhc else None)

    # --- promos et impressions absentes du flux Riot (RiftHunt)
    doublons = []
    for nid, lst in par_id.items():
        if not nid or nid in cartes:
            continue
        c = meilleur(lst)
        if len(lst) > 1:
            doublons.append((nid, len(lst)))
        code = nid.split("-")[0].upper()
        if code not in sets:
            s = sorties_rh.get(code, {})
            sets[code] = {"code": code, "name_fr": s.get("name") or code,
                          "release_date": s.get("released"), "origine": "rifthunt"}
        texte = c.get("rich") if isinstance(c.get("rich"), str) else c.get("text")
        cartes[nid] = {
            "id": nid,
            "set_code": code,
            "collector_number": entier(re.sub(r"\D", "", str(c.get("num") or "")) or None),
            "public_code": (c.get("riftboundId") or "").upper() or None,
            "name_en": c.get("name") or nid,
            "subtitle": None,
            "card_types": idents(c.get("type")),
            "super_types": idents(c.get("supertype")),
            "domains": idents(c.get("domains")),
            "energy": entier(c.get("energy")),
            "power": entier(c.get("power")),
            "might": entier(c.get("might")),
            "rarity": ident(c.get("rarity")),
            "text_en": texte if isinstance(texte, str) else None,
            "image_url": image_rh(c),
            "tags": [str(t) for t in liste(c.get("tags"))],
            "variant": variante_rh(c, nid),
            "cardmarket_id": entier(c.get("cardmarketId")),
            "finishes": finitions(c.get("finishes")),
            "origine": "rifthunt",
            "source": {"rifthunt": c},
        }

    # --- prix
    cm = {}
    for r in cm_prix.get("priceGuides", []):
        cm[entier(r.get("idProduct"))] = r
    url_cm, printing_vers_carte = {}, {}
    for cid, k in cartes.items():
        pid = k["source"].get("rifthunt_printing_id") or val(k["source"], "rifthunt", "printing_id")
        if pid:
            printing_vers_carte[pid] = cid
    for c in rh_cartes:
        cid = printing_vers_carte.get(c.get("printing_id"))
        if cid and c.get("cardmarketUrl"):
            url_cm[cid] = c["cardmarketUrl"]
    usd = {}
    for r in rh_prix.get("prices", []) if rh_prix else []:
        cid = printing_vers_carte.get(r.get("printing_id"))
        if cid:
            usd[cid] = r.get("finishes") or {}
    prix = []
    for cid, k in cartes.items():
        r = cm.get(k["cardmarket_id"])
        for fin, cle, cle_usd in (("normale", "trend", "normal"), ("foil", "trend-foil", "foil")):
            if fin not in k["finishes"]:
                continue        # Phase 8 : pas de prix pour une finition qui n'existe pas
            eur = r.get(cle) if r else None
            # Phase 8 : un prix tendance à 0 dans le fichier Cardmarket signifie « pas de tendance »
            # (aucune vente récente), pas une carte gratuite -> traité comme prix indisponible
            if eur is not None and float(eur) <= 0:
                eur = None
            dol = val(usd.get(cid, {}), cle_usd, "market")
            if eur is None and dol is None:
                continue
            prix.append({"card_id": cid, "finish": fin, "price_date": jour,
                         "trend_eur": eur, "cardmarket_url": url_cm.get(cid), "tcg_usd": dol})
    return sets, cartes, prix, ecarts, doublons


# ---------------------------------------------------------------- Supabase
def envoyer(table, lignes, conflit, paquet=200):
    base = os.environ["SUPABASE_URL"].rstrip("/")
    cle = os.environ["SUPABASE_SECRET_KEY"]
    for i in range(0, len(lignes), paquet):
        corps = json.dumps(lignes[i:i + paquet], ensure_ascii=False).encode()
        req = urllib.request.Request(
            f"{base}/rest/v1/{table}?on_conflict={conflit}", data=corps, method="POST",
            headers={"apikey": cle, "Content-Type": "application/json",
                     "Prefer": "resolution=merge-duplicates,return=minimal"})
        try:
            urllib.request.urlopen(req, timeout=120).read()
        except urllib.error.HTTPError as e:
            raise SystemExit(f"Supabase a refusé l'envoi vers {table} ({e.code}) : {e.read().decode()[:500]}")
    log(f"{table} : {len(lignes)} lignes envoyées")


def prix_zero_vers_null():
    """Phase 8 : les prix tendance à 0 déjà en base (avant la correction) deviennent « indisponibles »."""
    base = os.environ["SUPABASE_URL"].rstrip("/")
    cle = os.environ["SUPABASE_SECRET_KEY"]
    req = urllib.request.Request(f"{base}/rest/v1/prices?trend_eur=lte.0", method="PATCH",
                                 data=json.dumps({"trend_eur": None}).encode(),
                                 headers={"apikey": cle, "Content-Type": "application/json", "Prefer": "return=representation"})
    with urllib.request.urlopen(req, timeout=120) as r:
        n = len(json.loads(r.read() or b"[]"))
    log(f"prices : {n} prix tendance à 0 passés en « indisponible »")


def requete(methode, chemin, corps=None, prefer="return=minimal"):
    base = os.environ["SUPABASE_URL"].rstrip("/")
    cle = os.environ["SUPABASE_SECRET_KEY"]
    req = urllib.request.Request(f"{base}/rest/v1/{chemin}", method=methode,
                                 data=json.dumps(corps).encode() if corps is not None else None,
                                 headers={"apikey": cle, "Content-Type": "application/json", "Prefer": prefer})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            b = r.read()
            return json.loads(b) if b else None
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Supabase a refusé {methode} {chemin[:80]} ({e.code}) : {e.read().decode()[:500]}")


def nettoyer_finitions(cartes):
    """Phase 8 : supprime les prix des finitions qui n'existent pas, et bascule les quantités
    saisies dans une finition inexistante vers la finition qui existe (choix de Bastien du 2026-12-06)."""
    absentes = collections.defaultdict(list)
    for k in cartes.values():
        for f in ("normale", "foil"):
            if f not in k["finishes"]:
                absentes[f].append(k["id"])
    n = 0
    for f, ids in absentes.items():
        for i in range(0, len(ids), 80):
            lot = ",".join(urllib.parse.quote(x, safe="") for x in ids[i:i + 80])
            n += len(requete("DELETE", f"prices?finish=eq.{f}&card_id=in.({lot})", prefer="return=representation") or [])
    log(f"prices : {n} lignes de finitions inexistantes supprimées")
    lignes = lire("collection", "select=user_id,card_id,finish,quantity&order=user_id,card_id,finish")
    qte = {(r["user_id"], r["card_id"], r["finish"]): r["quantity"] for r in lignes}
    basculees = []
    for (u, cid, f), q in list(qte.items()):
        k = cartes.get(cid)
        if not k or f in k["finishes"]:
            continue
        cible = k["finishes"][0]
        total = qte.get((u, cid, cible), 0) + q
        requete("POST", "collection?on_conflict=user_id,card_id,finish",
                [{"user_id": u, "card_id": cid, "finish": cible, "quantity": total}],
                prefer="resolution=merge-duplicates,return=minimal")
        requete("DELETE", f"collection?user_id=eq.{u}&card_id=eq.{urllib.parse.quote(cid, safe='')}&finish=eq.{f}")
        qte[(u, cid, cible)] = total
        del qte[(u, cid, f)]
        basculees.append(f"{cid} ×{q} {f} -> {cible}")
    log(f"collection : {len(basculees)} saisies basculées vers la finition existante" + (" : " + ", ".join(basculees) if basculees else ""))


def lire(table, requete, paquet=1000):
    """Lecture paginée d'une table (clé secrète)."""
    base = os.environ["SUPABASE_URL"].rstrip("/")
    cle = os.environ["SUPABASE_SECRET_KEY"]
    out, debut = [], 0
    while True:
        req = urllib.request.Request(
            f"{base}/rest/v1/{table}?{requete}",
            headers={"apikey": cle, "Range-Unit": "items", "Range": f"{debut}-{debut + paquet - 1}"})
        with urllib.request.urlopen(req, timeout=120) as r:
            lot = json.loads(r.read())
        out += lot
        if len(lot) < paquet:
            return out
        debut += paquet


# Phase 8 : comptes de test exclus du relevé de valeur (supprimés en phase 9)
COMPTES_TEST = {"test-a", "test-b"}

def valeurs_collections(prix, jour):
    """Valeur de chaque collection au prix tendance du jour, même règle que la page
    Collection : prix de la finition possédée, à défaut celui de l'autre finition."""
    tarif = collections.defaultdict(dict)
    for p in prix:
        if p["trend_eur"] is not None:
            tarif[p["card_id"]][p["finish"]] = float(p["trend_eur"])
    profils = lire("profiles", "select=id,pseudo&order=id")
    lignes = lire("collection", "select=user_id,card_id,finish,quantity&order=user_id,card_id,finish")
    valeur = collections.Counter()
    for r in lignes:
        t = tarif.get(r["card_id"], {})
        autre = "normale" if r["finish"] == "foil" else "foil"
        u = t.get(r["finish"], t.get(autre))
        if u is not None:
            valeur[r["user_id"]] += u * r["quantity"]
    sortie = [{"user_id": p["id"], "snapshot_date": jour, "value_eur": round(valeur[p["id"]], 2)}
              for p in profils if p["pseudo"] not in COMPTES_TEST]
    log("Valeur des collections : " + ", ".join(f"{p['pseudo']} {valeur[p['id']]:.2f} €"
                                                for p in profils if p["pseudo"] not in COMPTES_TEST))
    return sortie


# ---------------------------------------------------------------- programme
def main():
    essai = "--essai" in sys.argv
    jour = datetime.now(ZoneInfo("Europe/Paris")).date().isoformat()
    log(f"# {'Essai d’import (aucune écriture)' if essai else 'Import'} — {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC")

    riot, total = lire_riot()
    rh = get(RH_CARDS)
    log(f"RiftHunt cartes : {len(rh['cards'])} impressions (fichier du {rh.get('fetched')})")
    cm_prix = get(CM_PRICES)
    log(f"Cardmarket : {len(cm_prix.get('priceGuides', []))} produits (fichier du {cm_prix.get('createdAt')})")
    try:
        rh_prix = get(RH_PRICES)
    except Exception as e:
        rh_prix = None
        log(f"RiftHunt prix ($) indisponibles, import poursuivi sans : {e!r}")
    if len(riot) < 1000:
        raise SystemExit(f"Flux Riot anormal ({len(riot)} cartes) : import annulé, la base garde ses données.")

    sets, cartes, prix, ecarts, doublons = construire(riot, rh, cm_prix, rh_prix, jour)
    log(f"Domaines remplacés par ceux de RiftHunt : {len(DOMAINES_CORRIGES)}" + "".join(f"\n  - {x}" for x in DOMAINES_CORRIGES))
    log(f"Finitions : {dict(collections.Counter('+'.join(k['finishes']) for k in cartes.values()))}")
    orig = collections.Counter(k["origine"] for k in cartes.values())
    log(f"Sets : {len(sets)} ; cartes : {len(cartes)} ({orig['riot']} Riot, {orig['rifthunt']} RiftHunt) ; "
        f"lignes de prix du {jour} : {len(prix)}")
    # Contrôle : une promo RiftHunt qui serait en fait une carte Riot sous un autre identifiant
    # (même produit Cardmarket = même impression)
    cm_riot = collections.Counter(k["cardmarket_id"] for k in cartes.values() if k["cardmarket_id"])
    suspects = [f"{k['id']} ({k['cardmarket_id']})" for k in cartes.values()
                if k["cardmarket_id"] and cm_riot[k["cardmarket_id"]] > 1]
    log(f"Doublons (même produit Cardmarket sur plusieurs cartes) : {len(suspects)} {', '.join(suspects[:15])}")

    if essai:
        rapport_essai(riot, total, sets, cartes, prix, ecarts, doublons, rh)
        return

    envoyer("sets", list(sets.values()), "code")
    envoyer("cards", [dict(k, updated_at=datetime.now(timezone.utc).isoformat()) for k in cartes.values()], "id")
    envoyer("prices", prix, "card_id,finish,price_date")
    nettoyer_finitions(cartes)
    prix_zero_vers_null()
    envoyer("collection_value_history", valeurs_collections(prix, jour), "user_id,snapshot_date")
    resume = {"date": jour, "heure_utc": f"{datetime.now(timezone.utc):%H:%M}", "cartes": len(cartes),
              "cartes_riot": orig["riot"], "cartes_rifthunt": orig["rifthunt"], "riot_annoncees": total,
              "sets": len(sets), "prix": len(prix)}
    os.makedirs("donnees", exist_ok=True)
    with open("donnees/derniere-maj.json", "w", encoding="utf-8") as fh:
        json.dump(resume, fh, ensure_ascii=False, indent=1)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as fh:
            fh.write("\n".join(journal) + "\n")


def rapport_essai(riot, total, sets, cartes, prix, ecarts, doublons, rh):
    L = list(journal)
    L += ["", "## Sets", "| Code | Nom | Sortie | Origine | Cartes |", "|---|---|---|---|---|"]
    n = collections.Counter(k["set_code"] for k in cartes.values())
    for s in sorted(sets.values(), key=lambda s: (s["origine"], s["code"])):
        L.append(f"| {s['code']} | {s['name_fr']} | {s['release_date']} | {s['origine']} | {n[s['code']]} |")
    L += ["", "## Variantes", "| Origine | Variante | Cartes |", "|---|---|---|"]
    for (o, v), k in sorted(collections.Counter((k["origine"], k["variant"]) for k in cartes.values()).items()):
        L.append(f"| {o} | {v} | {k} |")
    L += ["", "### Règle Riot (identifiant) comparée à la variante RiftHunt", "| Règle Riot | RiftHunt | Cartes |", "|---|---|---|"]
    for (a, b), k in sorted(ecarts.items()):
        L.append(f"| {a} | {b} | {k} |" + (" ⚠" if a != b else ""))
    sans_cm = [k["id"] for k in cartes.values() if not k["cardmarket_id"]]
    L += ["", "## Contrôles",
          f"- cartes sans identifiant Cardmarket : {len(sans_cm)} ({', '.join(sans_cm[:10])})",
          f"- cartes avec prix € : {len({p['card_id'] for p in prix if p['trend_eur'] is not None})} ; avec prix $ : {len({p['card_id'] for p in prix if p['tcg_usd'] is not None})}",
          f"- identifiants RiftHunt en double (gardé : celui qui a un id Cardmarket) : {len(doublons)} ({', '.join(d for d, _ in doublons[:8])})",
          f"- champs vides (Riot / RiftHunt) :"]
    for champ in ("name_en", "card_types", "super_types", "domains", "rarity", "text_en", "image_url", "energy"):
        vr = sum(1 for k in cartes.values() if k["origine"] == "riot" and not k[champ] and k[champ] != 0)
        vh = sum(1 for k in cartes.values() if k["origine"] == "rifthunt" and not k[champ] and k[champ] != 0)
        L.append(f"  - {champ} : {vr} / {vh}")
    for nom in ("card_types", "super_types", "domains", "rarity"):
        cnt = collections.Counter()
        for k in cartes.values():
            for x in liste(k[nom]):
                cnt[(k["origine"], x)] += 1
        L.append(f"- valeurs {nom} : " + ", ".join(f"{o}:{x} {v}" for (o, x), v in sorted(cnt.items())))
    L += ["", "## Exemples de lignes `cards` (sans la colonne source)"]
    exemples = [k for k in cartes.values() if k["origine"] == "riot"][:2]
    for o in ("rifthunt",):
        for v in ("normale", "signee", "alt_art"):
            exemples += [k for k in cartes.values() if k["origine"] == o and k["variant"] == v][:1]
    for k in exemples:
        L.append("```json\n" + json.dumps({a: b for a, b in k.items() if a != "source"}, ensure_ascii=False)[:900] + "\n```")
    L += ["", "## Entrée RiftHunt brute (extrait, pour vérifier la lecture des champs)"]
    for c in rh["cards"]:
        if norm_id(c.get("riftboundId")) in cartes and cartes[norm_id(c.get("riftboundId"))]["origine"] == "rifthunt":
            L.append("```json\n" + json.dumps({a: b for a, b in c.items() if a not in ("text", "rich", "flavour")}, ensure_ascii=False)[:900] + "\n```")
            break
    L += ["", "## Exemples de lignes `prices`"]
    for p in prix[:3]:
        L.append(f"- `{json.dumps(p, ensure_ascii=False)}`")
    manquants = total - len(riot)
    L += ["", f"Flux Riot : {manquants} entrée(s) annoncée(s) mais non reçues (pages de 100)."]
    os.makedirs("rapports", exist_ok=True)
    with open("rapports/essai-import.md", "w", encoding="utf-8") as fh:
        fh.write("\n".join(L) + "\n")


if __name__ == "__main__":
    main()
