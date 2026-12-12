// Rift+ — decks de champions officiels (produits préconstruits de Riot), affichés dans Decks > Decks officiels.
// Demande de Bastien (2026-12-08) : decks de champions sortis seulement (pas Proving Grounds).
// Ajout demandé par Bastien (2026-12-12) : les decks des coffrets Showdown (produit: 'showdown', coffret: identifiant
// commun aux deux decks d'un même coffret).
// Coffrets Showdown, listes relevées le 2026-12-12 sur riftmana.com (numéros), recoupées avec les articles officiels
// « The Vendetta Overview » et « The Radiance Overview » de playriftbound.com :
//  * Zed : l'article officiel (aperçu) nomme « Shadowcloaked Assassin » la carte VEN-096, nom définitif Shadowblade Lurker ;
//  * Evelynn : l'article officiel donne 1 In Control et 2 Entrancing ; riftmana.com, corrigé après la sortie sur signalement
//    d'un acheteur, et la critique de TechRaptor donnent 2 In Control (RAD-109) et 1 Entrancing (UNL-141) : version retenue.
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
  { id: 'showdown-zed', nom: 'Zed', produit: 'showdown', coffret: 'zed-shen', coffretNom: 'Zed vs Shen', extension: 'VEN', sortie: '2026-07-31', champion: 'Zed, From the Shadows', source: 'riftmana.com, recoupé avec playriftbound.com (officiel)',
    liste: '1xVEN-143 1xOGN-298 1xVEN-165 1xVEN-166 1xVEN-023 2xVEN-112 2xVEN-101 3xVEN-007 2xVEN-014 3xVEN-095 1xVEN-144 2xVEN-105 2xOGN-185 1xVEN-102 3xVEN-008 1xVEN-020 2xVEN-012 1xVEN-106 3xVEN-002 3xVEN-093 1xVEN-110 3xVEN-013 3xVEN-096 1xVEN-017 6xOGN-166 6xOGN-007' },
  { id: 'showdown-shen', nom: 'Shen', produit: 'showdown', coffret: 'zed-shen', coffretNom: 'Zed vs Shen', extension: 'VEN', sortie: '2026-07-31', champion: 'Shen, Kinkou', source: 'riftmana.com, recoupé avec playriftbound.com (officiel)',
    liste: '1xVEN-147 1xOGN-280 1xVEN-159 1xVEN-166 1xOGN-241 2xVEN-042 1xVEN-138 1xVEN-043 1xVEN-031 2xOGN-043 3xVEN-117 2xOGN-058 2xVEN-027 3xVEN-028 2xVEN-128 1xVEN-126 1xVEN-127 1xVEN-034 1xVEN-148 1xVEN-116 1xVEN-135 2xUNL-156 2xVEN-030 2xVEN-123 2xVEN-026 2xVEN-129 2xVEN-033 2xVEN-119 6xOGN-042 6xOGN-214' },
  { id: 'showdown-evelynn', nom: 'Evelynn', produit: 'showdown', coffret: 'evelynn-seraphine', coffretNom: 'Evelynn vs Seraphine', extension: 'RAD', sortie: '2026-10-23', champion: 'Evelynn, Entrancing', source: 'riftmana.com, recoupé avec playriftbound.com (officiel ; écart sur les exemplaires d\'Evelynn, In Control et Entrancing)',
    liste: '1xRAD-153 1xRAD-157 1xRAD-165 1xOGN-278 2xRAD-109 1xUNL-141 1xRAD-090 1xRAD-108 2xRAD-100 1xRAD-154 3xRAD-097 2xRAD-098 3xRAD-076 2xSFD-121 1xRAD-102 2xRAD-103 2xRAD-070 2xOGN-135 2xRAD-105 2xRAD-099 1xRAD-106 2xVEN-106 2xRAD-095 1xRAD-086 1xRAD-104 2xRAD-081 2xRAD-077 6xOGN-126 6xOGN-166' },
  { id: 'showdown-seraphine', nom: 'Seraphine', produit: 'showdown', coffret: 'evelynn-seraphine', coffretNom: 'Evelynn vs Seraphine', extension: 'RAD', sortie: '2026-10-23', champion: 'Seraphine, Inspiring', source: 'riftmana.com, recoupé avec playriftbound.com (officiel)',
    liste: '1xRAD-151 1xRAD-159 1xRAD-166 1xUNL-218 2xRAD-065 1xRAD-138 3xRAD-116 2xRAD-120 3xRAD-053 1xRAD-124 1xRAD-152 2xOGN-211 2xRAD-047 1xRAD-117 2xRAD-048 2xRAD-119 2xRAD-049 2xRAD-057 2xRAD-128 1xRAD-118 2xRAD-127 1xRAD-132 1xRAD-125 1xUNL-066 2xRAD-134 1xRAD-060 1xRAD-122 2xRAD-059 6xOGN-089 6xOGN-214' },
];
