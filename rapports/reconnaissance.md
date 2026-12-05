# Reconnaissance des sources — phase 4

Exécuté le 2026-12-05 15:20 UTC par GitHub Actions.

## 1. Flux officiel Riot (galerie, locale fr_FR)
- totalItems annoncé : 1417 ; entrées reçues : 1409
- identifiants en double : 0 
- clés présentes (nombre d'entrées) : id 1409, collectorNumber 1409, name 1409, set 1409, cardType 1409, publicCode 1409, rarity 1409, domain 1409, cardImage 1409, orientation 1409, illustrator 1409, text 1376, energy 1145, tags 937, might 788, power 577, subtitle 369, mightBonus 43, effect 35
- sets : OGN « Origins » 353, OGS « Proving Grounds » 24, RAD « Radiance » 219, SFD « Armes spirituelles » 288, UNL « Déchaînement » 288, VEN « Vendetta » 237
- types : unit « Unité (Unit) » 743, spell « Sort (Spell) » 265, legend « Légende (Legend) » 145, gear « Équipement (Gear) » 134, battlefield « Champ de bataille (Battlefield) » 77, rune « Rune » 30
- super-types : champion « Champion » 354, signature « Signature » 60, basic « Basic » 30, token « Token » 14
- domaines : order « Order » 256, body « Body » 255, calm « Calm » 252, mind « Mind » 251, chaos « Chaos » 250, fury « Fury » 249, colorless « Sans couleur » 90
- raretés : common « Commun » 331, uncommon « Peu commun » 305, rare « Rare » 303, showcase « Showcase » 290, epic « Épique » 180
- energy (valeurs) : 0:13, 1:73, 10:12, 12:6, 2:225, 3:236, 4:223, 5:171, 6:107, 7:37, 8:30, 9:12
- might (valeurs) : 0:10, 1:51, 10:6, 12:5, 2:101, 3:163, 4:198, 5:116, 6:84, 7:25, 8:24, 9:5
- power (valeurs) : 1:471, 2:86, 3:16, 4:4
- exemple `power` brut : `{"label": "Essence runique (Power)", "value": {"id": 1, "label": "1", "icon": {"type": "image", "provider": "web", "url": "https://assetcdn.rgpub.io/public/live/riot-shared/player-experiences/riot-glyphs/rb/latest/card_type_rune.svg"}}}`
- exemples `tags` : `{"label": "Tags", "tags": ["Jayce"]}`, `{"label": "Tags", "tags": ["Mech", "Piltover"]}`, `{"label": "Tags", "tags": ["Poro", "Noxus"]}`
- exemples `subtitle` : `"Inquisitive"`, `"Alluring"`, `"Confident"`
- orientations : {'portrait': 1332, 'landscape': 77}

### Formes d'identifiant (repérage des variantes)
| Forme | Nombre | Exemples (id · publicCode · rareté · n° > total du set) |
|---|---|---|
| numéro seul | 1205 | `unl-131-219` · UNL-131/219 · uncommon · non<br>`unl-205-219` · UNL-205/219 · uncommon · non<br>`ven-150-166` · VEN-150/166 · epic · non<br>`ogn-179-298` · OGN-179/298 · uncommon · non |
| numéro + lettre (a) | 120 | `ogn-066a-298` · OGN-066a/298 · showcase · non<br>`ogn-119a-298` · OGN-119a/298 · showcase · non<br>`ven-038a-166` · VEN-038a/166 · showcase · non<br>`ven-021a-166` · VEN-021a/166 · showcase · non |
| numéro + -star | 45 | `sfd-227-star-221` · SFD-227*/221 · showcase · oui<br>`sfd-224-star-221` · SFD-224*/221 · showcase · oui<br>`sfd-228-star-221` · SFD-228*/221 · showcase · oui<br>`unl-230-star-219` · UNL-230*/219 · showcase · oui |
| autre | 28 | `unl-t01` · UNL-T01 · common · <br>`unl-t02` · UNL-T02 · common · <br>`rad-r04` · RAD-R04 · common · <br>`rad-r04a` · RAD-R04a · showcase ·  |
| sp + numéro | 11 | `rad-sp1-005` · RAD-SP1/005 · showcase · non<br>`ven-sp3-006` · VEN-SP3/006 · showcase · non<br>`rad-sp2-005` · RAD-SP2/005 · showcase · non<br>`rad-sp3-005` · RAD-SP3/005 · showcase · non |

- numéro de collection > total du set : 155 `rad-175-167`, `sfd-227-star-221`, `sfd-227-221`, `ven-187-166`, `rad-179-167`

## 2. RiftHunt
- /bulk/cards : fetched 2026-11-19T16:23:38.864Z ; 1732 impressions ; sets : UNL 312, VEN 249, OGN 358, SFD 306, RAD 252, OGS 24, PR 11, OPP 204, JDG 4, RWB 4, SGN 3, KDA 5
- clés d'une impression : alt, artist, cardmarketId, cardmarketUrl, cleanName, domains, energy, finishes, flavour, id, img, imgHash, imgUrl, might, name, num, oracleId, oracle_id, orientation, over, power, printing_id, rarity, rich, riftboundId, set, setName, sig, supertype, tags, tcgId, text, type, variant
- variantes : base 1112, None 285, alternate 145, overnumbered 107, signature 60, showcase 23
- finitions : ["foil"] 1039, ["normal", "foil"] 621, ["normal"] 39, null 33
- cardmarketId renseigné : 1673 / 1732
- riftboundId en double : 24 `opp-269-298`, `opp-263-298`, `opp-267-298`, `opp-265-298`, `opp-261-298`
  - `opp-269-298` : None ['foil'] cm=855685 ; None ['foil'] cm=None
  - `opp-263-298` : None ['foil'] cm=855686 ; None ['foil'] cm=None
  - `opp-267-298` : None ['foil'] cm=855684 ; None ['foil'] cm=None
- correspondance id Riot ↔ riftboundId : communs 1363 ; Riot seul 46 `ogn-189-000`, `ogn-299-star-298`, `ogn-300-star-298`, `ogn-301-star-298`, `ogn-302-star-298` ; RiftHunt seul 345 `jdg-059-221`, `jdg-086-166`, `jdg-087-219`, `jdg-111-298`, `kda-001*-005`
- variantes RiftHunt des cartes communes : base 1100, alternate 126, overnumbered 107, None 18, showcase 12

| Forme d'identifiant Riot | Variante RiftHunt | Nombre |
|---|---|---|
| autre | None | 14 |
| autre | base | 8 |
| autre | alternate | 6 |
| numéro + lettre (a) | alternate | 120 |
| numéro seul | base | 1092 |
| numéro seul | overnumbered | 107 |
| numéro seul | None | 4 |
| numéro seul | showcase | 1 |
| sp + numéro | showcase | 11 |
- /bulk/prices : fetched 2026-12-05T15:06:16.561Z ; lignes TCGplayer 1699 ; lignes Cardmarket 1674
- exemple ligne Cardmarket : `{"printing_id": "3ca56a38-98c7-4cbd-b3db-9bf27fcb15df", "riftboundId": "jdg-059-221", "collector": "059", "slug": "svellsongur", "cardmarketId": "876871", "purchaseUri": "https://www.cardmarket.com/en/Riftbound/Products/Search?searchString=Svellsongur&utm_source=rifthunt&utm_medium=rifthunt_api", "updatedAt": "2026-12-04T17:00:55.213Z", "finishes": {"foil": {"low": 80, "trend": 141.86}, "normal": `
- lignes Cardmarket avec tendance normale : 1440 ; foil : 1609

## 3. Fichiers publics Cardmarket (jeu 22)
- price_guide_22 : clés ['version', 'createdAt', 'priceGuides'] ; 2109 lignes ; createdAt 2026-12-05T00:53:25+0100
  - exemple : `{"idProduct": 845712, "idCategory": 1655, "avg": 0.07, "low": 0.02, "trend": 0.07, "avg1": 0.02, "avg7": 0.05, "avg30": 0.07, "avg-foil": 0.25, "low-foil": 0.02, "trend-foil": 0.24, "avg1-foil": 0.35, "avg7-foil": 0.22, "avg30-foil": 0.24}`
  - idProduct présents parmi les cardmarketId de RiftHunt : 1673 / 1673
- products_singles_22 : clés ['version', 'createdAt', 'products'] ; 1967 lignes ; createdAt 2026-12-05T11:53:08+0100
  - exemple : `{"idProduct": 845712, "name": "Blazing Scorcher", "idCategory": 1655, "categoryName": "Riftbound Single", "idExpansion": 6286, "idMetacard": 453329, "dateAdded": "2025-08-28 14:10:58"}`
  - idProduct présents parmi les cardmarketId de RiftHunt : 1673 / 1673
