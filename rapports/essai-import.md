# Essai d’import (aucune écriture) — 2026-12-08 16:13 UTC
Riot : 1409 cartes reçues pour 1417 annoncées
RiftHunt cartes : 1732 impressions (fichier du 2026-11-19T16:23:38.864Z)
Cardmarket : 2109 produits (fichier du 2026-12-08T01:24:05+0100)
Domaines remplacés par ceux de RiftHunt : 5
  - rad-003-167 Bilgewater Tracker : Riot ['body'] -> RiftHunt ['fury']
  - rad-124-167 Burn Away : Riot ['body'] -> RiftHunt ['order']
  - rad-062-167 Gravity Field : Riot ['calm'] -> RiftHunt ['mind']
  - rad-071-167 Nazuman Ntofo : Riot ['order'] -> RiftHunt ['body']
  - rad-059-167 Supernova : Riot ['order'] -> RiftHunt ['mind']
Finitions : {'normale+foil': 653, 'foil': 1017, 'normale': 39}
Sets : 12 ; cartes : 1709 (1409 Riot, 300 RiftHunt) ; lignes de prix du 2026-12-08 : 2291
Doublons (même produit Cardmarket sur plusieurs cartes) : 0 

## Sets
| Code | Nom | Sortie | Origine | Cartes |
|---|---|---|---|---|
| JDG | Riftbound Judge Promotional Cards | 2025-12-01 | rifthunt | 4 |
| KDA | Riftbound x K/DA: Couture Collection | 2026-11-11 | rifthunt | 5 |
| OPP | Riftbound Organized Play Promotional Cards | 2025-10-31 | rifthunt | 180 |
| PR | Riftbound Promotional Cards | 2025-10-31 | rifthunt | 11 |
| RWB | Riftbound Worlds Bundle 2025 | 2025-10-28 | rifthunt | 4 |
| SGN | Secret Garden | 2025-07-30 | rifthunt | 3 |
| OGN | Origins | 2025-10-31 | riot | 359 |
| OGS | Proving Grounds | 2025-10-31 | riot | 24 |
| RAD | Radiance | 2026-10-23 | riot | 252 |
| SFD | Armes spirituelles | 2026-02-13 | riot | 306 |
| UNL | Déchaînement | 2026-05-08 | riot | 312 |
| VEN | Vendetta | 2026-07-31 | riot | 249 |

## Variantes
| Origine | Variante | Cartes |
|---|---|---|
| rifthunt | alt_art | 71 |
| rifthunt | normale | 203 |
| rifthunt | signee | 15 |
| rifthunt | speciale | 11 |
| riot | alt_art | 126 |
| riot | normale | 1118 |
| riot | overnumbered | 109 |
| riot | signee | 45 |
| riot | speciale | 11 |

### Règle Riot (identifiant) comparée à la variante RiftHunt
| Règle Riot | RiftHunt | Cartes |
|---|---|---|
| alt_art | alt_art | 126 |
| complement | domaine | 11 | ⚠
| complement | type | 15 | ⚠
| normale | normale | 1117 |
| overnumbered | normale | 1 | ⚠
| overnumbered | overnumbered | 107 |
| overnumbered | speciale | 1 | ⚠
| remplacement | domaine | 5 | ⚠
| signee | signee | 45 |
| speciale | speciale | 11 |

## Contrôles
- cartes sans identifiant Cardmarket : 42 (unl-t04, ogn-189-000, opp-201-221, opp-197-221, opp-185-221, opp-199-221, opp-205-221, opp-195-221, opp-193-221, opp-183-221)
- cartes avec prix € : 1661 ; avec prix $ : 1658
- identifiants RiftHunt en double (gardé : celui qui a un id Cardmarket) : 24 (opp-269-298, opp-263-298, opp-267-298, opp-265-298, opp-261-298, opp-259-298, opp-255-298, opp-257-298)
- champs vides (Riot / RiftHunt) :
  - name_en : 0 / 0
  - card_types : 0 / 0
  - super_types : 951 / 162
  - domains : 0 / 0
  - rarity : 0 / 0
  - text_en : 33 / 69
  - image_url : 0 / 0
  - energy : 264 / 136
