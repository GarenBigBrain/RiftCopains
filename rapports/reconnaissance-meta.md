# Reconnaissance TopDeck.gg — phase 8

Exécuté le 2026-12-06 19:35 UTC par GitHub Actions. Lecture seule.

## 1. Tournois à venir (GET /v2/tournaments?game=Riftbound)

- statut HTTP : 200
- found : 100 ; reçus : 50
- clés : tid 50, name 50, game 50, format 50, startDate 50, endDate 50, location 50, headerImage 50, registeredCount 50, capacity 50, repeats 50
- formats : {'Constructed': 44, 'Free-for-All': 5, '2v2': 1}
- online : {'None': 50}
- exemple : `{"tid": "sunday-skirmish-2026-12-06", "name": "Nexus Night Sunday", "game": "Riftbound", "format": "Constructed", "startDate": 1796587200, "endDate": null, "location": {"name": "6363 Dallas Pkwy #109, Frisco, TX 75034, USA", "city": "Frisco", "state": "Texas", "country": "United States", "lat": 33.12961, "lng": -96.825561}, "headerImage": null, "registeredCount": 0, "capacity": 20, "repeats": "weekly"}`
- exemple : `{"tid": "nexus-night-0411-2026-12-09", "name": "Nexus Night 04/11", "game": "Riftbound", "format": "Constructed", "startDate": 1796837400, "endDate": null, "location": {"name": "DualCollect, Ctra. de Cardona, 47, 08241 Manresa, Barcelona, Spain", "city": "Manresa", "state": "Catalunya", "country": "Spain", "lat": 41.725645, "lng": 1.820244}, "headerImage": null, "registeredCount": 0, "capacity": null, "repeats": "weekly"}`
- exemple : `{"tid": "merc-x-vegas-inferno-x-riftbaddies-nexus-night-valhallan", "name": "MERC x Vegas Inferno x Riftbaddies Nexus Night @ Valhallan Esports", "game": "Riftbound", "format": "Constructed", "startDate": 1796877000, "endDate": null, "location": {"name": "500 E Windmill Ln ste 100, Las Vegas, NV 89123, USA", "city": "Las Vegas", "state": "Nevada", "country": "United States", "lat": 36.042877, "lng": -115.152262}, "headerImage": "https://imagedelivery.net/kN_u_RUfFF6xsGMKYWhO1g/8e86160e-5258-461c-188e-4352c5033600/public", "registeredCount": 11, "capacity": 40, "repeats": "none"}`

## 2. Tournois terminés (POST /v2/tournaments, last = 90, participantMin = 8)

| Format demandé | HTTP | Tournois | Remarque |
|---|---|---|---|
| Constructed | 200 | 178 | |
| 2v2 | 200 | 3 | |
| Free-for-All | 200 | 0 | |
| Free for All | 200 | 0 | |
| FFA | 200 | 0 | |
| Multiplayer | 200 | 0 | |

## 3. Forme d'un tournoi terminé

- tournois distincts : 181
- clés : TID 181, tournamentName 181, swissNum 181, startDate 181, game 181, format 181, topCut 181, eventData 181, standings 181, isTeamEvent 3, teamSize 3, sharedTeamGame 3
- clés de `eventData` : headerImage 121, address 66, lat 51, lng 51, city 51, state 51, country 49
- exemples `eventData` : `{"lat": 45.063528, "lng": 9.259773, "city": "Broni", "state": "Lombardia", "country": "Italy", "headerImage": "https://imagedelivery.net/kN_u_RUfFF6xsGMKYWhO1g/5823b8c2-c11c-4c8b-05a1-a83064e6ca00/public", "address": "Fire & Dice - Cards and Games, V` ; `{}` ; `{}` ; `{"headerImage": ""}` ; `{"headerImage": ""}`
- participants (min / max) : 0 / 0
- exemple (classement abrégé) : `{"TID": "nexus-night-2026-12-04", "tournamentName": "Nexus Night", "swissNum": 3, "startDate": 1796414400, "game": "Riftbound", "format": "Constructed", "topCut": 0, "eventData": {"lat": 45.063528, "lng": 9.259773, "city": "Broni", "state": "Lombardia", "country": "Italy", "headerImage": "https://imagedelivery.net/kN_u_RUfFF6xsGMKYWhO1g/5823b8c2-c11c-4c8b-05a1-a83064e6ca00/public", "address": "Fire & Dice - Cards and Games, Via Enzo Togni, 38, 27043 Broni PV, Italia"}, "standings": "[20 lignes]"}`

