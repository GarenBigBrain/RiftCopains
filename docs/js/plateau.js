// Rift+ — plateau de jeu en ligne. Étape 2 (2026-12-12) : le plateau ; étape A (2026-12-13) : affichage V2.
// Affichage V2 (cahier des charges validé le 2026-12-12, 23 h 45, d'après le visuel ChatGPT de Bastien) : plein écran 16:9 sans
// défilement, dégradés, main adverse en haut, base adverse / champ 1 / champ 2 / sa base au centre, sa main en éventail ;
// colonne gauche : score adverse, runes adverses, suivi du tour, son bloc joueur ; colonne droite : icônes, bloc adverse,
// Chaîne, « Passer le tour », ses runes, son score. Runes en compteurs par domaine, score de 0 à 8.
// Choix de Bastien pour l'étape A (2026-12-13) : score, tours, chaîne et runes en affichage seul (le moteur les tiendra) ;
// piocher, canaliser, redresser deviendront automatiques avec le moteur. D'ici là, les gestes de l'étape 2 restent
// disponibles (clic sur les piles, menus, bouton « … » du bloc joueur).
// Choix de Bastien : disposition classique (adversaire en haut, les 2 champs de bataille au milieu, ta main en bas) ;
// glisser-déposer pour déplacer, clic = épuiser / redresser, clic droit = menu ; chacun ne touche que ses cartes ;
// pioche, canalisation, cartes face cachée, équipements attachés, voir le dessus du deck, révéler une carte de la main.
// Étape B (2026-12-13) : moteur de règles 1 (supabase/migration_plateau_moteur.sql, Core Rules du 9 octobre 2026) :
// main de 4 et mulligan, tours et phases automatiques (Réveil, Début, Canalisation, Pioche, Action, Fin), contrôle des
// champs de bataille et points (tenue, conquête, dernier point, Burn Out), victoire, journal et historique.
// Choix de Bastien (2026-12-13) : contrôle automatique (unités seules sur un champ), gestes manuels libres hors de son
// tour jusqu'à l'étape D, deux listes (journal des événements, historique des gestes), score corrigé de ±1 avec « Forcer ».
// Moteur dans la page : une action contraire aux règles est refusée avec sa raison et un bouton « Forcer » (notée au journal).
// Étape C (2026-12-13) : jouer une carte (supabase/migration_plateau_jouer.sql, règles 131, 143.4, 149, 155-167, 349-357).
// Choix de Bastien : paiement proposé automatiquement, modifiable avant de valider (épuiser = +1 énergie, recycler =
// +1 puissance du domaine de la rune ; surplus en réserve) ; sorts posés dans le panneau Chaîne, « Résolu » par leur
// auteur une fois l'effet appliqué à la main ; cibles désignées par clic, surlignées et notées au journal.
// Étape D (2026-12-13) : déplacements, affrontements, combats, chaîne et priorité (supabase/migration_plateau_combat.sql,
// règles 144, 308-348, 418-473). Choix de Bastien : priorité stricte (bouton « Passer » ; quand les deux joueurs ont passé,
// l'auteur du sort applique l'effet puis clique « Résolu ») ; dégâts du combat répartis par une proposition modifiable
// (attaquant puis défenseur) ; gestes « Puissance ±1 (ce tour) » et « Dégâts ±1 » ; gestes manuels toujours libres.
// Déplacement standard : glisser une unité prête de la base vers un champ (ou l'inverse) ; Ctrl + clic choisit plusieurs unités.
// Étape E1 (2026-12-13) : mots-clés de combat et de placement (supabase/migration_plateau_motscles.sql, règles 805-831) :
// Assault, Shield, Tank, Backline, Disarm, Ganking, Deflect, Accelerate, Weaponmaster, Quick-Draw, Equip, Ambush, Deploy,
// Hidden, Temporary. Mots-clés lus par la base (« kw » de partie_etat). Choix de Bastien : coûts optionnels (Accelerate,
// Weaponmaster) proposés par une case décochée dans la fenêtre « Jouer » ; mots-clés à texte d'effet à l'étape F.
// Étape E2 (2026-12-13) : Hunt et XP, Vision, Repeat, Flow, Empower (supabase/migration_plateau_motscles2.sql, règles 729-733,
// 817, 820, 823, 827-829). Choix de Bastien : XP corrigée de ±1 librement (clic sur « XP ») ; Vision et Empower posés sur la
// chaîne (capacités, pas des cartes : l'adversaire peut répondre) ; Repeat par une case décochée dans la fenêtre « Jouer » ;
// Flow : « Jouer depuis la défausse (Flow)… » dans le menu d'un sort de sa défausse, banni ensuite.
// L'état vient de la base (partie_etat, supabase/migration_plateau_jeu.sql) ; chaque action passe par une fonction
// de la base, et la page se met à jour quand game_sync.seq change (Supabase Realtime).
(() => {
  const { sb } = window.RIFT;
  const C = window.RIFT.cartes;
  const esc = C.esc;

  let dragId = null;   // carte en cours de glisser
  const P = { g: null, host: null, st: null, players: [], seq: -1, channel: null, menu: null, attach: null, viewer: null, peek: null, busy: 0, loadTimer: null, online: new Set(), abandon: false,
    force: null, log: null, mull: new Set(), passAsk: false, passTimer: null, play: null, sel: new Set(), asg: null, equip: null, kwd: null };
  const PLATEAU = ['base', 'runes', 'champ_bataille', 'legende', 'champion'];
  const ZONE = { main: 'main', base: 'base', runes: 'runes', champ_bataille: 'champ de bataille', champion: 'zone du Champion', defausse: 'défausse', bannissement: 'bannissement', deck: 'deck', deck_runes: 'deck de runes', legende: 'Légende' };

  const me = () => C.uid();
  const card = id => C.S.byId[id];
  const is = (gc, t) => !!card(gc?.card)?.card_types?.includes(t);
  const profile = id => C.S.profiles.find(p => p.id === id);
  const pseudo = id => esc(profile(id)?.pseudo || '?');
  const isPlayer = () => P.players.some(p => p.user_id === me());
  const bottomId = () => isPlayer() ? me() : (P.players.find(p => p.seat === 1)?.user_id);
  const topId = () => P.players.find(p => p.user_id !== bottomId())?.user_id;
  const cards = () => P.st?.cards || [];
  const byId = id => cards().find(c => c.id === id);
  const of = (owner, zone) => cards().filter(c => c.owner === owner && c.zone === zone && !(zone === 'champ_bataille' && c.bf == null)).sort((a, b) => a.pos - b.pos || a.id - b.id);
  // Champs de bataille : même ordre pour tout le monde (celui du joueur 1 à gauche), désignés par leur nom.
  const battlefields = () => cards().filter(c => c.zone === 'champ_bataille' && c.bf == null)
    .sort((x, y) => (P.players.find(p => p.user_id === x.owner)?.seat || 9) - (P.players.find(p => p.user_id === y.owner)?.seat || 9));
  const bfLabel = bf => esc(card(bf.card)?.name_en || 'champ de bataille');
  const player = id => P.players.find(p => p.user_id === id) || {};
  const mine = gc => gc && gc.owner === me() && isPlayer() && P.g?.status === 'en_cours';
  // Moteur (étape B) : tour, phase, joueur actif
  const eng = () => P.st?.game || {};
  const engine = () => !!eng().phase;
  const phase = () => eng().phase;
  const myTurn = () => isPlayer() && eng().turn_player === me();
  const PH = { mulligan: 'Mulligan', reveil: 'Réveil', debut: 'Début', canalisation: 'Canalisation', pioche: 'Pioche', action: 'Action', fin: 'Fin' };
  // Étape C : chaîne, mots-clés, type de carte joué
  const chain = () => cards().filter(c => c.zone === 'chaine').sort((a, b) => a.pos - b.pos || a.id - b.id);
  // Étape E1 : mots-clés lus par la base (partie_kw / partie_kwe) ; nombre (Assault 2 → 2) ou coût { e, p } (Accelerate, Equip)
  const K = gc => gc?.kw || {};
  const kwn = (gc, m) => { const v = K(gc)[m]; return typeof v === 'number' ? v : v ? 1 : 0; };
  const KWLIB = { hunt: 'Hunt', assault: 'Assault', shield: 'Shield', tank: 'Tank', backline: 'Backline', ganking: 'Ganking', deflect: 'Deflect', disarm: 'Disarm', temporary: 'Temporary', deploy: 'Deploy' };
  const KWVAL = ['hunt', 'assault', 'shield', 'deflect', 'disarm'];
  const KWGESTE = ['assault', 'shield', 'tank', 'backline', 'ganking', 'deflect'];
  const kindOf = c => ['unit', 'gear', 'spell'].find(t => c?.card_types?.includes(t)) || null;
  const KIND = { unit: 'Unité', gear: 'Équipement', spell: 'Sort' };
  const PUBLIC = ['base', 'champ_bataille', 'legende', 'champion', 'defausse', 'chaine'];
  // Étape D : priorité, focus, affrontement, combat
  const sdBf = () => eng().sd_bf ?? null;
  const step = () => eng().sd_step || null;
  const resolving = () => eng().resolving ?? null;
  const closed = () => chain().length > 0;
  const nomCarte = gc => gc ? (gc.down && !gc.card ? 'une carte face cachée' : (card(gc.card)?.name_en || '?')) : '?';
  // Étape E2 : capacités sur la chaîne (Vision, Empower) — lignes de game_cards avec « effet », jamais des cartes
  const EFFET = { vision: 'Vision', empower: 'Empower' };
  const nomChaine = gc => gc?.effet ? `${EFFET[gc.effet]} de ${nomCarte(gc)}` : nomCarte(gc);
  // Disarm (étape E1, règle 831) : premier Disarm en attente quand je suis l'attaquant ; cibles = unités adverses du combat
  const disarmFor = () => (isPlayer() && running() && eng().attacker === me() && (eng().disarm || [])[0]) || null;
  const disarmTarget = gc => !!gc && gc.zone === 'champ_bataille' && gc.bf === sdBf() && gc.owner === eng().defender && !gc.down && gc.pw != null;
  // Qui peut agir (jouer, déplacer, passer) : mêmes règles que partie_attente (base) ; null = moi
  function attente() {
    if (!engine() || !running()) return 'Partie lancée avant le moteur de règles.';
    if (phase() === 'mulligan') return 'Mulligan en cours.';
    if (resolving()) { const r = byId(resolving()); return `${nomChaine(r)} se résout : ${pseudo(r?.owner)} applique son effet puis clique « Résolu ».`; }
    if (step() === 'attribution') return 'Répartition des dégâts du combat en cours.';
    if (closed() || sdBf()) return eng().priority === me() ? null : `C'est à ${pseudo(eng().priority)} ${closed() ? 'de répondre ou de passer (priorité)' : 'de jouer ou de passer (focus de l\'affrontement)'}.`;
    if (!myTurn()) return 'Ce n\'est pas ton tour : tu joues quand tu as la priorité (réponse à un sort) ou le focus (affrontement).';
    if (phase() !== 'action') return 'Les actions se font pendant la phase Action.';
    return null;
  }
  const iHave = () => isPlayer() && running() && engine() && !attente();
  // Gestes refusés par le moteur (raison) ; null = permis. Gestes manuels libres (choix de Bastien, étape D).
  function refus(fn) {
    if (!engine() || P.g?.status !== 'en_cours') return null;
    if (phase() === 'mulligan' && fn !== 'partie_mulligan') return 'Mulligan en cours : garde ta main ou remplace des cartes d\'abord.';
    if (fn === 'partie_redresser_tout') return 'Le redressement est automatique au début de ton tour (phase Réveil).';
    if (fn === 'partie_passer_tour' && (chain().length || sdBf())) return sdBf() ? 'Un affrontement est en cours : termine-le (les deux joueurs passent) avant de passer le tour.' : 'Un sort attend sur la chaîne : résous-le (ou retire-le) avant de passer le tour.';
    return null;
  }

  // ---------- Données ----------
  async function load() {
    const id = P.g?.id; if (!id) return;
    const [st, pl] = await Promise.all([
      sb.rpc('partie_etat', { p_game: id }),
      sb.from('game_players').select('*').eq('game_id', id),
    ]);
    if (P.g?.id !== id) return;
    if (st.error) { window.RIFT.toast('Plateau illisible : ' + st.error.message); return; }
    if (pl.error) { window.RIFT.toast('Joueurs illisibles : ' + pl.error.message); return; }
    P.st = st.data; P.seq = st.data.seq; P.players = pl.data;
    if (phase() !== 'mulligan') P.mull.clear();
    for (const id of [...P.sel]) { const x = byId(id); if (!x || !mine(x) || !is(x, 'unit') || !['base', 'champ_bataille'].includes(x.zone)) P.sel.delete(id); }
    if (step() !== 'attribution' || !asgMine()) P.asg = null;
    else if (!P.asg || P.asg.bf !== sdBf()) P.asg = { bf: sdBf(), rep: proposeAsg() };
    render();
  }
  const loadSoon = () => { clearTimeout(P.loadTimer); P.loadTimer = setTimeout(load, 120); };

  function subscribe(id) {
    unsubscribe();
    // Présence « En ligne » : Supabase Realtime (Presence), une clé par compte connecté à la partie.
    const ch = P.channel = sb.channel('rift-plateau-' + id, { config: { presence: { key: me() } } })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_sync', filter: 'game_id=eq.' + id },
        m => { if (!P.busy && (m.new?.seq ?? Infinity) > P.seq) loadSoon(); })
      .on('presence', { event: 'sync' }, () => {
        const on = new Set(Object.keys(ch.presenceState() || {}));
        if ([...on].sort().join() !== [...P.online].sort().join()) { P.online = on; render(); }
      })
      .subscribe(status => {
        if (status !== 'SUBSCRIBED') return;
        loadSoon();                                                         // reprise après une coupure
        Promise.resolve(ch.track({ depuis: new Date().toISOString() })).catch(() => {});
      });
  }
  function unsubscribe() { if (P.channel) { sb.removeChannel(P.channel); P.channel = null; } }

  // Action : changement local immédiat, puis appel à la base ; état relu à la fin (ou en cas d'erreur).
  async function act(fn, args, local, forced = false) {
    closeMenu();
    const why = !forced && refus(fn);
    if (why) { P.force = { why, run: () => act(fn, args, local, true) }; render(); return null; }
    if (local) { local(); render(); }
    P.busy++;
    const { data, error } = await sb.rpc(fn, { p_game: P.g.id, ...args });
    P.busy--;
    if (error) window.RIFT.toast(error.message);
    if (!P.busy) await load();
    return error ? null : (data ?? true);
  }
  const move = (gc, zone, o = {}) => {
    const why = !o.forced && engine() && running() && ['main', 'champion'].includes(gc.zone) && ['base', 'champ_bataille'].includes(zone) && !o.cachee
      && 'Pour jouer une carte, utilise « Jouer… » : son coût est payé avec tes runes. La poser sans payer est une action forcée.';
    if (why) { closeMenu(); P.force = { why, run: () => move(gc, zone, { ...o, forced: true }) }; render(); return null; }
    return moveRaw(gc, zone, o);
  };
  const moveRaw = (gc, zone, o = {}) => act('partie_deplacer',
    { p_card: gc.id, p_zone: zone, p_bf: o.bf ?? null, p_dessous: o.dessous ?? true, p_cachee: !!o.cachee },
    () => {
      const board = ['base', 'champ_bataille'].includes(zone);
      if (zone === 'deck' || zone === 'deck_runes') P.st.cards = P.st.cards.filter(c => c !== gc);
      else Object.assign(gc, { zone, bf: zone === 'champ_bataille' ? o.bf : null, att: null, down: !!o.cachee, rev: false, pos: 1e9,
        exhausted: board || ['runes', 'champion'].includes(zone) ? gc.exhausted : false });
      for (const x of cards().filter(c => c.att === gc.id)) Object.assign(x, board ? { zone, bf: gc.bf } : { zone: 'base', bf: null, att: null });
    });
  const exhaust = gc => act('partie_epuiser', { p_card: gc.id, p_epuise: !gc.exhausted }, () => { gc.exhausted = !gc.exhausted; });

  // ---------- Rendu (affichage V2, étape A) ----------
  const art = (c, cls = '') => `<span class="art ${cls}${c?.image_url ? '' : ' noimg'}">${c?.image_url ? `<img src="${esc(C.thumb(c.image_url))}" data-full="${esc(c.image_url)}" alt="" loading="lazy" draggable="false" onerror="riftImgFallback(this)" onload="riftImgLoaded(this)">` : ''}<span class="pl-name">${esc(c?.name_en || '')}</span></span>`;
  const back = (cls = '') => `<span class="pl-back ${cls}"><b>R+</b></span>`;

  function cardEl(gc, extra = '') {
    const c = card(gc.card), own = mine(gc), hidden = gc.down && !gc.card;
    const cls = ['pl-card', gc.exhausted ? 'ex' : '', gc.down ? 'down' : '', own ? 'own' : '', targeted().has(gc.id) ? 'tgt' : '', P.sel.has(gc.id) ? 'sel' : '', (P.attach || P.equip) && own && is(gc, 'unit') && ['base', 'champ_bataille'].includes(gc.zone) && gc.id !== (P.attach || P.equip) ? 'target' : '',
      disarmFor() && disarmTarget(gc) ? 'target' : ''].join(' ');
    const label = hidden ? 'Carte face cachée' : (c?.name_en || 'Carte');
    // Unité en jeu : Puissance (imprimée + équipements + bonus du tour) et dégâts
    if (gc.pw != null) extra += `<span class="pl-might${gc.mm > 0 ? ' up' : gc.mm < 0 ? ' down' : ''}" title="Puissance ${gc.pw}${gc.mm ? ` (${gc.mm > 0 ? '+' : ''}${gc.mm} ce tour)` : ''}">${gc.pw}</span>`
      + (gc.damage ? `<span class="pl-dmg" title="${gc.damage} dégât${gc.damage > 1 ? 's' : ''}">${gc.damage}</span>` : '');
    // Étape E1 : mots-clés utiles sur le plateau (ceux donnés ce tour en vert)
    const kws = ['base', 'champ_bataille'].includes(gc.zone) && !gc.down ? Object.keys(KWLIB).filter(m => kwn(gc, m)) : [];
    const chips = !kws.length ? '' : `<span class="pl-kws">${kws.map(m => `<i class="${gc.km?.[m] ? 'mod' : ''}">${KWLIB[m]}${KWVAL.includes(m) && kwn(gc, m) > 1 ? ' ' + kwn(gc, m) : ''}</i>`).join('')}</span>`;
    const pret = gc.down && gc.card && K(gc).hidden && (gc.ht ?? 0) < (eng().turn || 0);
    const kwt = kws.length ? ' — ' + kws.map(m => KWLIB[m] + (KWVAL.includes(m) ? ' ' + kwn(gc, m) : '')).join(', ') : '';
    return `<div class="${cls}" data-gc="${gc.id}"${own ? ' draggable="true"' : ''} title="${esc(label)}${gc.exhausted ? ' (épuisée)' : ''}${gc.pw != null ? ` — Puissance ${gc.pw}${gc.damage ? `, ${gc.damage} dégât(s)` : ''}` : ''}${kwt}">
        <div class="pl-turn">${hidden ? back() : art(c)}${gc.down && gc.card ? `<span class="pl-flag${pret ? ' ok' : ''}">${pret ? 'Cachée · jouable' : 'Cachée'}</span>` : ''}${gc.rev ? `<span class="pl-flag">${gc.owner === me() ? 'Montrée' : 'Révélée'}</span>` : ''}${gc.emp ? '<span class="pl-flag ok emp" title="Empowered (règle 827)">Empowered</span>' : ''}${gc.effet ? `<span class="pl-flag eff">${EFFET[gc.effet]}</span>` : ''}${extra}</div>${chips}
      </div>`;
  }
  // Cartes visées : cibles des sorts de la chaîne et de la carte en cours de jeu
  function targeted() { const t = new Set(P.play?.tg || []); for (const x of chain()) for (const i of x.tg || []) t.add(i); return t; }
  // Unité avec ses équipements attachés
  function unitEl(gc) {
    const gears = cards().filter(x => x.att === gc.id);
    const host = mine(gc) && is(gc, 'unit') ? ` data-host="${gc.id}"` : '';
    return `<div class="pl-unit${gears.length ? ' geared' : ''}"${host}>${cardEl(gc)}${gears.map(x => `<div class="pl-gear">${cardEl(x)}</div>`).join('')}</div>`;
  }
  const units = list => list.filter(x => !x.att || !byId(x.att) || byId(x.att).zone !== x.zone).map(unitEl).join('');

  const LIBD = Object.fromEntries((window.LIB?.domaines || []).map(d => [d.id, d]));
  const domColor = d => `var(${LIBD[d]?.couleur || '--muted'})`;
  const ico = (d, cls = '') => `<svg class="pl-ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = {
    journal: '<path d="M5 3h11l3 3v15H5z"/><path d="M9 9h7M9 13h7M9 17h4"/>',
    histo: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 8v4l3 2"/>',
    reglages: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M4.9 4.9 7 7m10 10 2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    quitter: '<path d="M14 4h5v16h-5"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
    couronne: '<path d="m3 8 4 4 5-7 5 7 4-4-2 11H5z"/>',
    chaine: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    passer: '<path d="m5 6 6 6-6 6M12 6l6 6-6 6"/>',
    etoile: '<path d="M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7z"/>',
    defausse: '<rect x="4" y="6" width="11" height="15" rx="2"/><path d="M9 3h9a2 2 0 0 1 2 2v12"/>',
    bannis: '<circle cx="12" cy="12" r="8"/><path d="m6.5 6.5 11 11"/>',
    plus: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  };
  const PHASES = ['Réveil', 'Début', 'Canalisation', 'Pioche', 'Action', 'Fin'];
  const running = () => P.g?.status === 'en_cours';
  const online = id => !!P.online?.has(id);

  // Joueur : pseudo, présence, Légende et Champion dans deux cases côte à côte
  function playerBlock(owner) {
    const own = owner === me() && isPlayer(), drop = own && running() ? ' data-drop="champion"' : '';
    const legend = of(owner, 'legende'), champ = of(owner, 'champion');
    const on = online(owner);
    return `<section class="pl-panel pl-player">
        <div class="pl-player-top"><i class="pl-avatar" style="--d:${esc(profile(owner)?.couleur || 'var(--accent)')}">${pseudo(owner).slice(0, 1).toUpperCase()}</i>
          <div class="pl-player-id"><b>${pseudo(owner)}${own ? ' <small>(toi)</small>' : ''}</b><span class="pl-online${on ? ' on' : ''}"><i></i>${on ? 'En ligne' : 'Hors ligne'}</span></div>
          ${own && running() ? `<button type="button" class="pl-round" data-pl="outils" title="Actions manuelles (en attendant le moteur de règles)">${ico(I.plus)}</button>` : ''}
          ${running() && engine() && eng().turn_player === owner && phase() !== 'mulligan' ? `<span class="pl-tag turn" title="Joueur actif">${own ? 'À toi' : 'Son tour'}</span>` : ''}
          ${P.g?.first_player === owner ? '<span class="pl-tag" title="Premier joueur (tiré au sort)">1er</span>' : ''}</div>
        <div class="pl-lc">
          <div class="pl-slot"><span class="pl-slot-l">${ico(I.couronne)}Légende</span><div class="pl-slot-c">${legend.map(x => cardEl(x)).join('') || '<span class="pl-hint">—</span>'}</div></div>
          <div class="pl-slot"${drop}><span class="pl-slot-l">${ico(I.couronne)}Champion</span><div class="pl-slot-c">${champ.map(unitEl).join('') || '<span class="pl-hint">En jeu</span>'}</div></div>
        </div></section>`;
  }

  // Runes : un compteur par domaine, prêtes / épuisées (affichage seul ; le moteur les fera varier)
  function runesPanel(owner, title) {
    const list = of(owner, 'runes'), own = owner === me() && isPlayer() && running();
    const lg = card(of(owner, 'legende')[0]?.card);
    const doms = [...new Set([...(lg?.domains || []), ...list.flatMap(x => card(x.card)?.domains || [])])];
    const n = (d, ex) => list.filter(x => (card(x.card)?.domains || []).includes(d) && !!x.exhausted === ex).length;
    const box = (d, ex) => `<div class="pl-rune${ex ? ' ex' : ''}" style="--d:${domColor(d)}" title="${esc(LIBD[d]?.nom || d)}${ex ? ' épuisées' : ' prêtes'}">
        <span class="pl-rune-gem">${ico(LIBD[d]?.icone || '')}<b>${n(d, ex)}</b></span><span class="pl-rune-l">${esc(LIBD[d]?.nom || d)}${ex ? '<br>épuisée' : ''}</span></div>`;
    const pool = poolTxt(player(owner));
    return `<section class="pl-panel pl-runes"${own ? ' data-drop="runes"' : ''}><h4>${title}</h4>
        <div class="pl-rune-row">${doms.map(d => box(d, false) + box(d, true)).join('') || '<span class="pl-hint">Aucune rune</span>'}</div>
        ${pool ? `<div class="pl-pool" title="Réserve : énergie et puissance produites et pas encore dépensées (vidée au début de la phase Action)">Réserve : ${pool}</div>` : ''}</section>`;
  }

  const domName = d => d === 'any' ? 'toute couleur' : (LIBD[d]?.nom || d);
  const poolTxt = pl => [pl?.pool_energy ? `${pl.pool_energy} énergie` : '', ...Object.entries(pl?.pool_power || {}).filter(([, n]) => n > 0).map(([d, n]) => `${n} ${esc(domName(d))}`)].filter(Boolean).join(' · ');
  // Score : compteur de 0 à 8, tenu par le moteur ; le sien se corrige de ±1 avec « Forcer » (clic)
  function scorePanel(owner, title) {
    const v = Math.max(0, player(owner).points || 0), own = owner === me() && isPlayer() && running() && engine(), xp = player(owner).xp || 0;
    return `<section class="pl-panel pl-score${own ? ' own' : ''}"${own ? ' data-pl="score"' : ''} title="${title} : ${v} point${v > 1 ? 's' : ''} sur 8${own ? ' — clic : corriger (effet de carte joué à la main)' : ''}">
        <span class="pl-score-l">${title}</span><b class="pl-score-n">${v}<small>/8</small></b>
        <span class="pl-pips">${Array.from({ length: 8 }, (_, i) => `<i class="${i < Math.min(8, v) ? 'on' : ''}"></i>`).join('')}</span>
        ${engine() ? (own ? `<button type="button" class="pl-xp own" data-pl="xp" title="XP : ${xp} (public). Hunt la donne en conquérant ou en tenant ; clic : +1 / −1 pour un effet de carte (gain ou dépense)">XP <b>${xp}</b></button>`
          : `<span class="pl-xp" title="XP : ${xp} (public)">XP <b>${xp}</b></span>`) : ''}</section>`;
  }

  function turnPanel() {
    if (!engine()) return `<section class="pl-panel pl-turnp"><h4 class="pl-pill-h">Tour —</h4>
        <ol class="pl-phases">${PHASES.map(p => `<li>${p}</li>`).join('')}</ol><span class="pl-soon">Partie lancée avant le moteur</span></section>`;
    const ph = phase(), tp = eng().turn_player, cur = PH[ph];
    if (ph === 'mulligan') {
      const waiting = P.players.filter(p => !p.mulligan_done).map(p => pseudo(p.user_id));
      return `<section class="pl-panel pl-turnp" title="Mise en place : main de 4, mulligan de 2 cartes au plus">
        <h4 class="pl-pill-h">Mise en place</h4>
        <ol class="pl-phases"><li class="on">Mulligan</li>${PHASES.map(p => `<li>${p}</li>`).join('')}</ol>
        <span class="pl-turn-who">${waiting.length ? 'En attente : ' + waiting.join(', ') : ''}</span></section>`;
    }
    const done = running();
    return `<section class="pl-panel pl-turnp" title="Phases automatiques : Réveil, Début, Canalisation et Pioche se jouent seules au début du tour">
        <h4 class="pl-pill-h">Tour ${eng().turn || '—'}</h4>
        <span class="pl-turn-who${tp === me() && isPlayer() ? ' me' : ''}">${done ? (tp === me() && isPlayer() ? 'À toi de jouer' : 'Tour de ' + pseudo(tp)) : 'Partie terminée'}</span>
        <ol class="pl-phases">${PHASES.map((p, i) => { const k = Object.keys(PH)[i + 1]; return `<li class="${done && PH[k] === cur ? 'on' : ''}${done && Object.keys(PH).indexOf(k) < Object.keys(PH).indexOf(ph) ? ' past' : ''}">${p}</li>`; }).join('')}</ol>
        ${done ? stateLine() : ''}</section>`;
  }
  // État de la priorité (étape D) : qui doit agir maintenant
  function stateLine() {
    const bf = sdBf() && byId(sdBf()), name = bf ? bfLabel(bf) : '';
    let t = '', me2 = false;
    if (resolving()) { const r = byId(resolving()); t = `${esc(nomChaine(r))} se résout : ${pseudo(r?.owner)} applique l'effet puis « Résolu »`; me2 = r?.owner === me(); }
    else if (step() === 'attribution') {
      const a = eng().assign || {}, who = !a[eng().attacker] ? eng().attacker : eng().defender;
      t = `Combat sur ${name} : ${pseudo(who)} répartit ses dégâts`; me2 = who === me();
    } else if (closed()) { t = `Chaîne : priorité à ${pseudo(eng().priority)}`; me2 = eng().priority === me(); }
    else if (bf) { t = `${eng().sd_combat ? 'Combat' : 'Affrontement'} sur ${name} : focus à ${pseudo(eng().focus)}`; me2 = eng().focus === me(); }
    if (!t) return '';
    return `<span class="pl-state${me2 && isPlayer() ? ' me' : ''}" title="Priorité et focus : règles 312-313, 341-348">${t}</span>`;
  }
  function passBtn() {
    if (running() && engine() && (closed() || sdBf() || resolving())) {
      const why = attente(), can = isPlayer() && !why && !resolving();
      const t = !isPlayer() ? 'Réservé aux joueurs' : why || (closed() ? 'Passer la priorité : si les deux joueurs passent à la suite, le dernier sort se résout' : 'Passer le focus : si les deux joueurs passent à la suite, l\'affrontement se termine');
      return `<button type="button" class="pl-pass prio" data-pl="passerprio"${can ? '' : ' disabled'} title="${esc(t)}">${ico(I.passer)}${can ? 'Passer' : resolving() ? 'Résolution…' : step() === 'attribution' ? 'Dégâts du combat…' : 'En attente…'}</button>`;
    }
    const can = running() && engine() && myTurn() && phase() === 'action';
    const t = !isPlayer() ? 'Réservé aux joueurs' : !engine() ? 'Partie lancée avant le moteur de règles' : phase() === 'mulligan' ? 'Après le mulligan' : !myTurn() ? 'Ce n\'est pas ton tour' : 'Fin du tour, puis début du tour adverse (deux clics)';
    return `<button type="button" class="pl-pass${P.passAsk && can ? ' ask' : ''}" data-pl="passer"${can ? '' : ' disabled'} title="${t}">${ico(I.passer)}${P.passAsk && can ? 'Confirmer : passer' : 'Passer le tour'}</button>`;
  }
  // Chaîne (étape C) : sorts joués, le dernier en haut. Étape D : quand les deux joueurs ont passé la priorité, le dernier
  // sort se résout ; son auteur applique l'effet à la main puis clique « Résolu ».
  function chainPanel() {
    const list = chain().slice().reverse(), drop = isPlayer() && running() ? ' data-drop="chaine"' : '';
    const name = id => { const x = byId(id); return x ? (x.down && !x.card ? 'carte face cachée' : esc(card(x.card)?.name_en || '?')) : '?'; };
    return `<section class="pl-panel pl-chain"${drop} title="Sorts en attente de résolution (le dernier ajouté se résout d'abord)">
        <h4>${ico(I.chaine)}Chaîne${list.length ? ` · ${list.length}` : ''}</h4>
        ${list.length ? `<div class="pl-chain-list">${list.map((x, i) => `<div class="pl-chain-it${i ? '' : ' top'}${resolving() === x.id ? ' res' : ''}${x.effet ? ' eff' : ''}">${cardEl(x)}
            <div class="pl-chain-txt"><b>${esc(nomChaine(x))}</b><span>${pseudo(x.owner)}${x.tg?.length ? ` → ${x.tg.map(name).join(', ')}` : ''}</span>
            ${x.rp ? `<span class="pl-tag ok" title="Repeat payé (règle 820) : l'effet s'applique ${x.rp + 1} fois">Repeat · ×${x.rp + 1}</span>` : ''}${x.fl ? '<span class="pl-tag" title="Joué par Flow : banni après sa résolution (règle 829)">Flow · banni ensuite</span>' : ''}
            ${resolving() === x.id ? (mine(x) ? resBtn(x) : '<span class="pl-tag">Se résout</span>') : ''}</div></div>`).join('')}</div>`
          : `<div class="pl-chain-box">${ico(I.etoile, 'big')}<span>Aucun effet en attente</span><span class="pl-soon">Glisse un sort ici pour le jouer</span></div>`}</section>`;
  }

  // Bouton « Résolu » de l'élément en résolution : Vision = regarder le dessus du deck d'abord ; Empower = statut donné par la base
  function resBtn(x) {
    if (x.effet === 'vision') return `<button type="button" class="pill glass" data-pl="vision" data-id="${x.id}" title="Regarde la carte du dessus de ton deck, recycle-la ou laisse-la (règle 817)">Voir le dessus…</button>`;
    const t = x.effet === 'empower' ? 'Les deux joueurs ont passé : la carte devient Empowered' : `Les deux joueurs ont passé : applique l'effet à la main${x.rp ? ` (${x.rp + 1} fois : Repeat)` : ''}, puis clique ici (le sort va ${x.fl ? 'au bannissement : Flow' : 'dans ta défausse'})`;
    return `<button type="button" class="pill glass" data-pl="resoudre" data-id="${x.id}" title="${esc(t)}">Résolu</button>`;
  }

  function pile(owner, zone, n, label) {
    const own = owner === me() && isPlayer() && running();
    const list = of(owner, zone), top = list[list.length - 1];
    const count = zone === 'deck' || zone === 'deck_runes' ? n : list.length;
    const face = zone === 'deck' ? back() : zone === 'deck_runes' ? back('rune')
      : top ? (top.card ? art(card(top.card)) : back()) : `<span class="pl-empty">${ico(zone === 'defausse' ? I.defausse : I.bannis)}</span>`;
    const act = own ? (zone.startsWith('deck') ? 'Clic : menu (pioche et canalisation automatiques)' : 'Clic : voir les cartes') : (zone.startsWith('deck') ? '' : 'Clic : voir les cartes');
    return `<div class="pl-pile${own ? ' own' : ''}" data-pile="${zone}" data-owner="${owner}"${own ? ` data-drop="${zone}"` : ''} title="${label}${act ? ' — ' + act : ''}">
        <div class="pl-pile-face">${face}<span class="pl-pile-n">${count}</span></div><span class="pl-pile-l">${label}</span></div>`;
  }
  function piles(owner) {
    const p = player(owner);
    return `<div class="pl-piles">${pile(owner, 'defausse', 0, 'Défausse')}${pile(owner, 'deck', p.deck_count || 0, 'Deck')}${pile(owner, 'bannissement', 0, 'Bannis')}${pile(owner, 'deck_runes', p.rune_deck_count || 0, 'Runes')}</div>`;
  }

  function baseRow(owner, pos) {
    const own = owner === me() && isPlayer();
    const drop = own && running() ? ' data-drop="base"' : '';
    const label = own ? 'Ta base' : isPlayer() ? 'Base adverse' : 'Base de ' + pseudo(owner);
    return `<div class="pl-baserow ${pos}">${piles(owner)}
        <div class="pl-zone pl-base ${pos}"${drop}><span class="pl-label">${label}</span>
          <div class="pl-row">${units(of(owner, 'base'))}</div></div></div>`;
  }

  // Contrôle (moteur : « ctrl »), contestation (« cb ») et affrontement / combat en cours (étape D)
  function control(bf) {
    if (!engine()) return { cls: '', txt: '' };
    const own = bf.ctrl ? (bf.ctrl === bottomId() ? ' ctrl-b' : ' ctrl-t') : '';
    const who = bf.ctrl ? 'contrôlé par ' + pseudo(bf.ctrl) : 'libre';
    if (sdBf() === bf.id) {
      const c = eng().sd_combat, st = step() === 'attribution';
      return { cls: own + (c ? ' combat' : ' sd'), txt: (c ? `Combat : ${pseudo(eng().attacker)} attaque` : `Affrontement (${pseudo(bf.cb)})`) + (st ? ' · dégâts' : ` · focus : ${pseudo(eng().focus)}`) + ` · ${who}` };
    }
    if (bf.cb) return { cls: own + ' contest', txt: `Contesté par ${pseudo(bf.cb)} · ${who}` };
    if (!bf.ctrl) return { cls: '', txt: 'Libre' };
    return { cls: own, txt: 'Contrôlé par ' + pseudo(bf.ctrl) };
  }
  function bfBand(bf, i) {
    const b = bottomId(), t = topId(), at = owner => of(owner, 'champ_bataille').filter(x => x.bf === bf.id);
    const k = control(bf);
    const drop = isPlayer() && running() ? ` data-drop="champ_bataille" data-bf="${bf.id}"` : '';
    return `<div class="pl-zone pl-bf n${i + 1}${k.cls}"${drop}>
        <div class="pl-bf-card"><div class="pl-card bfc" data-gc="${bf.id}" title="${bfLabel(bf)} — apporté par ${pseudo(bf.owner)}">${art(card(bf.card), 'big landscape')}</div></div>
        <div class="pl-bf-half top">${units(at(t))}</div>
        <span class="pl-label">${bfLabel(bf)}${k.txt ? ` · <i class="pl-ctrl">${k.txt}</i>` : ''}</span>
        <div class="pl-bf-half bottom">${units(at(b))}</div>
      </div>`;
  }

  // Mains : la sienne en éventail (coût dans une pastille de la couleur du domaine), dos des cartes adverses en haut
  function cost(c) {
    if (!c) return '';
    const d = c.domains?.[0] || 'colorless';
    return `${c.energy != null ? `<span class="pl-cost" style="--d:${domColor(d)}">${c.energy}</span>` : ''}${c.power ? `<span class="pl-cost pw" style="--d:${domColor(d)}" title="Coût en puissance">${c.power}</span>` : ''}`;
  }
  function fan(list, opp, hidden = 0) {
    const items = opp ? [...list.map(x => cardEl(x)), ...Array.from({ length: hidden }, () => `<div class="pl-card">${back()}</div>`)]
      : list.map(x => cardEl(x, cost(card(x.card))));
    const n = items.length, mid = (n - 1) / 2;
    if (!n) return '';
    // écart entre deux cartes (en hauteur de plateau) : resserré quand la main grossit
    const st = opp ? Math.min(opp === 'spect' ? 7 : 5.5, (opp === 'spect' ? 60 : 50) / Math.max(1, n - 1)) : Math.min(12.5, 95 / Math.max(1, n - 1));
    return `<div class="pl-fan" style="--st:${st.toFixed(2)}cqh">${items.map((h, i) => `<div class="pl-fan-c" style="--k:${(i - mid).toFixed(2)};--a:${Math.abs(i - mid).toFixed(2)};z-index:${i + 1}">${h}</div>`).join('')}</div>`;
  }
  function handTop(owner) {
    const p = player(owner), list = of(owner, 'main'), hidden = Math.max(0, (p.hand_count || 0) - list.length);
    return `<div class="pl-hand opp" title="Main de ${pseudo(owner)} : ${p.hand_count || 0} carte(s)">${fan(list, true, hidden)}<span class="pl-hand-n">${p.hand_count || 0}</span></div>`;
  }
  function handBottom(owner) {
    const own = owner === me() && isPlayer();
    if (!own) { const p = player(owner); return `<div class="pl-hand spect">${fan([], 'spect', p.hand_count || 0)}<span class="pl-hand-n">${p.hand_count || 0}</span></div>`; }
    const list = of(owner, 'main');
    return `<div class="pl-hand mine"${running() ? ' data-drop="main"' : ''}>${fan(list, false) || '<span class="pl-hint">Main vide</span>'}<span class="pl-hand-n">${list.length}</span></div>`;
  }

  function topIcons() {
    return `<div class="pl-icons">
        <button type="button" class="pl-round${P.log === 'journal' ? ' on' : ''}" data-pl="journal" title="Journal : événements de la partie (tours, points, mulligans, actions forcées)"${engine() ? '' : ' disabled'}>${ico(I.journal)}</button>
        <button type="button" class="pl-round${P.log === 'histo' ? ' on' : ''}" data-pl="histo" title="Historique : tous les gestes en détail"${engine() ? '' : ' disabled'}>${ico(I.histo)}</button>
        <button type="button" class="pl-round" data-pl="reglages" title="Réglages">${ico(I.reglages)}</button>
        <button type="button" class="pl-round" data-pl="quitter" title="Quitter le plateau (retour aux parties ; la partie continue)">${ico(I.quitter)}</button></div>`;
  }

  function banner() {
    if (P.g?.status === 'en_cours') return isPlayer() ? '' : `<div class="pl-banner">Tu regardes la partie : mains et decks restent cachés.</div>`;
    const w = P.g?.winner, sc = P.players.slice().sort((x, y) => x.seat - y.seat).map(p => p.points || 0).join(' à ');
    const why = P.g?.end_reason === 'abandon' ? ' (abandon)' : P.g?.end_reason === 'victoire' ? ` (${sc})` : '';
    return `<div class="pl-banner end">Partie terminée${w ? ` · victoire de ${pseudo(w)}${why}` : ''} — plateau figé.</div>`;
  }

  function render() {
    const host = P.host; if (!host || !host.isConnected) return;
    if (dragId) { P.pending = true; return; }       // pas de nouveau rendu pendant un glisser (il serait annulé)
    P.pending = false;
    const lg = host.querySelector('.pl-log-list'), atEnd = !lg || lg.scrollTop + lg.clientHeight >= lg.scrollHeight - 30, keep = lg?.scrollTop;
    if (!P.st) { host.innerHTML = '<div class="pl-stage"><p class="pl-loading">Chargement du plateau…</p></div>'; return; }
    const bfs = battlefields(), b = bottomId(), t = topId();
    host.innerHTML = `<div class="pl-stage"><div class="pl-board">
        <div class="pl-col left">${scorePanel(t, isPlayer() ? 'Score adverse' : 'Score de ' + pseudo(t))}${runesPanel(t, isPlayer() ? 'Runes adverses' : 'Runes de ' + pseudo(t))}${turnPanel()}${playerBlock(b)}</div>
        <div class="pl-center">
          ${handTop(t)}
          ${baseRow(t, 'top')}
          ${bfs.map(bfBand).join('')}
          ${baseRow(b, 'bottom')}
          ${handBottom(b)}
        </div>
        <div class="pl-col right">${topIcons()}${playerBlock(t)}${chainPanel()}
          ${passBtn()}
          ${runesPanel(b, isPlayer() ? 'Tes runes' : 'Runes de ' + pseudo(b))}${scorePanel(b, isPlayer() ? 'Ton score' : 'Score de ' + pseudo(b))}</div>
        ${banner()}
        ${P.attach ? `<div class="pl-attach">Clique sur une de tes unités pour y attacher <b>${esc(card(byId(P.attach)?.card)?.name_en || 'l\'équipement')}</b> (geste, sans coût). <button type="button" class="link-btn" data-pl="noattach">Annuler (Échap)</button></div>`
          : P.equip ? `<div class="pl-attach">Equip : clique l'unité qui reçoit <b>${esc(card(byId(P.equip)?.card)?.name_en || 'l\'équipement')}</b> (coût d'Equip ensuite). <button type="button" class="link-btn" data-pl="noattach">Annuler (Échap)</button></div>`
          : disarmFor() ? `<div class="pl-attach warn">Disarm ${disarmFor().x} de <b>${esc(nomCarte(byId(disarmFor().src)))}</b> : clique l'unité adverse qui perd ${disarmFor().x} de Puissance ce tour. <button type="button" class="link-btn" data-pl="nodisarm">Ignorer…</button></div>` : ''}
        <aside class="pl-preview" hidden></aside>
      </div>
      ${P.play ? playEl() : asgEl()}${P.kwd ? kwdEl() : ''}${P.viewer ? viewerEl() : ''}${P.peek ? peekEl() : ''}${P.log ? logEl() : ''}${mullEl()}${P.force ? forceEl() : ''}${P.menu ? menuEl() : ''}</div>`;
    if (P.log) { const l = host.querySelector('.pl-log-list'); if (l) l.scrollTop = atEnd ? l.scrollHeight : keep; }
  }

  function scrollLog() { const l = P.host?.querySelector('.pl-log-list'); if (l) l.scrollTop = l.scrollHeight; }

  // ---------- Défausse et bannissement : liste des cartes ----------
  function viewerEl() {
    const { owner, zone } = P.viewer, list = of(owner, zone).slice().reverse();
    return `<div class="pl-viewer" role="dialog" aria-label="${ZONE[zone]}">
        <div class="pl-viewer-top"><b>${zone === 'defausse' ? 'Défausse' : 'Bannissement'} de ${pseudo(owner)} · ${list.length}</b><button type="button" class="link-btn" data-pl="closeviewer">Fermer</button></div>
        <p class="col-muted">${owner === me() && isPlayer() ? 'Glisse une carte vers le plateau ou clic droit pour le menu.' : 'Dernière carte arrivée en premier.'}</p>
        <div class="pl-row wrap">${list.map(x => cardEl(x)).join('') || '<span class="pl-hint">Aucune carte</span>'}</div></div>`;
  }

  // ---------- Mulligan (mise en place) ----------
  function mullEl() {
    if (!running() || phase() !== 'mulligan' || !isPlayer() || player(me()).mulligan_done) return '';
    const list = of(me(), 'main'), n = P.mull.size;
    return `<div class="pl-modal-bg"><div class="pl-peek pl-mull" role="dialog" aria-label="Mulligan">
        <h3>Mulligan</h3>
        <p class="col-muted">Choisis jusqu'à 2 cartes à remplacer : tu en pioches autant, puis elles repartent sous ton deck dans un ordre aléatoire. ${P.g?.first_player === me() ? 'Tu joues en premier.' : 'Tu joues en second : 3 runes à ton premier tour.'}</p>
        <div class="pl-mull-list">${list.map(x => `<div class="pl-card${P.mull.has(x.id) ? ' sel' : ''}" data-mull="${x.id}" title="${esc(card(x.card)?.name_en || '')}">${art(card(x.card))}${P.mull.has(x.id) ? '<span class="pl-flag">Remplacée</span>' : ''}</div>`).join('')}</div>
        <div class="jr-actions"><button type="button" class="primary" data-pl="mullgo">${n ? `Remplacer ${n} carte${n > 1 ? 's' : ''}` : 'Garder ma main'}</button>
          ${n ? '<button type="button" class="pill glass" data-pl="mullclear">Tout garder</button>' : ''}</div></div></div>`;
  }

  // ---------- Refus du moteur et « Forcer » ----------
  function forceEl() {
    return `<div class="pl-modal-bg"><div class="pl-peek pl-force" role="alertdialog" aria-label="Action refusée">
        <h3>Action refusée</h3><p>${esc(P.force.why)}</p>
        <p class="col-muted">« Forcer » passe outre la règle ; l'action est notée au journal comme forcée.</p>
        <div class="jr-actions"><button type="button" class="pill glass danger-soft" data-pl="force">${esc(P.force.label || 'Forcer')}</button><button type="button" class="primary" data-pl="noforce">Annuler</button></div></div></div>`;
  }

  // ---------- Journal (événements) et historique (tous les gestes) ----------
  function logEl() {
    const all = P.st?.log || [], list = P.log === 'journal' ? all.filter(l => l.kind === 'evenement') : all;
    let turn = null;
    const rows = list.map(l => {
      const head = l.turn !== turn ? `<li class="pl-log-t">${l.turn ? 'Tour ' + l.turn : 'Mise en place'}</li>` : '';
      turn = l.turn;
      const h = new Date(l.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      return `${head}<li class="${l.forced ? 'forced' : ''}${l.kind === 'geste' ? ' geste' : ''}"><time>${h}</time><span>${esc(l.body)}</span></li>`;
    }).join('');
    return `<div class="pl-viewer pl-log" role="dialog" aria-label="${P.log === 'journal' ? 'Journal' : 'Historique'}">
        <div class="pl-viewer-top"><b>${P.log === 'journal' ? 'Journal de la partie' : 'Historique des gestes'} · ${list.length}</b><button type="button" class="link-btn" data-pl="closelog">Fermer</button></div>
        <p class="col-muted">${P.log === 'journal' ? 'Tours, mulligans, points, Burn Out, actions forcées (en rouge), fin de partie.' : 'Événements et gestes de chaque joueur, dans l\'ordre. Les cartes cachées ne sont jamais nommées.'}</p>
        <ol class="pl-log-list">${rows || '<li class="col-muted">Rien pour l\'instant.</li>'}</ol></div>`;
  }

  // ---------- Voir le dessus du deck ----------
  function peekEl() {
    const k = P.peek;
    if (k.vision) {
      const x = k.list?.[0];
      return `<div class="pl-modal-bg"><div class="pl-peek" role="dialog" aria-label="Vision">
        <h3>Vision · ${esc(nomCarte(byId(k.src) || {}))}</h3><p class="col-muted">Carte du dessus de ton deck (l'adversaire ne la voit pas) : laisse-la dessus ou recycle-la sous ton deck (règle 817).</p>
        ${x ? `<div class="pl-peek-list"><div class="pl-peek-item${x.bas ? ' bas' : ''}"><div class="pl-card" data-peek="${x.id}">${art(card(x.card))}</div>
            <div class="pl-peek-act"><b>${esc(card(x.card)?.name_en || '?')}</b><div class="jr-actions">
              <button type="button" class="pill glass${x.bas ? '' : ' on'}" data-pl="visside" data-v="0">Laisser dessus</button>
              <button type="button" class="pill glass${x.bas ? ' on' : ''}" data-pl="visside" data-v="1">Recycler (dessous)</button></div></div></div></div>`
          : '<p class="col-muted">Ton deck est vide.</p>'}
        <div class="jr-actions"><button type="button" class="primary" data-pl="peekok">Valider (Vision résolue)</button><button type="button" class="pill glass" data-pl="peekno">Plus tard</button></div></div></div>`;
    }
    if (!k.list) return `<div class="pl-modal-bg"><div class="pl-peek" role="dialog">
        <h3>Voir le dessus du deck</h3><label class="pl-n">Nombre de cartes <input type="number" id="plPeekN" min="1" max="10" value="${k.n || 3}"></label>
        <div class="jr-actions"><button type="button" class="primary" data-pl="peekgo">Regarder</button><button type="button" class="pill glass" data-pl="peekno">Annuler</button></div></div></div>`;
    return `<div class="pl-modal-bg"><div class="pl-peek" role="dialog">
        <h3>Dessus de ton deck</h3><p class="col-muted">Haut de la liste = dessus du deck. Range chaque carte dessus ou dessous, dans l'ordre voulu ; l'adversaire ne voit rien.</p>
        <div class="pl-peek-list">${k.list.map((x, i) => `<div class="pl-peek-item${x.bas ? ' bas' : ''}">
            <span class="pl-peek-i">${i + 1}</span><div class="pl-card" data-peek="${x.id}">${art(card(x.card))}</div>
            <div class="pl-peek-act"><b>${esc(card(x.card)?.name_en || '?')}</b>
              <div class="jr-actions"><button type="button" class="pill glass" data-pl="peekup" data-i="${i}"${i ? '' : ' disabled'}>↑</button><button type="button" class="pill glass" data-pl="peekdown" data-i="${i}"${i < k.list.length - 1 ? '' : ' disabled'}>↓</button>
              <button type="button" class="pill glass" data-pl="peekside" data-i="${i}">${x.bas ? 'Dessous' : 'Dessus'}</button></div></div></div>`).join('') || '<p class="col-muted">Ton deck est vide.</p>'}</div>
        <div class="jr-actions"><button type="button" class="primary" data-pl="peekok">Valider</button><button type="button" class="pill glass" data-pl="peekno">Laisser tel quel</button></div></div></div>`;
  }

  // ---------- Menu (clic droit) ----------
  function menuItems(gc) {
    const it = [], own = mine(gc), c = card(gc.card), bfs = battlefields();
    if (gc.card) it.push(['Fiche de la carte', 'fiche']);
    // Étape D : Puissance et dégâts d'une unité en jeu (les siennes et celles de l'adversaire : effets appliqués à la main)
    const mod = gc.pw != null && isPlayer() && running() && engine()
      ? [['Puissance +1 (ce tour)', 'mod:puissance:1'], ['Puissance −1 (ce tour)', 'mod:puissance:-1'], ['Dégâts +1', 'mod:degats:1'], ...(gc.damage ? [['Dégâts −1', 'mod:degats:-1']] : []),
         ...(['base', 'champ_bataille'].includes(gc.zone) ? [['Mots-clés (ce tour)…', 'kwd']] : [])] : [];
    // Étape E2 : statut Empowered donné ou retiré à la main (effets de cartes, ex. Lacerate), toute carte en jeu
    const emp = isPlayer() && running() && engine() && !gc.effet && ['base', 'champ_bataille', 'legende'].includes(gc.zone) && !gc.down && (K(gc).empower || gc.emp)
      ? [[gc.emp ? 'Retirer « Empowered » (geste)' : 'Rendre Empowered (geste)', 'emp']] : [];
    if (!own) return [...it, ...mod, ...emp];
    if (gc.effet) {
      if (gc.zone === 'chaine') it.push([gc.effet === 'vision' ? 'Résoudre : voir le dessus du deck…' : 'Résolu (devient Empowered)', gc.effet === 'vision' ? 'vision' : 'resolve'], ['Retirer de la chaîne (sans effet)', 'to:defausse']);
      return it;
    }
    if (engine() && running() && ['base', 'champ_bataille', 'legende'].includes(gc.zone) && !gc.down && K(gc).empower) it.push(['Empower (payer, sur la chaîne)…', 'empower']);
    it.push(...emp);
    if (gc.pw != null && engine() && ['base', 'champ_bataille'].includes(gc.zone)) {
      const n = P.sel.has(gc.id) && P.sel.size > 1 ? ` (${P.sel.size} unités)` : '';
      if (gc.zone === 'base') bfs.forEach(bf => it.push([`Déplacer vers ${bfLabel(bf)}${n}`, 'bouger:champ_bataille:' + bf.id]));
      else it.push([`Déplacer vers ta base${n}`, 'bouger:base']);
      it.push([P.sel.has(gc.id) ? 'Retirer de la sélection' : 'Ajouter à la sélection (Ctrl + clic)', 'sel']);
    }
    it.push(...mod);
    const z = gc.zone, rune = is(gc, 'rune'), fixedBf = z === 'champ_bataille' && gc.bf == null;
    if (fixedBf || z === 'hors_jeu') return it;
    if (PLATEAU.includes(z)) it.push([gc.exhausted ? 'Redresser' : 'Épuiser', 'exhaust']);
    if (z === 'legende') return it;
    if (gc.down) it.push(['Retourner face visible', 'flip']);
    if (z === 'main') it.push([gc.rev ? 'Ne plus montrer' : 'Révéler à l\'adversaire', 'reveal']);
    if (rune) {
      if (z !== 'runes') it.push(['Vers mes runes', 'to:runes']);
      it.push(['Recycler (dessous du deck de runes)', 'to:deck_runes:dessous'], ['Dessus du deck de runes', 'to:deck_runes:dessus']);
      if (z !== 'bannissement') it.push(['Bannir', 'to:bannissement']);
      return it;
    }
    if (z === 'chaine') {
      it.push([`Résolu (effet appliqué${gc.rp ? ` ${gc.rp + 1} fois` : ''}, ${gc.fl ? 'banni : Flow' : 'vers la défausse'})`, 'resolve'], ['Vers la main', 'to:main'], ['Défausser', 'to:defausse'], ['Bannir', 'to:bannissement']);
      return it;
    }
    const k = kindOf(c), hand = z === 'main' || z === 'champion';
    if (engine() && z === 'defausse' && k === 'spell' && K(gc).flow) it.push(['Jouer depuis la défausse (Flow)…', 'play:chaine']);
    if (hand && k === 'spell') it.push(['Jouer (sur la chaîne)…', 'play:chaine']);
    if (hand && (k === 'unit' || (k === 'gear' && !K(gc).deploy))) it.push([K(gc).quickdraw ? 'Jouer et attacher (Quick-Draw)…' : 'Jouer en base…', 'play:base']);
    if (hand && (k === 'unit' || K(gc).deploy)) bfs.forEach(bf => it.push([`Jouer sur ${bfLabel(bf)}…`, 'play:champ_bataille:' + bf.id]));
    // Étape E1 : Hidden (cacher, puis jouer depuis face cachée), Equip
    if (engine() && hand && K(gc).hidden) bfs.filter(bf => bf.ctrl === me()).forEach(bf => it.push([`Cacher sur ${bfLabel(bf)}… (1 puissance)`, 'cacher:' + bf.id]));
    if (engine() && z === 'champ_bataille' && gc.down && gc.card && K(gc).hidden) it.push(['Jouer depuis face cachée…', 'playdown']);
    if (engine() && ['base', 'champ_bataille'].includes(z) && !gc.down && K(gc).equip) it.push(['Équiper (payer Equip)…', 'equip']);
    const geste = gc.pw != null ? ' (geste, sans règle)' : '';   // unité en jeu : le déplacement standard est plus haut
    if (z !== 'base') it.push([hand ? 'Poser en base (sans payer)' : 'Vers la base' + geste, 'to:base']);
    bfs.forEach(bf => { if (!(z === 'champ_bataille' && gc.bf === bf.id)) it.push([hand ? `Poser sur ${bfLabel(bf)} (sans payer)` : `Sur ${bfLabel(bf)}${geste}`, 'bf:' + bf.id]); });
    if (z === 'main' || (z === 'champ_bataille' && !gc.down)) bfs.filter(bf => !engine() || bf.ctrl === me()).forEach(bf => it.push([`Face cachée sur ${bfLabel(bf)}${engine() ? ' (geste, sans coût)' : ''}`, 'hide:' + bf.id]));
    if (is(gc, 'gear')) {
      if (gc.att) it.push(['Détacher', 'detach']);
      else if (cards().some(x => mine(x) && is(x, 'unit') && ['base', 'champ_bataille'].includes(x.zone))) it.push([engine() ? 'Attacher à une unité… (geste, sans coût)' : 'Attacher à une unité…', 'attach']);
    }
    if (c?.super_types?.includes('champion') && z !== 'champion') it.push(['Remettre en zone Champion', 'to:champion']);
    if (z !== 'main') it.push(['Vers la main', 'to:main']);
    if (z !== 'defausse') it.push(['Défausser', 'to:defausse']);
    if (z !== 'bannissement') it.push(['Bannir', 'to:bannissement']);
    it.push(['Dessus du deck', 'to:deck:dessus'], ['Dessous du deck', 'to:deck:dessous']);
    return it;
  }
  function pileItems(zone) {
    if (zone === 'deck') return [['Piocher (effet de carte)', 'piocher'], ['Voir le dessus / Prédire (Predict)…', 'voir']];
    if (zone === 'deck_runes') return [['Canaliser une rune (effet de carte)', 'canaliser']];
    if (zone === 'outils') return [['Piocher (effet de carte)', 'piocher'], ['Canaliser une rune (effet de carte)', 'canaliser'], ['Redresser tout', 'redresser'], ['Voir le dessus du deck…', 'voir']];
    if (zone === 'score') return [['+1 point…', 'pts:1'], ['−1 point…', 'pts:-1']];
    if (zone === 'xp') return [['+1 XP (effet de carte)', 'xp:1'], ['−1 XP (dépense, effet de carte)', 'xp:-1']];
    if (zone === 'reglages') return [
      [document.fullscreenElement ? 'Quitter le plein écran du navigateur' : 'Plein écran du navigateur', 'pleinecran'],
      ...(isPlayer() && running() ? [[P.abandon ? 'Confirmer l\'abandon' : 'Abandonner la partie', 'abandon']] : []),
      ['Quitter le plateau (la partie continue)', 'quitter']];
    return [];
  }
  function menuEl() {
    const m = P.menu, items = m.gc ? menuItems(byId(m.gc) || {}) : pileItems(m.pile);
    if (!items.length) return '';
    return `<div class="pl-menu" role="menu" style="left:${m.x}px;top:${m.y}px">${items.map(([l, a]) => `<button type="button" role="menuitem" data-plm="${a}"${a === 'abandon' && P.abandon ? ' class="danger"' : ''}>${l}</button>`).join('')}</div>`;
  }
  function openMenu(x, y, o) {
    P.lastMenu = { x, y };
    P.menu = { x: Math.min(x, innerWidth - 250), y: Math.min(y, innerHeight - 40), ...o };
    render();
    const el = P.host.querySelector('.pl-menu');
    if (el) { const r = el.getBoundingClientRect(); if (r.bottom > innerHeight - 8) el.style.top = Math.max(8, innerHeight - 8 - r.height) + 'px'; }
  }
  function closeMenu() { if (P.menu) { P.menu = null; render(); } }

  async function runMenu(a) {
    const m = P.menu; P.menu = null;
    if (!m) return;
    if (!m.gc) { render(); return tool(a); }
    const gc = byId(m.gc); if (!gc) { render(); return; }
    const [k, v, w] = a.split(':');
    if (k === 'fiche') { render(); C.openCard(gc.card); }
    else if (k === 'play') openPlay(gc, v, w ? +w : null);
    else if (k === 'cacher') openPlay(gc, 'champ_bataille', +v, 'cacher');
    else if (k === 'playdown') openPlay(gc, 'champ_bataille', gc.bf);
    else if (k === 'equip') { P.equip = gc.id; P.attach = null; render(); }
    else if (k === 'empower') openPlay(gc, gc.zone, gc.bf, 'empower');
    else if (k === 'vision') await vision(gc);
    else if (k === 'emp') await act('partie_empowered', { p_card: gc.id, p_on: !gc.emp }, () => { gc.emp = !gc.emp; });
    else if (k === 'kwd') { P.kwd = gc.id; render(); }
    else if (k === 'resolve') await resolve(gc);
    else if (k === 'exhaust') await exhaust(gc);
    else if (k === 'flip') await act('partie_retourner', { p_card: gc.id }, () => { gc.down = false; });
    else if (k === 'reveal') await act('partie_reveler', { p_card: gc.id, p_montre: !gc.rev }, () => { gc.rev = !gc.rev; });
    else if (k === 'to') await move(gc, v, { dessous: w !== 'dessus' });
    else if (k === 'bf') await move(gc, 'champ_bataille', { bf: +v, cachee: gc.down && gc.zone === 'champ_bataille' });
    else if (k === 'hide') await move(gc, 'champ_bataille', { bf: +v, cachee: true });
    else if (k === 'detach') await act('partie_attacher', { p_card: gc.id, p_hote: null }, () => { gc.att = null; });
    else if (k === 'attach') { P.attach = gc.id; render(); }
    else if (k === 'mod') await act('partie_modifier', { p_card: gc.id, p_quoi: v, p_delta: +w }, () => { if (v === 'degats') gc.damage += +w; else { gc.mm = (gc.mm || 0) + +w; gc.pw = Math.max(0, gc.pw + +w); } });
    else if (k === 'bouger') await bouger(gc, v, w ? +w : null);
    else if (k === 'sel') { toggleSel(gc); }
  }

  async function tool(a) {
    if (a !== 'abandon') P.abandon = false;
    if (a === 'quitter') { location.hash = '#/jouer'; return; }
    if (a === 'pleinecran') {
      try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { window.RIFT.toast('Plein écran refusé par le navigateur (touche F11).'); }
      return;
    }
    if (a === 'abandon') {
      if (!P.abandon) { P.abandon = true; const m = P.lastMenu; if (m) openMenu(m.x, m.y, { pile: 'reglages' }); return; }
      P.abandon = false;
      const { error } = await sb.rpc('partie_quitter', { p_game: P.g.id });
      if (error) window.RIFT.toast(error.message); else window.RIFT.toast('Partie abandonnée.');
      window.RIFT.jouer?.refresh(); return;
    }
    if (a === 'piocher') await act('partie_piocher', {});
    else if (a === 'canaliser') await act('partie_canaliser', {});
    else if (a === 'redresser') await act('partie_redresser_tout', {}, () => cards().forEach(c => { if (c.owner === me()) c.exhausted = false; }));
    else if (a === 'voir') {
      const why = refus('partie_voir_dessus');
      const open = () => { P.peek = { n: 3 }; render(); setTimeout(() => P.host.querySelector('#plPeekN')?.select(), 0); };
      if (why) { P.force = { why, run: open }; render(); } else open();
    } else if (a.startsWith('xp:')) {
      const d = +a.slice(3);
      await act('partie_xp', { p_delta: d }, () => { const p = player(me()); p.xp = Math.max(0, (p.xp || 0) + d); });
    } else if (a.startsWith('pts:')) {
      const d = +a.slice(4);
      P.force = { why: 'Le score est tenu par le moteur (tenue, conquête, Burn Out). Corriger seulement pour un effet de carte joué à la main.',
        label: d > 0 ? 'Forcer : +1 point' : 'Forcer : −1 point', nolog: true, run: () => act('partie_points', { p_delta: d }, null, true) };
      render();
    }
  }

  // ---------- Jouer une carte (étape C) ----------
  // Runes du joueur par domaine : prêtes / épuisées
  function myRunes() {
    const by = {};
    for (const r of of(me(), 'runes')) {
      const d = card(r.card)?.domains?.[0] || 'any';
      (by[d] ||= { ready: [], used: [] })[r.exhausted ? 'used' : 'ready'].push(r);
    }
    return by;
  }
  const powDoms = c => (c?.domains || []).filter(d => d !== 'colorless');
  // Étape E1 : coût à payer selon le mode (jouer, cacher, équiper) et les options des mots-clés —
  // mêmes règles que partie_jouer / partie_cacher / partie_equiper (base) :
  // { e : énergie, choix : { doms, n } (puissance de la carte), dom : { domaine : n }, any : n (toute couleur) }
  const addCost = (need, cout, moinsAny = false) => {
    if (!cout) return need;
    need.e += cout.e || 0;
    let ok = !moinsAny;
    for (const [d, n0] of Object.entries(cout.p || {})) {
      let n = n0;
      if (d === 'any') { if (!ok && n > 0) { n--; ok = true; } need.any += n; }
      else need.dom[d] = (need.dom[d] || 0) + n;
    }
    return need;
  };
  const downPlay = gc => gc?.zone === 'champ_bataille' && gc.down;
  const flowPlay = gc => gc?.zone === 'defausse';
  function needOf(pl) {
    const gc = byId(pl.id), c = card(gc?.card), need = { e: 0, choix: { doms: powDoms(c), n: 0 }, dom: {}, any: 0, defl: 0 };
    if (pl.mode === 'cacher') { need.any = 1; return need; }
    if (pl.mode === 'equiper') return addCost(need, K(gc).equip);
    if (pl.mode === 'empower') return addCost(need, K(gc).empower);
    if (flowPlay(gc)) addCost(need, K(gc).flow);                       // Flow : coût de Flow à la place du coût de la carte (829.1.c)
    else if (!downPlay(gc)) { need.e = Math.max(0, c?.energy || 0); need.choix.n = Math.max(0, c?.power || 0); }
    for (const i of pl.opts.repeat || []) addCost(need, K(gc).repeat?.[i]);
    if (pl.opts.accel) addCost(need, K(gc).accelerate);
    if (pl.opts.arme) addCost(need, K(byId(pl.opts.arme)).equip, true);
    need.defl = pl.tg.map(byId).filter(x => x && x.owner !== me()).reduce((a, x) => a + kwn(x, 'deflect'), 0);
    need.any += need.defl;
    return need;
  }
  const coutTxt = n => [n.e || (!n.choix.n && !n.any && !Object.keys(n.dom).length) ? `${n.e} énergie` : '',
    ...Object.entries(n.dom).map(([d, k]) => `${k} ${domName(d)}`),
    n.choix.n ? `${n.choix.n} puissance ${n.choix.doms.length ? n.choix.doms.map(domName).join(' ou ') : 'toute couleur'}` : '',
    n.any ? `${n.any} puissance toute couleur${n.defl ? ` (dont Deflect ${n.defl})` : ''}` : ''].filter(Boolean).join(' + ');
  // Bilan d'un paiement (même ordre que partie_payer) : ce que produisent la réserve et les runes choisies, ce qui manque, ce qui reste
  function bilan(need, ex, rc) {
    const pl = player(me());
    let e = (pl.pool_energy || 0) + Object.values(ex).reduce((a, b) => a + b, 0);
    const pw = { ...(pl.pool_power || {}) };
    for (const [d, n] of Object.entries(rc)) if (n) pw[d] = (pw[d] || 0) + n;
    const take = (k, n) => { const x = Math.min(n, pw[k] || 0); if (x > 0) { pw[k] -= x; paid[k] = (paid[k] || 0) + x; } return x; };
    const paid = {}, manque = [];
    const payE = Math.min(need.e, e); e -= payE;
    if (need.e > payE) manque.push(`${need.e - payE} énergie`);
    for (const [d, n] of Object.entries(need.dom)) { let r = n; r -= take(d, r); r -= take('any', r); if (r > 0) manque.push(`${r} puissance ${domName(d)}`); }
    const doms = need.choix.doms;
    let r = need.choix.n;
    for (const k of Object.keys(pw).filter(k => k === 'any' || !doms.length || doms.includes(k)).sort((a, b) => (a === 'any') - (b === 'any'))) r -= take(k, r);
    if (r > 0) manque.push(`${r} puissance ${doms.length ? doms.map(domName).join(' ou ') : 'toute couleur'}`);
    r = need.any;
    for (const k of Object.keys(pw).sort((a, b) => (pw[b] || 0) - (pw[a] || 0) || (a === 'any') - (b === 'any'))) r -= take(k, r);
    if (r > 0) manque.push(`${r} puissance toute couleur`);
    return { payE, paid, manque, reste: { pool_energy: e, pool_power: Object.fromEntries(Object.entries(pw).filter(([, n]) => n > 0)) } };
  }
  // Proposition automatique : puissance en recyclant d'abord les runes déjà épuisées, énergie en épuisant d'abord
  // les runes qui seront recyclées (une rune peut faire les deux), puis les domaines les mieux fournis.
  function propose(need) {
    const by = myRunes(), pl = player(me()), ex = {}, rc = {}, pool = { ...(pl.pool_power || {}) };
    const tot = d => (by[d]?.ready.length || 0) + (by[d]?.used.length || 0);
    const libre = d => tot(d) - (rc[d] || 0);
    const usePool = (k, n) => { const x = Math.min(n, pool[k] || 0); pool[k] = (pool[k] || 0) - x; return n - x; };
    const recycle = (list, n) => {
      for (const d of list.filter(d => by[d]).sort((a, b) => by[b].used.length - by[a].used.length || libre(b) - libre(a))) {
        const k = Math.min(n, libre(d)); if (k) { rc[d] = (rc[d] || 0) + k; n -= k; }
      }
      return n;
    };
    for (const [d, n] of Object.entries(need.dom)) recycle([d], usePool('any', usePool(d, n)));
    const doms = need.choix.doms;
    let n = need.choix.n;
    for (const k of Object.keys(pool).filter(k => k === 'any' || !doms.length || doms.includes(k))) n = usePool(k, n);
    recycle(doms.length ? doms : Object.keys(by), n);
    n = need.any;
    for (const k of Object.keys(pool)) n = usePool(k, n);
    recycle(Object.keys(by), n);
    let needE = Math.max(0, need.e - (pl.pool_energy || 0));
    const readyRecycled = d => Math.max(0, (rc[d] || 0) - by[d].used.length);
    for (const d of Object.keys(by).sort((a, b) => readyRecycled(b) - readyRecycled(a) || by[b].ready.length - by[a].ready.length)) {
      const k = Math.min(needE, by[d].ready.length); if (k) { ex[d] = k; needE -= k; }
    }
    return { ex, rc };
  }
  // Runes précises : épuiser des runes prêtes ; recycler d'abord les épuisées, puis celles qu'on vient d'épuiser
  function runeIds(ex, rc) {
    const by = myRunes(), ep = [], re = [];
    for (const [d, r] of Object.entries(by)) {
      const e = r.ready.slice(0, ex[d] || 0);
      ep.push(...e.map(x => x.id));
      re.push(...[...r.used, ...e, ...r.ready.filter(x => !e.includes(x))].slice(0, rc[d] || 0).map(x => x.id));
    }
    return { ep, re };
  }
  const myUnits = () => cards().filter(x => mine(x) && is(x, 'unit') && ['base', 'champ_bataille'].includes(x.zone) && !x.down);
  // mode : 'jouer' (main, zone du Champion ou face cachée), 'cacher' (Hidden), 'equiper' (Equip ; o.hote = unité choisie)
  function openPlay(gc, zone, bf, mode = 'jouer', o = {}) {
    const c = card(gc.card), k = kindOf(c);
    if (!k && mode !== 'empower') { window.RIFT.toast('Seuls les unités, équipements et sorts se jouent.'); return; }
    closeMenu(); P.viewer = null; P.log = null; P.attach = null; P.equip = null; P.kwd = null;
    if (mode === 'jouer') {
      if (downPlay(gc)) { zone = k === 'spell' ? 'chaine' : 'champ_bataille'; bf = k === 'spell' ? null : gc.bf; }
      else if (k === 'spell') { zone = 'chaine'; bf = null; }
      else if (k === 'gear' && K(gc).deploy) { zone = 'champ_bataille'; bf = bf ?? battlefields()[0]?.id ?? null; }
      else if (k === 'gear' || !['base', 'champ_bataille'].includes(zone)) { zone = zone === 'champ_bataille' && k === 'unit' ? zone : 'base'; bf = zone === 'base' ? null : bf; }
    } else if (mode === 'cacher') { zone = 'champ_bataille'; bf = bf ?? battlefields().find(b => b.ctrl === me())?.id ?? null; }
    const opts = { accel: false, arme: null, repeat: [], hote: o.hote ?? (mode === 'jouer' && k === 'gear' && K(gc).quickdraw && !downPlay(gc) ? myUnits()[0]?.id ?? null : null) };
    P.play = { id: gc.id, mode, zone, bf: bf ?? null, tg: [], opts };
    Object.assign(P.play, propose(needOf(P.play)));
    render();
  }
  // Raison du refus (mêmes règles que la base), ou null
  function refusJouer(gc, pl, b) {
    const c = card(gc.card), k = kindOf(c), kw = K(gc);
    if (!engine()) return 'Partie lancée avant le moteur de règles.';
    if (phase() === 'mulligan') return 'Mulligan en cours.';
    const w = attente(); if (w) return w;
    if (pl.mode === 'empower') {
      if (closed() || sdBf()) return 'Une capacité activée se joue pendant son tour, hors chaîne et hors affrontement (règles 310.1.a, 338.1.a).';
      if (gc.emp && kw.empower?.once !== false) return 'Cette carte est déjà Empowered (« Use only if not Empowered », règle 827.1.c).';
      if (kw.empower?.alt) return 'Coût d\'Empower spécial (voir le texte de la carte) : règle-le à la main, puis « Forcer ».';
      if (kw.empower?.x && gc.exhausted) return 'Le coût d\'Empower épuise la carte : elle doit être prête (règle 415.4).';
      return b.manque.length ? `Ressources insuffisantes : il manque ${b.manque.join(' et ')}.` : null;
    }
    if (flowPlay(gc)) {
      if (k !== 'spell' || !kw.flow) return 'Seul un sort [Flow] se joue depuis la défausse (règle 829).';
      if (kw.flow.alt) return 'Coût de Flow spécial (voir le texte de la carte) : règle-le à la main, puis « Forcer ».';
    }
    if ((pl.opts.repeat || []).some(i => kw.repeat?.[i]?.alt)) return 'Coût de Repeat spécial (voir le texte de la carte) : règle-le à la main, puis « Forcer ».';
    if (pl.mode === 'cacher' || pl.mode === 'equiper') {
      if (closed() || sdBf()) return pl.mode === 'cacher' ? 'On cache une carte pendant son tour, hors chaîne et hors affrontement (règle 811.1).' : 'Equip se fait pendant son tour, hors chaîne et hors affrontement.';
      if (pl.mode === 'cacher') {
        const bf = byId(pl.bf);
        if (!bf) return 'Choisis un champ de bataille.';
        if (bf.ctrl !== me()) return 'On cache une carte sur un champ de bataille qu\'on contrôle (règle 811.1).';
        if (cards().some(x => x.zone === 'champ_bataille' && x.bf === bf.id && x.down)) return `${bfLabel(bf)} a déjà une carte face cachée (règle 811.1).`;
      } else {
        if (!pl.opts.hote) return 'Choisis l\'unité à équiper.';
        if (kw.equip?.alt) return 'Coût d\'Equip spécial (voir le texte de la carte) : règle-le à la main, puis « Forcer ».';
      }
      return b.manque.length ? `Ressources insuffisantes : il manque ${b.manque.join(' et ')}.` : null;
    }
    const down = downPlay(gc), ambush = k === 'unit' && pl.zone === 'champ_bataille' && byId(pl.bf)?.ctrl !== me() && kw.ambush && of(me(), 'champ_bataille').some(x => x.bf === pl.bf && !x.down && x.pw != null);
    const reaction = kw.reaction || kw.quickdraw || ambush || down;
    if (down && (gc.ht ?? 0) >= (eng().turn || 0)) return 'Une carte cachée se joue à partir du tour suivant (règle 811.6).';
    if (closed() && !reaction) return 'Un sort attend sur la chaîne : seules les cartes [Reaction] se jouent avant sa résolution.';
    if (sdBf() && !closed() && !reaction && !kw.action) return 'Pendant un affrontement, seules les cartes [Action] et [Reaction] se jouent.';
    if (k === 'gear' && !down) {
      if (kw.deploy && pl.zone !== 'champ_bataille') return 'Un équipement [Deploy] se joue sur un champ de bataille (règle 830).';
      if (!kw.deploy && pl.zone !== 'base') return 'Un équipement se joue dans ta base (sauf [Deploy]).';
      if (kw.quickdraw && !pl.opts.hote && myUnits().length) return 'Quick-Draw : choisis l\'unité à laquelle attacher l\'équipement (règle 819).';
    }
    if (k === 'unit' && !down && pl.zone === 'champ_bataille' && byId(pl.bf)?.ctrl !== me() && !ambush)
      return 'Une unité se joue dans ta base ou sur un champ de bataille que tu contrôles (ou, avec [Ambush], où tu as des unités).';
    if (down && pl.tg.some(id => { const x = byId(id); return x && x.id !== gc.bf && x.bf !== gc.bf; }))
      return `Carte jouée depuis face cachée : ses cibles sont sur ${bfLabel(byId(gc.bf) || {})} (règle 811.1.d).`;
    if (b.manque.length) return `Ressources insuffisantes : il manque ${b.manque.join(' et ')}.`;
    return null;
  }
  async function playGo(forced) {
    const pl = P.play, gc = pl && byId(pl.id); if (!gc) { P.play = null; render(); return; }
    const c = card(gc.card), b = bilan(needOf(pl), pl.ex, pl.rc);
    const why = !forced && refusJouer(gc, pl, b);
    if (why) { P.force = { why, run: () => playGo(true) }; render(); return; }
    const { ep, re } = runeIds(pl.ex, pl.rc), k = kindOf(c);
    P.play = null;
    const runesLocal = () => { for (const r of cards().filter(x => ep.includes(x.id))) r.exhausted = true; P.st.cards = P.st.cards.filter(x => !re.includes(x.id)); };
    if (pl.mode === 'cacher') {
      const ok = await act('partie_cacher', { p_card: gc.id, p_bf: pl.bf, p_epuiser: ep, p_recycler: re, p_force: !!forced },
        () => { runesLocal(); Object.assign(gc, { zone: 'champ_bataille', bf: pl.bf, down: true, ht: eng().turn, pos: 1e9 }); }, true);
      if (ok) window.RIFT.toast(`${c?.name_en || 'Carte'} cachée : jouable depuis face cachée à partir du tour suivant.`);
      return;
    }
    if (pl.mode === 'equiper') {
      const h = byId(pl.opts.hote);
      const ok = await act('partie_equiper', { p_card: gc.id, p_hote: pl.opts.hote, p_epuiser: ep, p_recycler: re, p_force: !!forced },
        () => { runesLocal(); if (h) Object.assign(gc, { att: h.id, zone: h.zone, bf: h.bf }); }, true);
      if (ok) window.RIFT.toast(`${c?.name_en || 'Équipement'} attaché.`);
      return;
    }
    if (pl.mode === 'empower') {
      const ok = await act('partie_empower', { p_card: gc.id, p_epuiser: ep, p_recycler: re, p_force: !!forced },
        () => { runesLocal(); if (K(gc).empower?.x) gc.exhausted = true; }, true);
      if (ok) window.RIFT.toast('Empower sur la chaîne : quand les deux joueurs auront passé, la carte deviendra Empowered (« Résolu »).');
      return;
    }
    const opts = { ...(pl.opts.repeat?.length ? { repeat: pl.opts.repeat } : {}), ...(pl.opts.accel ? { accelerate: true } : {}), ...(pl.opts.arme ? { arme: pl.opts.arme } : {}), ...(pl.opts.hote ? { hote: pl.opts.hote } : {}) };
    const ok = await act('partie_jouer', { p_card: gc.id, p_zone: pl.zone, p_bf: pl.zone === 'champ_bataille' ? pl.bf : null,
      p_epuiser: ep, p_recycler: re, p_cibles: pl.tg, p_force: !!forced, p_opts: opts }, () => {
      runesLocal();
      Object.assign(gc, { zone: pl.zone, bf: pl.zone === 'champ_bataille' ? pl.bf : null, exhausted: k === 'unit' && !pl.opts.accel, down: false, pos: 1e9, tg: pl.zone === 'chaine' ? pl.tg : null });
    }, true);
    if (ok) window.RIFT.toast(`${c?.name_en || 'Carte'} jouée${k === 'spell' ? ' : quand les deux joueurs auront passé, applique son effet puis « Résolu »' : ''}.`);
  }
  function toggleTarget(gc) {
    const pl = P.play;
    if (gc.id === pl.id) return;
    if (!PUBLIC.includes(gc.zone)) { window.RIFT.toast('Cible : une carte en jeu (bases, champs de bataille, Légendes, Champions, défausses, chaîne).'); return; }
    if (pl.tg.includes(gc.id)) pl.tg = pl.tg.filter(i => i !== gc.id);
    else if (pl.tg.length >= 6) { window.RIFT.toast('Six cibles au plus.'); return; }
    else pl.tg.push(gc.id);
    Object.assign(pl, propose(needOf(pl)));      // Deflect : le coût dépend des cibles
    render();
  }
  async function resolve(gc) {
    const go = f => act('partie_resoudre', { p_card: gc.id, p_force: f }, () => {
      if (gc.effet) { P.st.cards = P.st.cards.filter(x => x.id !== gc.id); const s0 = byId(gc.src); if (gc.effet === 'empower' && s0) s0.emp = true; }
      else Object.assign(gc, { zone: gc.fl ? 'bannissement' : 'defausse', tg: null, pos: 1e9 });
    }, true);
    const r = resolving();
    const why = r && r !== gc.id ? `${nomChaine(byId(r))} se résout d'abord.`
      : !r ? 'Un sort se résout quand les deux joueurs ont passé la priorité (bouton « Passer », règles 338-340).' : null;
    if (why) { P.force = { why, run: () => go(true) }; render(); return; }
    return go(false);
  }

  // Vision (étape E2) : à sa résolution, son auteur regarde le dessus de son deck (recycler ou laisser), puis elle se résout
  async function vision(gc) {
    const open = async () => {
      const { data, error } = await sb.rpc('partie_voir_dessus', { p_game: P.g.id, p_n: 1 });
      if (error) { window.RIFT.toast(error.message); return; }
      P.peek = { vision: gc.id, src: gc.src, forced: resolving() !== gc.id, list: (data || []).map(x => ({ ...x, bas: false })) }; render();
    };
    const r = resolving();
    const why = r && r !== gc.id ? `${nomChaine(byId(r))} se résout d'abord.`
      : !r ? 'Une Vision se résout quand les deux joueurs ont passé la priorité (bouton « Passer », règles 338-340).' : null;
    if (why) { P.force = { why, run: open }; render(); return; }
    return open();
  }

  // ---------- Déplacement standard (étape D, règle 144) ----------
  function toggleSel(gc) {
    if (!mine(gc) || gc.pw == null || !['base', 'champ_bataille'].includes(gc.zone)) return;
    if (P.sel.has(gc.id)) P.sel.delete(gc.id); else P.sel.add(gc.id);
    render();
  }
  function refusBouger(list, zone, bf) {
    if (!engine()) return 'Partie lancée avant le moteur de règles : utilise les gestes du menu.';
    if (sdBf() || closed()) return 'Pas de déplacement pendant un affrontement ou quand un sort attend sur la chaîne (règle 144.1).';
    const w = attente(); if (w) return w;
    if (list.some(x => x.exhausted)) return 'Une unité épuisée ne se déplace pas : le déplacement épuise l\'unité (règle 144.2).';
    const sans = zone === 'champ_bataille' ? list.filter(x => x.zone === 'champ_bataille' && !kwn(x, 'ganking')) : [];
    if (sans.length) return `D'un champ de bataille à un autre, il faut [Ganking] (règle 810) : ${sans.map(nomCarte).join(', ')} doit passer par ta base.`;
    return null;
  }
  // Unités déplacées : la sélection (Ctrl + clic) si la carte en fait partie, sinon la carte seule
  async function bouger(gc, zone, bf, forced = false) {
    const ids = P.sel.has(gc.id) ? [...P.sel] : [gc.id];
    const list = ids.map(byId).filter(x => x && !(x.zone === zone && (x.bf ?? null) === (bf ?? null)));
    if (!list.length) return;
    const why = !forced && refusBouger(list, zone, bf);
    if (why) { closeMenu(); P.force = { why, run: () => bouger(gc, zone, bf, true) }; render(); return; }
    P.sel.clear();
    return act('partie_bouger', { p_cartes: list.map(x => x.id), p_zone: zone, p_bf: bf ?? null, p_force: !!forced }, () => {
      for (const x of list) { Object.assign(x, { zone, bf: zone === 'champ_bataille' ? bf : null, exhausted: true, pos: 1e9 }); for (const e of cards().filter(y => y.att === x.id)) Object.assign(e, { zone, bf: x.bf }); }
    }, true);
  }

  // ---------- Combat : répartition des dégâts (étape D, règle 467) ----------
  const foes = () => { const a = eng().attacker, d = eng().defender, o = me() === a ? d : a;
    return of(o, 'champ_bataille').filter(x => x.bf === sdBf() && !x.down && x.pw != null); };
  const mySide = () => of(me(), 'champ_bataille').filter(x => x.bf === sdBf() && !x.down && x.pw != null);
  const total = () => mySide().reduce((a, x) => a + (x.pw || 0), 0);
  const letal = x => Math.max(Math.max(x.pw || 0, 1) - (x.damage || 0), 1);
  // Rang de la répartition (règles 815, 826) : 0 Tank, 1 sans mot-clé, 2 Backline
  const rang = x => kwn(x, 'tank') ? 0 : kwn(x, 'backline') ? 2 : 1;
  // À moi de répartir : combat en cours, je participe, pas encore fait, l'attaquant d'abord
  function asgMine() {
    const a = eng().assign || {}, at = eng().attacker, de = eng().defender;
    if (!isPlayer() || step() !== 'attribution' || a[me()]) return false;
    return me() === at || (me() === de && !!a[at]);
  }
  // Proposition : dégâts mortels sur chaque unité dans l'ordre du plateau, le reste sur la dernière
  function proposeAsg() {
    const list = foes().sort((a, b) => rang(a) - rang(b)); let n = total(); const rep = {};
    list.forEach((x, i) => { const k = i === list.length - 1 ? n : Math.min(n, letal(x)); if (k > 0) { rep[x.id] = k; n -= k; } });
    return rep;
  }
  function refusAsg(rep) {
    const list = foes(), s = Object.values(rep).reduce((a, b) => a + b, 0), t = total();
    if (s !== t) return `Répartis exactement ${t} dégâts (la Puissance totale de tes unités) : ${s} répartis.`;
    if (list.some(u => (rep[u.id] || 0) > 0 && list.some(v => rang(v) < rang(u) && (rep[v.id] || 0) < letal(v))))
      return 'Les unités avec [Tank] reçoivent leurs dégâts mortels avant les autres, celles avec [Backline] après les autres (règles 815, 826).';
    if (list.filter(x => (rep[x.id] || 0) >= 1 && (rep[x.id] || 0) < letal(x)).length > 1) return 'Une unité reçoit des dégâts mortels avant que la suivante en reçoive (règle 467.2.c).';
    if (list.some(x => (rep[x.id] || 0) > letal(x)) && list.some(x => (rep[x.id] || 0) < letal(x))) return 'Pas plus que les dégâts mortels sur une unité tant qu\'une autre n\'a pas reçu les siens (règle 467.2.c).';
    return null;
  }
  async function asgGo(forced) {
    const rep = P.asg?.rep || {}, why = !forced && refusAsg(rep);
    if (why) { P.force = { why, run: () => asgGo(true) }; render(); return; }
    const body = Object.fromEntries(Object.entries(rep).filter(([, n]) => n > 0).map(([k, n]) => [k, n]));
    P.asg = null;
    await act('partie_attribuer', { p_rep: body, p_force: !!forced }, null, true);
  }
  function asgEl() {
    if (!asgMine() || !P.asg) return '';
    const list = foes(), rep = P.asg.rep, t = total(), s = Object.values(rep).reduce((a, b) => a + b, 0), why = refusAsg(rep);
    const bf = byId(sdBf()), role = me() === eng().attacker ? 'Tu attaques' : 'Tu défends';
    const theirs = eng().assign?.[eng().attacker];
    return `<div class="pl-play pl-asg" role="dialog" aria-label="Répartition des dégâts">
        <div><b>Combat sur ${bf ? bfLabel(bf) : '?'}</b><span class="col-muted">${role} · tes unités : ${t} de Puissance à répartir</span></div>
        ${me() === eng().defender && theirs ? `<p class="col-muted">${pseudo(eng().attacker)} a réparti : ${Object.entries(theirs).map(([k, n]) => `${esc(nomCarte(byId(+k)))} ${n}`).join(', ') || 'rien'}.</p>` : ''}
        <div class="pl-play-sec"><h5>Unités adverses <button type="button" class="link-btn" data-pl="asgauto" title="Revenir à la proposition automatique">Proposition auto</button></h5>
          ${list.slice().sort((a, b) => rang(a) - rang(b)).map(x => { const n = rep[x.id] || 0, l = letal(x);
            return `<div class="pl-asg-row"><div class="pl-card">${art(card(x.card))}</div><span><b>${esc(nomCarte(x))}</b><small>Puissance ${x.pw}${x.damage ? `, ${x.damage} dégât(s)` : ''} · mortel : ${l}${rang(x) === 0 ? ' · Tank' : rang(x) === 2 ? ' · Backline' : ''}</small></span>
              <span class="pl-step"><button type="button" data-pl="asgstep" data-id="${x.id}" data-s="-1"${n ? '' : ' disabled'}>−</button><b class="${n >= l ? 'kill' : ''}">${n}</b><button type="button" data-pl="asgstep" data-id="${x.id}" data-s="1">+</button></span></div>`; }).join('')}
          <p class="pl-play-sum ${s === t ? 'ok' : 'ko'}">${s} / ${t} répartis</p></div>
        <p class="col-muted">[Tank] d'abord, [Backline] en dernier ; Assault et Shield comptés dans la Puissance. Dégâts infligés quand les deux joueurs ont validé.</p>
        ${why ? `<p class="pl-play-why">${esc(why)}</p>` : ''}
        <div class="jr-actions"><button type="button" class="primary" data-pl="asggo">${why ? 'Valider…' : 'Valider'}</button></div></div>`;
  }
  function playEl() {
    const pl = P.play, gc = byId(pl.id), c = card(gc?.card);
    if (!gc || !c) return '';
    const k = kindOf(c), kw = K(gc), need = needOf(pl), b = bilan(need, pl.ex, pl.rc), by = myRunes(), why = refusJouer(gc, pl, b);
    const down = pl.mode === 'jouer' && downPlay(gc);
    const chip = (n, d, pw) => `<span class="pl-cost${pw ? ' pw' : ''} inl" style="--d:${domColor(d)}">${n}</span>`;
    const btn = (on, data, l, dis = false) => `<button type="button" class="pill glass${on ? ' on' : ''}" ${data}${dis ? ' disabled' : ''}>${l}</button>`;
    const unitName = x => esc(nomCarte(x)) + (x.zone === 'champ_bataille' ? ` <small>(${bfLabel(byId(x.bf) || {})})</small>` : ' <small>(base)</small>');
    let whereH = 'Où', where;
    if (pl.mode === 'cacher') where = battlefields().map(bf => btn(pl.bf === bf.id, `data-pl="playzone" data-z="champ_bataille" data-bf="${bf.id}"`, bfLabel(bf) + (bf.ctrl === me() ? '' : ' (non contrôlé)'))).join('');
    else if (pl.mode === 'equiper') { whereH = 'Unité à équiper'; where = myUnits().filter(x => x.id !== gc.att).map(x => btn(pl.opts.hote === x.id, `data-pl="playopt" data-o="hote" data-v="${x.id}"`, unitName(x))).join('') || '<span class="col-muted">Aucune unité en jeu.</span>'; }
    else if (pl.mode === 'empower') { whereH = 'Carte'; where = btn(true, '', esc(nomCarte(gc)) + ` <small>(${gc.zone === 'legende' ? 'Légende' : gc.zone === 'base' ? 'base' : bfLabel(byId(gc.bf) || {})})</small>`, true); }
    else if (flowPlay(gc)) where = btn(true, '', 'Chaîne (depuis ta défausse)', true);
    else if (down) where = btn(true, '', k === 'spell' ? `Chaîne (depuis ${bfLabel(byId(gc.bf) || {})})` : bfLabel(byId(gc.bf) || {}) + ' (face cachée)', true);
    else if (k === 'spell') where = btn(true, '', 'Chaîne', true);
    else if (k === 'gear' && kw.quickdraw) { whereH = 'Attacher à (Quick-Draw)'; where = myUnits().map(x => btn(pl.opts.hote === x.id, `data-pl="playopt" data-o="hote" data-v="${x.id}"`, unitName(x))).join('') || btn(true, '', 'Ta base (aucune unité)', true); }
    else {
      const amb = bf => kw.ambush && of(me(), 'champ_bataille').some(x => x.bf === bf.id && !x.down && x.pw != null);
      const list = k === 'gear' ? (kw.deploy ? battlefields().map(bf => ['champ_bataille', bf.id, bfLabel(bf)]) : [['base', null, 'Ta base']])
        : [['base', null, 'Ta base'], ...battlefields().map(bf => ['champ_bataille', bf.id, bfLabel(bf) + (bf.ctrl === me() ? '' : amb(bf) ? ' (Ambush)' : ' (non contrôlé)')])];
      where = list.map(([z, id, l]) => btn(pl.zone === z && (pl.bf ?? null) === id, `data-pl="playzone" data-z="${z}"${id ? ` data-bf="${id}"` : ''}`, l)).join('');
    }
    // Options des mots-clés (cases décochées : choix de Bastien) : Accelerate, Weaponmaster
    const opt = [];
    if (pl.mode === 'jouer' && !down && k === 'unit' && kw.accelerate)
      opt.push(`<label class="pl-opt"><input type="checkbox" data-pl="playopt" data-o="accel"${pl.opts.accel ? ' checked' : ''}> <b>Accelerate</b> : payer ${esc(coutTxt(addCost({ e: 0, choix: { doms: [], n: 0 }, dom: {}, any: 0 }, kw.accelerate)))} de plus pour qu'elle entre prête</label>`);
    if (pl.mode === 'jouer' && !down && k === 'unit' && kw.weaponmaster) {
      const arms = cards().filter(x => mine(x) && ['base', 'champ_bataille'].includes(x.zone) && !x.down && K(x).equip);
      opt.push(`<label class="pl-opt"><input type="checkbox" data-pl="playopt" data-o="arme"${pl.opts.arme ? ' checked' : ''}${arms.length ? '' : ' disabled'}> <b>Weaponmaster</b> : attacher un de tes équipements (coût d'Equip moins 1 puissance toute couleur)${arms.length ? '' : ' — aucun équipement avec [Equip] en jeu'}</label>`
        + (pl.opts.arme ? `<div class="pl-play-where">${arms.map(x => btn(pl.opts.arme === x.id, `data-pl="playopt" data-o="arme" data-v="${x.id}"`, esc(nomCarte(x)) + ` <small>(${esc(coutTxt(addCost({ e: 0, choix: { doms: [], n: 0 }, dom: {}, any: 0 }, K(x).equip, true)))})</small>`)).join('')}</div>` : ''));
    }
    if (pl.mode === 'jouer' && k === 'spell' && Array.isArray(kw.repeat))
      kw.repeat.forEach((r, i) => opt.push(`<label class="pl-opt"><input type="checkbox" data-pl="playopt" data-o="repeat" data-v="${i}"${pl.opts.repeat.includes(i) ? ' checked' : ''}> <b>Repeat</b> : payer ${r.alt ? 'le coût indiqué sur la carte' : esc(coutTxt(addCost({ e: 0, choix: { doms: [], n: 0 }, dom: {}, any: 0 }, r)))} de plus pour appliquer l'effet une fois de plus${r.alt ? ' — coût spécial, réglé à la main avec « Forcer »' : ''}</label>`));
    if (pl.mode === 'empower') {
      if (kw.empower?.x) opt.push('<p class="col-muted">Le coût d\'Empower épuise aussi la carte.</p>');
      if (kw.empower?.alt) opt.push('<p class="col-muted">Coût d\'Empower spécial (voir le texte de la carte) : seule la partie en énergie et en puissance est proposée ; le reste se règle à la main avec « Forcer ».</p>');
    }
    if (pl.mode === 'equiper' && kw.equip?.alt) opt.push('<p class="col-muted">Coût d\'Equip spécial (voir le texte de la carte) : seule la partie en énergie et en puissance est proposée ; le reste se règle à la main avec « Forcer ».</p>');
    const doms = Object.keys(by).sort();
    const step = (key, d, max, n) => `<span class="pl-step"><button type="button" data-pl="pay" data-k="${key}" data-d="${d}" data-s="-1" data-max="${max}"${n ? '' : ' disabled'}>−</button><b>${n}</b><button type="button" data-pl="pay" data-k="${key}" data-d="${d}" data-s="1" data-max="${max}"${n < max ? '' : ' disabled'}>+</button></span>`;
    const rows = doms.map(d => { const r = by[d], tot = r.ready.length + r.used.length;
      return `<div class="pl-pay-row"><span class="pl-pay-d" style="--d:${domColor(d)}">${ico(LIBD[d]?.icone || '')}${esc(domName(d))}</span>
        <span title="Épuiser : +1 énergie par rune prête">Épuiser ${step('ex', d, r.ready.length, pl.ex[d] || 0)}<small>/${r.ready.length} prête${r.ready.length > 1 ? 's' : ''}</small></span>
        <span title="Recycler (dessous du deck de runes) : +1 puissance ${esc(domName(d))}">Recycler ${step('rc', d, tot, pl.rc[d] || 0)}<small>/${tot}</small></span></div>`; }).join('');
    const reste = poolTxt(b.reste);
    const tname = id => { const x = byId(id); return x ? (x.down && !x.card ? 'Carte face cachée' : esc(card(x.card)?.name_en || '?')) + (x.owner !== me() ? ` <small>(${pseudo(x.owner)})</small>` : '') + (x.owner !== me() && kwn(x, 'deflect') ? ` <small>· Deflect ${kwn(x, 'deflect')}</small>` : '') : '?'; };
    const pool = poolTxt(player(me()));
    const powN = need.choix.n + need.any + Object.values(need.dom).reduce((a, n) => a + n, 0);
    const title = pl.mode === 'cacher' ? 'Cacher' : pl.mode === 'equiper' ? 'Équiper' : pl.mode === 'empower' ? 'Empower' : flowPlay(gc) ? 'Jouer par Flow' : down ? 'Jouer depuis face cachée' : 'Jouer';
    const tags = [kw.reaction ? '[Reaction]' : kw.action ? '[Action]' : '', kw.vision ? '[Vision]' : '', kw.quickdraw ? '[Quick-Draw]' : '', kw.hidden ? '[Hidden]' : '', kw.ambush ? '[Ambush]' : '', kw.deploy ? '[Deploy]' : ''].filter(Boolean).join(' ');
    const note = pl.mode === 'cacher' ? 'Face cachée sur un champ que tu contrôles ; jouable sans son coût, en réaction, à partir du tour suivant.'
      : down ? 'Sans son coût (règle 811.1) ; ses cibles sont sur ce champ.'
      : pl.mode === 'empower' ? 'Capacité posée sur la chaîne (l\'adversaire peut répondre) ; la carte devient Empowered à sa résolution.'
      : flowPlay(gc) ? 'Coût de Flow à la place du coût de la carte ; banni après sa résolution (règle 829).' : '';
    return `<div class="pl-play" role="dialog" aria-label="${title} ${esc(c.name_en)}">
        <div class="pl-play-head"><div class="pl-card">${art(c)}</div>
          <div><b>${title} · ${esc(c.name_en)}</b><span class="col-muted">${KIND[k] || 'Légende'}${tags ? ' · ' + tags : ''}</span>
          <span class="pl-play-cost">Coût : ${chip(need.e, 'colorless')}${powN ? chip(powN, need.choix.doms[0] || Object.keys(need.dom)[0] || 'colorless', true) : ''} <small>${esc(coutTxt(need))}</small></span>
          ${note ? `<span class="col-muted">${note}</span>` : ''}</div></div>
        <div class="pl-play-sec"><h5>${whereH}</h5><div class="pl-play-where">${where}</div></div>
        ${opt.length ? `<div class="pl-play-sec"><h5>Options</h5>${opt.join('')}</div>` : ''}
        <div class="pl-play-sec"><h5>Paiement <button type="button" class="link-btn" data-pl="playauto" title="Revenir à la proposition automatique">Proposition auto</button></h5>
          ${pool ? `<p class="col-muted">Réserve : ${pool}</p>` : ''}
          ${rows || '<p class="col-muted">Aucune rune en jeu.</p>'}
          <p class="pl-play-sum ${b.manque.length ? 'ko' : 'ok'}">${b.manque.length ? 'Il manque ' + b.manque.join(' et ') : 'Coût couvert'}${reste ? ` · reste en réserve : ${reste}` : ''}</p></div>
        ${pl.mode === 'jouer' ? `<div class="pl-play-sec"><h5>Cibles <small>(facultatif)</small></h5>
          <p class="col-muted">Clique des cartes sur le plateau pour les désigner (l'effet s'applique à la main). Une cible adverse avec [Deflect] coûte de la puissance en plus.</p>
          ${pl.tg.length ? `<div class="pl-play-tg">${pl.tg.map(id => `<span class="pl-tgchip">${tname(id)}<button type="button" data-pl="untg" data-id="${id}" title="Retirer">×</button></span>`).join('')}</div>` : ''}</div>` : ''}
        ${why ? `<p class="pl-play-why">${esc(why)}</p>` : ''}
        <div class="jr-actions"><button type="button" class="primary" data-pl="playgo">${why ? title + '…' : title}</button><button type="button" class="pill glass" data-pl="playno">Annuler</button></div></div>`;
  }
  // Geste « Mots-clés (ce tour) » : mot-clé donné ou retiré par un effet appliqué à la main (retiré en fin de tour)
  function kwdEl() {
    const gc = byId(P.kwd); if (!gc) return '';
    return `<div class="pl-modal-bg"><div class="pl-peek pl-kwd" role="dialog" aria-label="Mots-clés">
        <h3>Mots-clés · ${esc(nomCarte(gc))}</h3>
        <p class="col-muted">Pour un effet de carte appliqué à la main : le mot-clé compte pour le moteur jusqu'à la fin du tour.</p>
        ${KWGESTE.map(m => { const n = kwn(gc, m); return `<div class="pl-pay-row"><span><b>${KWLIB[m]}</b>${gc.km?.[m] ? ` <small>(${gc.km[m] > 0 ? '+' : ''}${gc.km[m]} ce tour)</small>` : ''}</span>
          <span class="pl-step"><button type="button" data-pl="kwstep" data-m="${m}" data-s="-1"${n ? '' : ' disabled'}>−</button><b>${KWVAL.includes(m) ? n : n ? 'oui' : 'non'}</b><button type="button" data-pl="kwstep" data-m="${m}" data-s="1"${!KWVAL.includes(m) && n ? ' disabled' : ''}>+</button></span></div>`; }).join('')}
        <div class="jr-actions"><button type="button" class="primary" data-pl="kwdclose">Fermer</button></div></div></div>`;
  }

  // ---------- Aperçu au survol ----------
  let previewFor = null;
  function preview(gc) {
    const box = P.host?.querySelector('.pl-preview'); if (!box) return;
    const c = gc && card(gc.card);
    if (!c || !c.image_url) { box.hidden = true; previewFor = null; return; }
    if (previewFor === gc.id && !box.hidden) return;
    previewFor = gc.id;
    box.innerHTML = `<span class="art big"><img src="${esc(c.image_url)}" alt="" onload="riftImgLoaded(this)"></span><b>${esc(c.name_en)}</b>${gc.exhausted ? '<span class="col-muted">Épuisée</span>' : ''}`;
    box.hidden = false;
    // Placé sur le panneau du suivi du tour (demande de Bastien, 2026-12-13), centré sur lui, sans sortir du plateau
    const side = P.play || (P.asg && asgMine());
    const board = P.host.querySelector('.pl-board'), turn = P.host.querySelector(side ? '.pl-col.right' : '.pl-turnp');
    if (board && turn) {
      const b = board.getBoundingClientRect(), t = turn.getBoundingClientRect(), h = box.offsetHeight;
      box.style.left = (side ? t.right - b.left - box.offsetWidth : t.left - b.left) + 'px';
      box.style.top = Math.max(4, Math.min(b.height - h - 4, t.top - b.top + (t.height - h) / 2)) + 'px';
    }
  }

  function dropTarget(el, gc) {
    const h = el.closest('[data-host]');
    if (h && is(gc, 'gear') && +h.dataset.host !== gc.id) return { host: +h.dataset.host };
    const d = el.closest('[data-drop]');
    return d ? { zone: d.dataset.drop, bf: d.dataset.bf ? +d.dataset.bf : null } : null;
  }
  function allowed(t, gc) {
    if (!t) return false;
    if (t.host) return true;
    if (t.zone === 'chaine') return (['main', 'champion'].includes(gc.zone) || (gc.zone === 'defausse' && K(gc).flow)) && kindOf(card(gc.card)) === 'spell';
    const rune = is(gc, 'rune');
    if (rune) return ['runes', 'deck_runes', 'defausse', 'bannissement'].includes(t.zone);
    if (['runes', 'deck_runes'].includes(t.zone)) return false;
    if (t.zone === 'champion') return !!card(gc.card)?.super_types?.includes('champion');
    return true;
  }
  function onDrop(t, gc) {
    // Étape E1 : Quick-Draw depuis la main sur une unité = jouer et attacher ; équipement en jeu avec [Equip] = payer Equip
    if (t.host && engine() && running()) {
      if (['main', 'champion'].includes(gc.zone) && K(gc).quickdraw) return openPlay(gc, 'base', null, 'jouer', { hote: t.host });
      if (['base', 'champ_bataille'].includes(gc.zone) && !gc.down && K(gc).equip && gc.att !== t.host) return openPlay(gc, gc.zone, gc.bf, 'equiper', { hote: t.host });
    }
    if (t.host) return act('partie_attacher', { p_card: gc.id, p_hote: t.host }, () => { const h = byId(t.host); Object.assign(gc, { att: h.id, zone: h.zone, bf: h.bf, down: false, rev: false }); });
    if (t.zone === gc.zone && (t.bf ?? null) === (gc.bf ?? null) && !gc.att) return;
    // Depuis la main ou la zone du Champion vers le plateau : jouer la carte (paiement), sauf face cachée (geste)
    if (engine() && ['main', 'champion'].includes(gc.zone) && ['base', 'champ_bataille', 'chaine'].includes(t.zone) && kindOf(card(gc.card)))
      return openPlay(gc, t.zone, t.bf);
    if (engine() && gc.zone === 'defausse' && t.zone === 'chaine' && K(gc).flow) return openPlay(gc, 'chaine', null);
    // Unité en jeu vers sa base ou un champ de bataille : déplacement standard (étape D) ; face cachée : geste
    if (engine() && gc.pw != null && ['base', 'champ_bataille'].includes(gc.zone) && ['base', 'champ_bataille'].includes(t.zone))
      return bouger(gc, t.zone, t.bf);
    return move(gc, t.zone, { bf: t.bf, cachee: t.zone === 'champ_bataille' && gc.zone === 'champ_bataille' && gc.down });
  }

  function bind(host) {
    host.addEventListener('dragstart', e => {
      const el = e.target.closest('[data-gc]'); const gc = el && byId(+el.dataset.gc);
      if (!mine(gc) || (gc.zone === 'champ_bataille' && gc.bf == null) || gc.zone === 'legende') { e.preventDefault(); return; }
      dragId = gc.id; closeMenu(); preview(null);
      e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'rift-' + gc.id);
      requestAnimationFrame(() => { el.classList.add('dragging'); host.querySelector('.pl-board')?.classList.add('is-dragging'); });
    });
    host.addEventListener('dragend', () => {
      dragId = null; host.querySelectorAll('.dragging,.over').forEach(x => x.classList.remove('dragging', 'over')); host.querySelector('.pl-board')?.classList.remove('is-dragging');
      if (P.pending) render();
    });
    host.addEventListener('dragover', e => {
      const gc = dragId && byId(dragId); if (!gc) return;
      const t = dropTarget(e.target, gc);
      host.querySelectorAll('.over').forEach(x => x.classList.remove('over'));
      if (!allowed(t, gc)) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      (t.host ? e.target.closest('[data-host]') : e.target.closest('[data-drop]'))?.classList.add('over');
    });
    host.addEventListener('drop', e => {
      const gc = dragId && byId(dragId); if (!gc) return;
      const t = dropTarget(e.target, gc);
      e.preventDefault(); dragId = null;
      if (allowed(t, gc)) onDrop(t, gc); else if (P.pending) render();
    });

    host.addEventListener('click', e => {
      if (e.target.closest('.pl-menu')) { const b = e.target.closest('[data-plm]'); if (b) runMenu(b.dataset.plm); return; }
      if (P.menu) { closeMenu(); return; }
      const t = e.target.closest('[data-pl]');
      if (t) return clickTool(t);
      const mu = e.target.closest('[data-mull]');
      if (mu) { const id = +mu.dataset.mull; if (P.mull.has(id)) P.mull.delete(id); else if (P.mull.size < 2) P.mull.add(id); else window.RIFT.toast('Deux cartes au plus.'); render(); return; }
      if (e.target.closest('.pl-peek')) return;
      const el = e.target.closest('[data-gc]');
      if (el) {
        const gc = byId(+el.dataset.gc); if (!gc) return;
        if (P.play && !e.target.closest('.pl-play')) { if (P.play.mode === 'jouer') toggleTarget(gc); return; }
        if (P.equip) {
          const eq = byId(P.equip);
          if (eq && mine(gc) && is(gc, 'unit') && ['base', 'champ_bataille'].includes(gc.zone) && !gc.down && gc.id !== eq.att) { P.equip = null; openPlay(eq, eq.zone, eq.bf, 'equiper', { hote: gc.id }); }
          return;
        }
        if (disarmFor() && disarmTarget(gc)) { const d = disarmFor(); act('partie_desarmer', { p_src: d.src, p_cible: gc.id, p_force: false }); return; }
        if (P.attach) {
          const g = byId(P.attach);
          if (mine(gc) && is(gc, 'unit') && ['base', 'champ_bataille'].includes(gc.zone) && gc.id !== P.attach && g) {
            P.attach = null;
            act('partie_attacher', { p_card: g.id, p_hote: gc.id }, () => Object.assign(g, { att: gc.id, zone: gc.zone, bf: gc.bf, down: false, rev: false }));
          }
          return;
        }
        if ((e.ctrlKey || e.metaKey || e.shiftKey) && mine(gc) && gc.pw != null && ['base', 'champ_bataille'].includes(gc.zone)) { toggleSel(gc); return; }
        if (mine(gc) && PLATEAU.includes(gc.zone) && !(gc.zone === 'champ_bataille' && gc.bf == null)) exhaust(gc);
        else if (gc.card) C.openCard(gc.card);
        return;
      }
      const p = e.target.closest('[data-pile]');
      if (p) {
        const own = p.dataset.owner === me() && isPlayer() && P.g?.status === 'en_cours', z = p.dataset.pile;
        // Pioche et canalisation sont automatiques : un clic ouvre le menu (effets de cartes) au lieu d'agir tout de suite
        if (z === 'deck' || z === 'deck_runes') { if (own) openMenu(e.clientX, e.clientY, { pile: z }); }
        else { P.viewer = { owner: p.dataset.owner, zone: z }; P.log = null; render(); }
      }
    });
    host.addEventListener('contextmenu', e => {
      const el = e.target.closest('[data-gc]'), p = e.target.closest('[data-pile]');
      if (el && byId(+el.dataset.gc)) { e.preventDefault(); openMenu(e.clientX, e.clientY, { gc: +el.dataset.gc }); }
      else if (p && p.dataset.owner === me() && isPlayer() && P.g?.status === 'en_cours' && pileItems(p.dataset.pile).length) { e.preventDefault(); openMenu(e.clientX, e.clientY, { pile: p.dataset.pile }); }
      else if (P.menu) { e.preventDefault(); closeMenu(); }
    });
    host.addEventListener('mouseover', e => {
      if (dragId) return;
      const mu = e.target.closest('[data-mull]');
      if (mu) { preview(byId(+mu.dataset.mull)); return; }
      const el = e.target.closest('[data-gc],[data-peek]');
      if (!el) { preview(null); return; }
      if (el.dataset.peek) { const x = P.peek?.list?.find(y => y.id === +el.dataset.peek); preview(x && { id: -x.id, card: x.card }); }
      else preview(byId(+el.dataset.gc));
    });
    host.addEventListener('mouseleave', () => preview(null));
  }

  async function clickTool(t) {
    const a = t.dataset.pl, k = P.peek;
    if (a === 'passer') {
      if (!P.passAsk) { P.passAsk = true; render(); clearTimeout(P.passTimer); P.passTimer = setTimeout(() => { P.passAsk = false; render(); }, 3500); return; }
      P.passAsk = false; clearTimeout(P.passTimer);
      return act('partie_passer_tour', {});
    }
    if (a === 'passerprio') {
      if (disarmFor()) { window.RIFT.toast('Disarm : clique d\'abord l\'unité adverse qui perd de la Puissance.'); return; }
      return act('partie_passer', {});
    }
    if (a === 'playopt') {
      const pl = P.play, o = t.dataset.o, gc = byId(pl.id);
      if (o === 'accel') pl.opts.accel = !pl.opts.accel;
      else if (o === 'arme') pl.opts.arme = t.dataset.v ? +t.dataset.v : pl.opts.arme ? null : cards().find(x => mine(x) && ['base', 'champ_bataille'].includes(x.zone) && !x.down && K(x).equip)?.id ?? null;
      else if (o === 'hote') pl.opts.hote = +t.dataset.v;
      else if (o === 'repeat') { const i = +t.dataset.v; pl.opts.repeat = pl.opts.repeat.includes(i) ? pl.opts.repeat.filter(x => x !== i) : [...pl.opts.repeat, i].sort(); }
      if (gc) Object.assign(pl, propose(needOf(pl)));
      render(); return;
    }
    if (a === 'kwstep') return act('partie_motcle', { p_card: P.kwd, p_mot: t.dataset.m, p_delta: +t.dataset.s });
    if (a === 'kwdclose') { P.kwd = null; render(); return; }
    if (a === 'nodisarm') {
      const d = disarmFor(); if (!d) return;
      P.force = { why: 'Disarm est obligatoire quand une unité adverse est sur le champ (règle 831). « Forcer » l\'ignore.', label: 'Forcer : ignorer Disarm',
        run: () => act('partie_desarmer', { p_src: d.src, p_cible: null, p_force: true }, null, true) };
      render(); return;
    }
    if (a === 'asgauto') { P.asg.rep = proposeAsg(); render(); return; }
    if (a === 'asgstep') { const id = t.dataset.id, r = P.asg.rep; r[id] = Math.max(0, (r[id] || 0) + +t.dataset.s); if (!r[id]) delete r[id]; render(); return; }
    if (a === 'asggo') return asgGo(false);
    if (a === 'score') { const r = t.getBoundingClientRect(); return openMenu(r.left, r.top - 90, { pile: 'score' }); }
    if (a === 'xp') { const r = t.getBoundingClientRect(); return openMenu(r.left, r.top - 90, { pile: 'xp' }); }
    if (a === 'vision') { const gc = byId(+t.dataset.id); if (gc) await vision(gc); return; }
    if (a === 'visside') { if (k?.list?.[0]) k.list[0].bas = t.dataset.v === '1'; render(); return; }
    if (a === 'journal' || a === 'histo') { P.log = P.log === a ? null : a; P.viewer = null; render(); return scrollLog(); }
    if (a === 'closelog') { P.log = null; render(); return; }
    if (a === 'noforce') { P.force = null; render(); return; }
    if (a === 'force') {
      const f = P.force; P.force = null; render();
      if (!f.nolog) { const { error } = await sb.rpc('partie_forcer', { p_game: P.g.id, p_raison: f.why }); if (error) { window.RIFT.toast(error.message); return; } }
      return f.run();
    }
    if (a === 'mullclear') { P.mull.clear(); render(); return; }
    if (a === 'playno') { P.play = null; render(); return; }
    if (a === 'playgo') return playGo(false);
    if (a === 'playauto') { Object.assign(P.play, propose(needOf(P.play))); render(); return; }
    if (a === 'playzone') { P.play.zone = t.dataset.z; P.play.bf = t.dataset.bf ? +t.dataset.bf : null; render(); return; }
    if (a === 'pay') {
      const o = P.play[t.dataset.k], d = t.dataset.d, max = +t.dataset.max;
      o[d] = Math.max(0, Math.min(max, (o[d] || 0) + +t.dataset.s)); render(); return;
    }
    if (a === 'untg') { P.play.tg = P.play.tg.filter(i => i !== +t.dataset.id); Object.assign(P.play, propose(needOf(P.play))); render(); return; }
    if (a === 'resoudre') { const gc = byId(+t.dataset.id); if (gc) await resolve(gc); return; }
    if (a === 'mullgo') {
      const ids = [...P.mull]; P.mull.clear();
      const ok = await act('partie_mulligan', { p_cartes: ids });
      if (ok) window.RIFT.toast(ids.length ? `${ids.length} carte${ids.length > 1 ? 's' : ''} remplacée${ids.length > 1 ? 's' : ''}.` : 'Main gardée.');
      return;
    }
    if (['piocher', 'canaliser', 'redresser', 'voir', 'quitter'].includes(a)) return tool(a);
    if (a === 'outils' || a === 'reglages') {
      const r = t.getBoundingClientRect(); P.abandon = false;
      return openMenu(a === 'reglages' ? r.right - 250 : r.left, r.bottom + 6, { pile: a });
    }
    if (a === 'noattach') { P.attach = null; P.equip = null; render(); }
    else if (a === 'closeviewer') { P.viewer = null; render(); }
    else if (a === 'peekno') { P.peek = null; render(); }
    else if (a === 'peekgo') {
      const n = Math.max(1, Math.min(10, parseInt(P.host.querySelector('#plPeekN')?.value, 10) || 3));
      const { data, error } = await sb.rpc('partie_voir_dessus', { p_game: P.g.id, p_n: n });
      if (error) { window.RIFT.toast(error.message); return; }
      P.peek = { n, list: data.map(x => ({ ...x, bas: false })) }; render();
    } else if (a === 'peekup' || a === 'peekdown') {
      const i = +t.dataset.i, j = a === 'peekup' ? i - 1 : i + 1;
      [k.list[i], k.list[j]] = [k.list[j], k.list[i]]; render();
    } else if (a === 'peekside') { k.list[+t.dataset.i].bas = !k.list[+t.dataset.i].bas; render(); }
    else if (a === 'peekok' && k.vision) {
      const rec = !!k.list?.[0]?.bas, id = k.vision; P.peek = null;
      const ok = await act('partie_vision', { p_effet: id, p_recycler: rec, p_force: !!k.forced }, () => { P.st.cards = P.st.cards.filter(x => x.id !== id); }, true);
      if (ok) window.RIFT.toast(rec ? 'Vision : carte du dessus recyclée.' : 'Vision : carte laissée sur le dessus.');
    } else if (a === 'peekok') {
      const dessus = k.list.filter(x => !x.bas).map(x => x.id), dessous = k.list.filter(x => x.bas).map(x => x.id);
      P.peek = null;
      const ok = await act('partie_ranger_dessus', { p_dessus: dessus, p_dessous: dessous });
      if (ok) window.RIFT.toast(dessous.length ? `${dessus.length} dessus, ${dessous.length} dessous.` : 'Cartes remises sur le dessus.');
    }
  }

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !P.host?.isConnected) return;
    if (P.menu) closeMenu();
    else if (P.force) { P.force = null; render(); }
    else if (P.play) { P.play = null; render(); }
    else if (P.log) { P.log = null; render(); }
    else if (P.attach || P.equip) { P.attach = null; P.equip = null; render(); }
    else if (P.kwd) { P.kwd = null; render(); }
    else if (P.peek) { P.peek = null; render(); }
    else if (P.viewer) { P.viewer = null; render(); }
    else if (P.sel.size) { P.sel.clear(); render(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'plPeekN') P.host.querySelector('[data-pl="peekgo"]')?.click(); });

  // ---------- Montage depuis la page Jouer ----------
  window.RIFT.plateau = {
    P,
    // place : élément de la page Jouer qui reçoit le plateau (recréé à chaque rendu de la page) ;
    // le plateau garde son propre élément, et ses écouteurs, d'un rendu à l'autre.
    mount(place, g) {
      const same = P.g?.id === g.id;
      P.g = g;
      if (!P.host) { P.host = document.createElement('div'); P.host.className = 'pl-host'; bind(P.host); }
      place.appendChild(P.host);
      document.body.classList.add('pl-on');            // barre de Rift+ masquée, pas de défilement
      if (!same) { P.st = null; P.players = []; P.seq = -1; P.online = new Set(); P.abandon = false; P.menu = P.attach = P.viewer = P.peek = P.force = P.log = P.play = null; P.mull = new Set(); P.sel = new Set(); P.asg = null; P.passAsk = false; subscribe(g.id); load(); }
      render();
    },
    owns: (id, status) => P.g?.id === id && P.g.status === status && !!P.host?.isConnected,
    unmount() { unsubscribe(); clearTimeout(P.loadTimer); P.g = null; P.st = null; P.online = new Set(); P.host?.remove(); document.body.classList.remove('pl-on'); },
    reload: load,
  };
})();