- valeurs card_types : rifthunt:battlefield 4, rifthunt:gear 20, rifthunt:legend 53, rifthunt:rune 66, rifthunt:spell 22, rifthunt:unit 135, riot:battlefield 77, riot:gear 136, riot:legend 145, riot:rune 30, riot:spell 272, riot:unit 749
- valeurs super_types : rifthunt:basic 66, rifthunt:champion 55, rifthunt:signature 4, rifthunt:token 13, riot:basic 30, riot:champion 354, riot:signature 60, riot:token 14
- valeurs domains : rifthunt:body 57, rifthunt:calm 60, rifthunt:chaos 57, rifthunt:colorless 17, rifthunt:fury 51, rifthunt:mind 58, rifthunt:order 57, riot:body 255, riot:calm 253, riot:chaos 251, riot:colorless 90, riot:fury 252, riot:mind 255, riot:order 258
- valeurs rarity : rifthunt:common 42, rifthunt:epic 1, rifthunt:promo 197, rifthunt:rare 10, rifthunt:showcase 44, rifthunt:uncommon 6, riot:common 332, riot:epic 180, riot:rare 303, riot:showcase 290, riot:uncommon 304

## Exemples de lignes `cards` (sans la colonne source)
```json
{"id": "unl-131-219", "set_code": "UNL", "collector_number": 131, "public_code": "UNL-131/219", "name_en": "Abandon", "subtitle": null, "card_types": ["spell"], "super_types": [], "domains": ["chaos"], "energy": 2, "power": null, "might": null, "rarity": "uncommon", "text_en": "<p>[Reaction] (Play any time, even before spells and abilities resolve.)<br />Counter a spell. Return it to its owner's hand instead of putting it in their trash.<br />[Predict]. (Look at the top card of your Main Deck. You may recycle it.)</p>", "image_url": "https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/89929cfa4417c99576477793529c6808af145919-744x1039.png?accountingTag=RB", "tags": [], "variant": "normale", "cardmarket_id": 884113, "origine": "riot", "finishes": ["normale", "foil"]}
```
```json
{"id": "unl-205-219", "set_code": "UNL", "collector_number": 205, "public_code": "UNL-205/219", "name_en": "Abandoned Hall", "subtitle": null, "card_types": ["battlefield"], "super_types": [], "domains": ["colorless"], "energy": null, "power": null, "might": null, "rarity": "uncommon", "text_en": "<p>When a player plays a spell, they may give a unit they control here +1 :rb_might: this turn.</p>", "image_url": "https://cmsassets.rgpub.io/sanity/images/dsfx7636/game_data_live/7447b04d1e78192509e89e5ff3556368ea5c471a-1039x744.png?accountingTag=RB", "tags": [], "variant": "normale", "cardmarket_id": 884197, "origine": "riot", "finishes": ["normale", "foil"]}
```
```json
{"id": "pr-066-298", "set_code": "PR", "collector_number": 66, "public_code": "PR-066-298", "name_en": "Ahri, Alluring (Launch Exclusive)", "subtitle": null, "card_types": ["unit"], "super_types": ["champion"], "domains": ["calm"], "energy": 5, "power": 1, "might": 4, "rarity": "promo", "text_en": "<p>When I hold, you score 1 point.</p>", "image_url": "https://tcgplayer-cdn.tcgplayer.com/product/659765_in_1000x1000.jpg", "tags": ["Ahri", "Ionia"], "variant": "normale", "cardmarket_id": 850076, "finishes": ["foil"], "origine": "rifthunt"}
```
```json
{"id": "rad-168-star-167", "set_code": "RAD", "collector_number": 168, "public_code": "RAD-168*-167", "name_en": "Ekko, Boy Who Shattered Time (Signature)", "subtitle": null, "card_types": ["legend"], "super_types": [], "domains": ["fury", "mind"], "energy": null, "power": null, "might": null, "rarity": "showcase", "text_en": "<p>[Empower] —  :rb_energy_1:, :rb_exhaust:<br />Disempower me, :rb_exhaust:: Reduce the cost of the next unit you play this turn by :rb_energy_2::rb_rune_rainbow: and give it &quot;Kill me at end of turn.&quot;</p>", "image_url": "https://rifthunt.com/img/cards/rad-168-star.webp", "tags": ["Ekko"], "variant": "signee", "cardmarket_id": 917486, "finishes": ["foil"], "origine": "rifthunt"}
```
```json
{"id": "opp-197b-298", "set_code": "OPP", "collector_number": 197, "public_code": "OPP-197B-298", "name_en": "Teemo, Scout (GG EZ)", "subtitle": null, "card_types": ["unit"], "super_types": ["champion"], "domains": ["chaos"], "energy": 2, "power": null, "might": 1, "rarity": "promo", "text_en": "<p>[Hidden] (Hide now for :rb_rune_rainbow: to react with later for :rb_energy_0:.)<br />When you play me, give me +3 :rb_might: this turn.</p>", "image_url": "https://tcgplayer-cdn.tcgplayer.com/product/662898_in_1000x1000.jpg", "tags": ["Yordle", "Teemo", "Bandle City"], "variant": "alt_art", "cardmarket_id": 856102, "finishes": ["foil"], "origine": "rifthunt"}
```