## 4. Classements et decklists

- lignes de classement : 5832 ; clés : name 5832, id 5832, decklist 5832, deckObj 5832, wins 5832, draws 5832, losses 5832, winRate 5832, leader 3940, players 39
- avec `decklist` : 3940 ; avec `deckObj` : 3940
- tournois avec au moins une decklist : 45 / 181
- forme de `decklist` : {'texte': 3940}
- `leader` renseigné : 3940 ; valeurs les plus fréquentes : [('"Riven, The Exile"', 264), ('"Kennen, Heart of the Tempest"', 263), ('"Rengar, Pridestalker"', 203), ('"Vex, Gloomist"', 195), ('"Kai\'Sa, Daughter of the Void"', 191), ('"LeBlanc, Deceiver"', 190), ('"Irelia, Blade Dancer"', 164), ('"Akali, Rogue Assassin"', 144), ('"Evelynn, Agony\'s Embrace"', 128), ('"Lillia, Bashful Bloom"', 124), ('"Master Yi, Wuju Bladesman"', 121), ('"Jayce, Defender of Tomorrow"', 120)]
- exemple de `decklist` :
```
~~Legend~~\n1 Rengar, Pridestalker\n\n~~Champion~~\n1 Rengar, Trophy Hunter\n\n~~Runes~~\n8 Body Rune\n4 Fury Rune\n\n~~Battlefields~~\n1 Hunters\' Circle\n1 Seat of Power\n1 Sunken Temple\n\n~~Mainboard~~\n3 Elnuk Herd\n2 Ferrous Forerunner\n3 First Mate\n3 Grim Apothecary\n3 Inferna\n3 Irresistible Faefolk\n3 Kai\'Sa, Survivor\n3 Kinkou Initiate\n1 Nidalee, Cat Form\n3 Noxus Hopeful\n3 Pit Rookie\n3 Punch First\n2 Rampage\n2 Sabotage\n2 Thrill of the Hunt\n\n~~Sideboard~~\n2 Decree of Strength\n1 Ferrous Forerunner\n1 Rampage\n1 Repulse\n1 Sabotage\n3 Stalwart Goatherd\n1 Unyielding Spirit\n
```
- exemple de `decklist` :
```
~~Legend~~\n1 Irelia, Blade Dancer\n\n~~Champion~~\n1 Irelia, Fervent\n\n~~Runes~~\n6 Calm Rune\n6 Chaos Rune\n\n~~Battlefields~~\n1 Abandoned Hall\n1 Sunken Temple\n1 Targon\'s Peak\n\n~~Mainboard~~\n2 Battle Preparations\n3 Boots of Swiftness\n1 Charm\n3 Defiant Dance\n3 Defy\n3 Discipline\n1 Edge of Night\n1 En Garde\n3 Guardian Angel\n1 Gust\n2 Orianna, Exquisite\n3 Reckless Innovator\n2 Ride the Wind\n3 Scuttle Crab\n1 Star-Crossed\n2 The Good Stuff\n3 Tideturner\n1 Twilight Shroud\n1 Vex, Apathetic\n\n~~Sideboard~~\n2 Adaptatron\n1 Akali, Silent\n2 Decree of Focus\n1 Gust\n1 Hush\n1 Not So Fast\n1 Star-Crossed\n1 Vex, Apathetic\n
```
- exemple de `deckObj` : `{"Legend": {"Rengar, Pridestalker": {"id": "UNL-183", "count": 1}}, "Champion": {"Rengar, Trophy Hunter": {"id": "UNL-120", "count": 1}}, "Runes": {"Body Rune": {"id": "OGN-126", "count": 8}, "Fury Rune": {"id": "OGN-007", "count": 4}}, "Battlefields": {"Hunters' Circle": {"id": "RAD-163", "count": 1}, "Seat of Power": {"id": "SFD-217", "count": 1}, "Sunken Temple": {"id": "SFD-218", "count": 1}}, "Mainboard": {"Elnuk Herd": {"id": "RAD-081", "count": 3}, "Ferrous Forerunner": {"id": "SFD-021", "count": 2}, "First Mate": {"id": "OGN-132", "count": 3}, "Grim Apothecary": {"id": "UNL-021", "count": 3}, "Inferna": {"id": "UNL-002", "count": 3}, "Irresistible Faefolk": {"id": "UNL-112", "count": 3}, "Kai'Sa, Survivor": {"id": "OGN-039", "count": 3}, "Kinkou Initiate": {"id": "UNL-097", "count": 3}, "Nidalee, Cat Form": {"id": "UNL-114", "count": 1}, "Noxus Hopeful": {"id": "OGN-012", "count": 3}, "Pit Rookie": {"id": "OGN-136", "count": 3}, "Punch First": {"id": "SFD-097", "count": 3}, "Rampage": {"id": "VEN-083", "count": 2}, "Sabotage": {"id": "OGN-156", "count": 2}, "Thrill of the Hunt": {"id": "UNL-184", "count": 2}}, "Sideboard": {"Decree of Strength": {"id": "VEN-085", "count": 2}, "Ferrous Forerunner": {"id": "SFD-021", "count": 1}, "Rampage": {"id": "VEN-083", "count": 1}, "Repulse": {"id": "UNL-106", "count": 1}, "Sabotage": {"id": "OGN-156", "count": 1}, "Stalwart Goatherd": {"id": "RAD-083", "count": 3}, "Unyielding Spirit": {"id": "OGN-145", "count": 1}}, "metadata": `
- exemple de `deckObj` : `{"Legend": {"Irelia, Blade Dancer": {"id": "SFD-195", "count": 1}}, "Champion": {"Irelia, Fervent": {"id": "SFD-057", "count": 1}}, "Runes": {"Calm Rune": {"id": "OGN-042", "count": 6}, "Chaos Rune": {"id": "OGN-166", "count": 6}}, "Battlefields": {"Abandoned Hall": {"id": "UNL-205", "count": 1}, "Sunken Temple": {"id": "SFD-218", "count": 1}, "Targon's Peak": {"id": "OGN-289", "count": 1}}, "Mainboard": {"Battle Preparations": {"id": "RAD-032", "count": 2}, "Boots of Swiftness": {"id": "SFD-133", "count": 3}, "Charm": {"id": "OGN-043", "count": 1}, "Defiant Dance": {"id": "SFD-196", "count": 3}, "Defy": {"id": "OGN-045", "count": 3}, "Discipline": {"id": "OGN-058", "count": 3}, "Edge of Night": {"id": "SFD-139", "count": 1}, "En Garde": {"id": "OGN-046", "count": 1}, "Guardian Angel": {"id": "SFD-051", "count": 3}, "Gust": {"id": "OGN-169", "count": 1}, "Orianna, Exquisite": {"id": "RAD-042", "count": 2}, "Reckless Innovator": {"id": "RAD-105", "count": 3}, "Ride the Wind": {"id": "OGN-173", "count": 2}, "Scuttle Crab": {"id": "UNL-053", "count": 3}, "Star-Crossed": {"id": "UNL-128", "count": 1}, "The Good Stuff": {"id": "RAD-106", "count": 2}, "Tideturner": {"id": "OGN-199", "count": 3}, "Twilight Shroud": {"id": "VEN-031", "count": 1}, "Vex, Apathetic": {"id": "UNL-150", "count": 1}}, "Sideboard": {"Adaptatron": {"id": "OGN-056", "count": 2}, "Akali, Silent": {"id": "VEN-038", "count": 1}, "Decree of Focus": {"id": "VEN-040", "count": 2}, "Gust": {"id": "OGN-169", "count":`
- sections de `deckObj` : {'Legend': 3940, 'Champion': 3940, 'Runes': 3940, 'Battlefields': 3940, 'Mainboard': 3940, 'Sideboard': 3920, 'metadata': 3940, 'Additional Legends': 5}

## 5. Détail d'un tournoi

- GET /v2/tournaments/budapest-showdown-lunar-revel-challenge-standard/info : HTTP 200 : `{"tid": "budapest-showdown-lunar-revel-challenge-standard", "name": "Budapest Showdown - Lunar Revel Challenge - Standard", "game": "Riftbound", "format": "Constructed", "startDate": 1795941600, "endDate": 1796112976, "status": "Complete", "location": {"name": "World Mall, Budapest, Szentmihályi út 167-169, 1152 Magyarország", "city": "Budapest", "state": null, "country": "Hungary", "lat": 47.549118, "lng": 19.147796}, "headerImage": "https://imagedelivery.net/kN_u_RUfFF6xsGMKYWhO1g/c06d97ed-3186-40f1-c362-4301a61bc900/public"}`
