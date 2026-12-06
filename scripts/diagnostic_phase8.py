"""Rift+ — phase 8 : diagnostic en lecture seule (domaines, finitions, rapprochement TopDeck).

Signalé par Bastien le 2026-12-06 :
  * cartes au domaine erroné (toutes de Radiance d'après les decklists de tournoi) ;
  * cartes qui n'existent qu'en foil mais affichées avec un prix normal.
Rapport : rapports/diagnostic-phase8.md. Aucune écriture en base.
"""
import collections, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import import_donnees as I
import import_meta as IM

L = ["# Diagnostic phase 8 (lecture seule)", ""]

riot, total = I.lire_riot()
rh = I.get(I.RH_CARDS)
cm = I.get(I.CM_PRICES)
cm_par_id = {g["idProduct"]: g for g in cm.get("priceGuides", [])}

# 1. Domaines Riot / RiftHunt, par set
par_riot_id = {c["riftboundId"]: c for c in rh["cards"] if c.get("riftboundId")}
ecarts = collections.defaultdict(list)
for r in riot:
    rid = r.get("id")
    p = par_riot_id.get(rid)
    if not p:
        continue
    d_riot = sorted(v["id"] for v in (r.get("domain") or {}).get("values", []))
    d_rh = sorted(str(x).lower() for x in (p.get("domains") or []))
    if d_riot != d_rh:
        ecarts[rid.split("-")[0].upper()].append(f"{rid} {r.get('name')} : Riot {d_riot} / RiftHunt {d_rh}")
L += ["## 1. Domaines : Riot contre RiftHunt", ""]
for s, lst in sorted(ecarts.items()):
    L.append(f"- **{s}** : {len(lst)} écarts")
    L += [f"  - {x}" for x in lst[:40]]
if not ecarts:
    L.append("- aucun écart")
L.append("")

# 2. Finitions RiftHunt et prix Cardmarket des cartes contrôlées par Bastien
L += ["## 2. Finitions (RiftHunt) et lignes Cardmarket", ""]
fin = collections.Counter(str(p.get("finishes")) for p in rh["cards"])
L.append(f"- répartition des finitions : {dict(fin)}")
for rid in ["ogn-039-298", "unl-120-219", "sfd-021-221", "rad-107-167", "unl-183-219", "ogn-132-298"]:
    p = par_riot_id.get(rid) or {}
    g = cm_par_id.get(int(p["cardmarketId"])) if p.get("cardmarketId") else None
    L.append(f"- `{rid}` {p.get('name')} · rareté {p.get('rarity')} · finitions RiftHunt {p.get('finishes')} · "
             f"Cardmarket {p.get('cardmarketId')} : trend {g and g.get('trend')} / trend-foil {g and g.get('trend-foil')} / "
             f"avg {g and g.get('avg')} / avg-foil {g and g.get('avg-foil')} / low {g and g.get('low')} / low-foil {g and g.get('low-foil')}")
# Cartes foil seules : la tendance « normale » du fichier est-elle proche de la tendance foil ?
seules = [p for p in rh["cards"] if p.get("finishes") == ["foil"] and p.get("cardmarketId")]
avec = [(cm_par_id.get(int(p["cardmarketId"])), p) for p in seules]
avec = [(g, p) for g, p in avec if g]
n_norm = sum(1 for g, _ in avec if g.get("trend"))
L.append(f"- impressions foil seules avec produit Cardmarket : {len(avec)} ; avec tendance « normale » non nulle : {n_norm} ; "
         f"avec tendance foil non nulle : {sum(1 for g, _ in avec if g.get('trend-foil'))}")
rar = collections.Counter((p.get("rarity"), str(p.get("finishes"))) for p in rh["cards"] if p.get("variant") in (None, "base"))
L.append(f"- finitions des versions de base par rareté : {dict(rar)}")
L.append("")

# 3. TopDeck : nom de la liste contre nom de la carte rapprochée par code
if os.environ.get("TOPDECK_API_KEY"):
    cartes = IM.Cartes(IM.lire("cards", "select=id,public_code,name_en,subtitle,variant,origine&order=id"))
    noms = {c["id"]: c for c in IM.lire("cards", "select=id,name_en,subtitle,domains&order=id")}
    lot = IM.topdeck("/v2/tournaments", {"game": "Riftbound", "format": "Constructed", "last": 30, "participantMin": 8,
                                         "columns": ["name", "decklist"]})
    diff = collections.Counter()
    for t in lot:
        for s in t.get("standings") or []:
            for sec, cont in (s.get("deckObj") or {}).items():
                if sec in IM.SECTIONS and isinstance(cont, dict):
                    for nom, v in cont.items():
                        cid = cartes.trouver((v or {}).get("id"), nom)
                        c = noms.get(cid)
                        if c and c["name_en"].lower() not in nom.lower():
                            diff[f"{nom} ({v.get('id')}) -> {cid} {c['name_en']}"] += 1
    L += ["## 3. TopDeck : noms différents après rapprochement par code (30 jours)", ""]
    L += [f"- {k} ×{n}" for k, n in diff.most_common(40)] or ["- aucun"]

os.makedirs("rapports", exist_ok=True)
open("rapports/diagnostic-phase8.md", "w", encoding="utf-8").write("\n".join(L) + "\n")
print("\n".join(L))