## Entrée RiftHunt brute (extrait, pour vérifier la lecture des champs)
```json
{"id": "tcg:659765", "printing_id": "024f91e7-5105-4021-b6f0-282774f075ea", "oracle_id": "bd9f43a5-97e2-4dd6-9926-c7009f3bacc4", "oracleId": "bd9f43a5-97e2-4dd6-9926-c7009f3bacc4", "variant": null, "riftboundId": "pr-066-298", "name": "Ahri, Alluring (Launch Exclusive)", "cleanName": "Ahri, Alluring", "num": 66, "energy": 5, "might": 4, "power": 1, "type": "Unit", "supertype": "Champion", "rarity": "Promo", "domains": ["Calm"], "set": "PR", "setName": "Riftbound Promotional Cards", "tags": ["Ahri", "Ionia"], "artist": "League Splash Team", "tcgId": "659765", "imgUrl": "https://tcgplayer-cdn.tcgplayer.com/product/659765_in_1000x1000.jpg", "img": null, "orientation": "portrait", "alt": false, "sig": false, "over": false, "finishes": ["foil"], "cardmarketId": "850076", "cardmarketUrl": null, "imgHash": "c596dbfc2cdd"}
```

## Exemples de lignes `prices`
- `{"card_id": "unl-131-219", "finish": "normale", "price_date": "2026-12-08", "trend_eur": 0.49, "cardmarket_url": "https://www.cardmarket.com/en/Riftbound/Products/Singles/Unleashed/Abandon", "tcg_usd": 0.39}`
- `{"card_id": "unl-131-219", "finish": "foil", "price_date": "2026-12-08", "trend_eur": 2.05, "cardmarket_url": "https://www.cardmarket.com/en/Riftbound/Products/Singles/Unleashed/Abandon", "tcg_usd": 2.4}`
- `{"card_id": "unl-205-219", "finish": "normale", "price_date": "2026-12-08", "trend_eur": 0.14, "cardmarket_url": "https://www.cardmarket.com/en/Riftbound/Products/Singles/Unleashed/Abandoned-Hall", "tcg_usd": 0.11}`

Flux Riot : 8 entrée(s) annoncée(s) mais non reçues (pages de 100).
