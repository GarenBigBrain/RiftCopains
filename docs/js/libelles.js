// Rift+ — libellés français des identifiants de la base.
// Types et raretés : libellés du flux officiel Riot en locale fr_FR
// (rapports/reconnaissance.md). Le flux laisse les domaines en anglais :
// noms français ci-dessous proposés par Claude (à confirmer).
window.LIB = {
  domaines: [
    // id base, libellé, variable de couleur (rift-tokens.css), icône du prototype V8
    { id: 'fury',  nom: 'Fureur', couleur: '--dom-rouge',  icone: '<path d="M13 2c1 6-4 7-4 11 0 2 2 3 3 3-1-4 3-5 3-8 3 3 5 5 5 8a8 8 0 0 1-16 0c0-5 4-8 9-14Z"/>' },
    { id: 'calm',  nom: 'Calme',  couleur: '--dom-vert',   icone: '<path d="M20 4C8 3 3 9 5 15s10 7 15-11ZM4 20 15 9"/>' },
    { id: 'mind',  nom: 'Esprit', couleur: '--dom-bleu',   icone: '<path d="M12 3C10 8 5 12 5 16a7 7 0 0 0 14 0c0-4-5-8-7-13Z"/>' },
    { id: 'body',  nom: 'Corps',  couleur: '--dom-orange', icone: '<path d="m13 2-9 12h7l-1 8 10-13h-7z"/>' },
    { id: 'chaos', nom: 'Chaos',  couleur: '--dom-violet', icone: '<path d="m12 3 7 9-7 9-7-9 7-9Zm0 0v18"/>' },
    { id: 'order', nom: 'Ordre',  couleur: '--dom-jaune',  icone: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>' },
    { id: 'colorless', nom: 'Sans couleur', couleur: '--muted', icone: '<circle cx="12" cy="12" r="7"/>' },
  ],
  types: { legend: 'Légende', unit: 'Unité', spell: 'Sort', gear: 'Équipement', rune: 'Rune', battlefield: 'Champ de bataille' },
  ordreTypes: ['legend', 'unit', 'spell', 'gear', 'rune', 'battlefield'],
  superTypes: { champion: 'Champion', signature: 'Signature', basic: 'Basique', token: 'Jeton' },
  raretes: { common: 'Commun', uncommon: 'Peu commun', rare: 'Rare', epic: 'Épique', showcase: 'Showcase', promo: 'Promo' },
  ordreRaretes: ['common', 'uncommon', 'rare', 'epic', 'showcase', 'promo'],
  variantes: { normale: 'Normale', alt_art: 'Illustration alternative', overnumbered: 'Overnumbered', signee: 'Signée', speciale: 'Spéciale' },
  ordreVariantes: ['normale', 'alt_art', 'overnumbered', 'signee', 'speciale'],
  finitions: { normale: 'Normale', foil: 'Foil' },
};
