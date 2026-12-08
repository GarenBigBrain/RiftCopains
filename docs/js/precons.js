// Rift+ — decks de champions officiels (produits préconstruits de Riot), affichés dans Decks > Decks officiels.
// Demande de Bastien (2026-12-08) : decks de champions sortis seulement (ni Proving Grounds, ni coffret Showdown).
// Listes relevées le 2026-12-08 :
//  * Spiritforged (Rumble, Fiora) : article officiel playriftbound.com « Spiritforged Precons: Fiora & Rumble »,
//    numéros recoupés avec riftmana.com ;
//  * Unleashed (Vi, Vex) : article officiel « Vi & Vex Champion Decks » (noms), numéros relevés sur riftmana.com ;
//  * Origins (Jinx, Lee Sin, Viktor) : riftmana.com (pas de liste officielle trouvée).
// Champion choisi : celui que propose riftmana.com (Riot ne le fixe pas dans ses articles).
// Format : « quantité x CODE-numéro », version normale de la galerie officielle. Jetons du produit non repris.
// Chaque deck compte 56 cartes : Légende + 39 cartes + Champion choisi + 3 champs de bataille + 12 runes.
// Nouvelle extension : ajouter le deck ici, en fin de liste.
window.RIFT_PRECONS = [
  { id: 'jinx', nom: 'Jinx', extension: 'OGN', sortie: '2025-10-31', champion: 'Jinx, Demolitionist', source: 'riftmana.com',
    liste: '1xOGN-251 1xOGN-289 1xOGN-298 1xOGN-285 3xOGN-169 3xOGN-168 2xOGN-008 3xOGN-003 3xOGN-185 3xOGN-182 1xOGN-036 1xOGN-030 3xOGN-006 2xOGN-165 2xOGN-024 2xOGN-180 3xOGN-019 2xOGN-001 2xOGN-178 3xOGN-002 1xOGN-011 1xOGN-195 6xOGN-007 6xOGN-166' },
  { id: 'lee-sin', nom: 'Lee Sin', extension: 'OGN', sortie: '2025-10-31', champion: 'Lee Sin, Centered', source: 'riftmana.com',
    liste: '1xOGN-257 1xOGN-282 1xOGN-289 1xOGN-280 2xOGN-043 3xOGN-052 3xOGN-136 3xOGN-128 3xOGN-058 1xOGN-060 3xOGN-055 3xOGN-132 2xOGN-053 2xOGN-135 1xOGN-152 3xOGN-147 3xOGN-065 1xOGN-151 2xOGN-125 1xOGN-157 2xOGN-137 2xOGN-142 6xOGN-042 6xOGN-126' },
  { id: 'viktor', nom: 'Viktor', extension: 'OGN', sortie: '2025-10-31', champion: 'Viktor, Innovator', source: 'riftmana.com',
    liste: '1xOGN-265 1xOGN-294 1xOGN-293 1xOGN-275 2xOGN-090 2xOGN-095 3xOGN-209 2xOGN-213 2xOGN-093 3xOGN-216 2xOGN-101 3xOGN-103 2xOGN-206 2xOGN-094 3xOGN-084 3xOGN-222 1xOGN-111 2xOGN-083 3xOGN-208 1xOGN-117 2xOGN-086 1xOGN-118 1xOGN-233 6xOGN-089 6xOGN-214' },
  { id: 'rumble', nom: 'Rumble', extension: 'SFD', sortie: '2026-02-13', champion: 'Rumble, Hotheaded', source: 'playriftbound.com (officiel)',
    liste: '1xSFD-181 1xSFD-212 1xSFD-215 1xSFD-220 2xSFD-021 2xSFD-026 3xSFD-007 3xOGN-016 3xSFD-065 3xSFD-062 3xSFD-069 2xSFD-071 1xSFD-089 2xOGN-083 1xOGN-105 2xSFD-070 2xSFD-066 3xSFD-076 2xOGN-095 3xOGN-024 1xSFD-182 1xSFD-019 1xSFD-022 6xOGN-089 6xOGN-007' },
  { id: 'fiora', nom: 'Fiora', extension: 'SFD', sortie: '2026-02-13', champion: 'Fiora, Peerless', source: 'playriftbound.com (officiel)',
    liste: '1xSFD-205 1xSFD-213 1xSFD-221 1xSFD-218 2xSFD-110 2xSFD-103 2xSFD-156 2xSFD-113 2xSFD-099 2xOGN-136 2xSFD-093 2xSFD-167 2xSFD-157 1xSFD-180 1xSFD-116 2xSFD-097 3xSFD-107 2xOGN-229 1xSFD-206 2xSFD-106 3xSFD-161 3xSFD-108 1xSFD-172 3xSFD-095 6xOGN-214 6xOGN-126' },
  { id: 'vex', nom: 'Vex', extension: 'UNL', sortie: '2026-05-08', champion: 'Vex, Apathetic', source: 'playriftbound.com (officiel) et riftmana.com',
    liste: '1xUNL-193 1xUNL-207 1xUNL-213 1xUNL-214 1xUNL-150 1xSFD-146 2xUNL-055 2xUNL-134 1xUNL-136 2xUNL-039 2xUNL-031 2xUNL-036 2xUNL-127 2xUNL-038 3xUNL-040 1xUNL-141 2xUNL-041 3xUNL-042 1xUNL-043 2xUNL-048 1xUNL-052 1xUNL-194 2xUNL-047 2xUNL-133 2xUNL-034 1xUNL-035 1xUNL-126 1xUNL-050 6xOGN-042 6xOGN-166' },
  { id: 'vi', nom: 'Vi', extension: 'UNL', sortie: '2026-05-08', champion: 'Vi, Destructive', source: 'playriftbound.com (officiel) et riftmana.com',
    liste: '1xUNL-187 1xUNL-217 1xUNL-215 1xUNL-218 1xOGN-036 1xUNL-030 2xUNL-176 2xUNL-010 2xSFD-009 3xUNL-002 1xUNL-175 2xUNL-161 1xUNL-009 1xUNL-159 2xUNL-153 2xUNL-156 2xUNL-154 2xUNL-006 1xUNL-188 2xUNL-015 2xUNL-017 1xUNL-024 2xUNL-163 1xUNL-001 2xUNL-012 1xUNL-026 2xUNL-008 2xUNL-018 6xOGN-214 6xOGN-007' },
];
