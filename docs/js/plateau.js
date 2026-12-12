// Rift+ — plateau de jeu en ligne, étape 2 (2026-12-12) : le plateau.
// Choix de Bastien : disposition classique (adversaire en haut, les 2 champs de bataille au milieu, ta main en bas) ;
// glisser-déposer pour déplacer, clic = épuiser / redresser, clic droit = menu ; chacun ne touche que ses cartes ;
// pioche, canalisation, cartes face cachée, équipements attachés, voir le dessus du deck, révéler une carte de la main.
// Pas de moteur de règles : les joueurs appliquent les règles eux-mêmes.
// L'état vient de la base (partie_etat, supabase/migration_plateau_jeu.sql) ; chaque action passe par une fonction
// de la base, et la page se met à jour quand game_sync.seq change (Supabase Realtime).
(() => {
  const { sb } = window.RIFT;
  const C = window.RIFT.cartes;
  const esc = C.esc;

  let dragId = null;   // carte en cours de glisser
  const P = { g: null, host: null, st: null, players: [], seq: -1, channel: null, menu: null, attach: null, viewer: null, peek: null, busy: 0, loadTimer: null };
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

  // ---------- Données ----------
  async function load() {
    const id = P.g?.id; if (!id) return;
    const [st, pl] = await Promise.all([
      sb.rpc('partie_etat', { p_game: id }),
      sb.from('game_players').select('user_id,seat,deck_count,rune_deck_count,hand_count,points').eq('game_id', id),
    ]);
    if (P.g?.id !== id) return;
    if (st.error) { window.RIFT.toast('Plateau illisible : ' + st.error.message); return; }
    if (pl.error) { window.RIFT.toast('Joueurs illisibles : ' + pl.error.message); return; }
    P.st = st.data; P.seq = st.data.seq; P.players = pl.data;
    render();
  }
  const loadSoon = () => { clearTimeout(P.loadTimer); P.loadTimer = setTimeout(load, 120); };

  function subscribe(id) {
    unsubscribe();
    P.channel = sb.channel('rift-plateau-' + id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_sync', filter: 'game_id=eq.' + id },
        m => { if (!P.busy && (m.new?.seq ?? Infinity) > P.seq) loadSoon(); })
      .subscribe(status => { if (status === 'SUBSCRIBED') loadSoon(); });   // reprise après une coupure
  }
  function unsubscribe() { if (P.channel) { sb.removeChannel(P.channel); P.channel = null; } }

  // Action : changement local immédiat, puis appel à la base ; état relu à la fin (ou en cas d'erreur).
  async function act(fn, args, local) {
    closeMenu();
    if (local) { local(); render(); }
    P.busy++;
    const { data, error } = await sb.rpc(fn, { p_game: P.g.id, ...args });
    P.busy--;
    if (error) window.RIFT.toast(error.message);
    if (!P.busy) await load();
    return error ? null : (data ?? true);
  }
  const move = (gc, zone, o = {}) => act('partie_deplacer',
    { p_card: gc.id, p_zone: zone, p_bf: o.bf ?? null, p_dessous: o.dessous ?? true, p_cachee: !!o.cachee },
    () => {
      const board = ['base', 'champ_bataille'].includes(zone);
      if (zone === 'deck' || zone === 'deck_runes') P.st.cards = P.st.cards.filter(c => c !== gc);
      else Object.assign(gc, { zone, bf: zone === 'champ_bataille' ? o.bf : null, att: null, down: !!o.cachee, rev: false, pos: 1e9,
        exhausted: board || ['runes', 'champion'].includes(zone) ? gc.exhausted : false });
      for (const x of cards().filter(c => c.att === gc.id)) Object.assign(x, board ? { zone, bf: gc.bf } : { zone: 'base', bf: null, att: null });
    });
  const exhaust = gc => act('partie_epuiser', { p_card: gc.id, p_epuise: !gc.exhausted }, () => { gc.exhausted = !gc.exhausted; });

  // ---------- Rendu ----------
  const art = (c, cls = '') => `<span class="art ${cls}${c?.image_url ? '' : ' noimg'}">${c?.image_url ? `<img src="${esc(C.thumb(c.image_url))}" data-full="${esc(c.image_url)}" alt="" loading="lazy" draggable="false" onerror="riftImgFallback(this)" onload="riftImgLoaded(this)">` : ''}<span class="pl-name">${esc(c?.name_en || '')}</span></span>`;
  const back = (cls = '') => `<span class="pl-back ${cls}"><b>R+</b></span>`;

  function cardEl(gc, extra = '') {
    const c = card(gc.card), own = mine(gc), hidden = gc.down && !gc.card;
    const cls = ['pl-card', gc.exhausted ? 'ex' : '', gc.down ? 'down' : '', own ? 'own' : '', P.attach && own && is(gc, 'unit') && ['base', 'champ_bataille'].includes(gc.zone) && gc.id !== P.attach ? 'target' : ''].join(' ');
    const label = hidden ? 'Carte face cachée' : (c?.name_en || 'Carte');
    return `<div class="${cls}" data-gc="${gc.id}"${own ? ' draggable="true"' : ''} title="${esc(label)}${gc.exhausted ? ' (épuisée)' : ''}">
        <div class="pl-turn">${hidden ? back() : art(c)}${gc.down && gc.card ? '<span class="pl-flag">Cachée</span>' : ''}${gc.rev ? `<span class="pl-flag">${gc.owner === me() ? 'Montrée' : 'Révélée'}</span>` : ''}${extra}</div>
      </div>`;
  }
  // Unité avec ses équipements attachés
  function unitEl(gc) {
    const gears = cards().filter(x => x.att === gc.id);
    const host = mine(gc) && is(gc, 'unit') ? ` data-host="${gc.id}"` : '';
    return `<div class="pl-unit${gears.length ? ' geared' : ''}"${host}>${cardEl(gc)}${gears.map(x => `<div class="pl-gear">${cardEl(x)}</div>`).join('')}</div>`;
  }
  const units = list => list.filter(x => !x.att || !byId(x.att) || byId(x.att).zone !== x.zone).map(unitEl).join('');

  function pile(owner, zone, n, label) {
    const own = owner === me() && isPlayer() && P.g?.status === 'en_cours';
    const list = of(owner, zone), top = list[list.length - 1];
    const count = zone === 'deck' || zone === 'deck_runes' ? n : list.length;
    const face = zone === 'deck' ? back() : zone === 'deck_runes' ? back('rune') : top ? (top.card ? art(card(top.card)) : back()) : '<span class="pl-empty"></span>';
    const act = own ? (zone === 'deck' ? 'Clic : piocher · clic droit : menu' : zone === 'deck_runes' ? 'Clic : canaliser' : 'Clic : voir les cartes') : (zone.startsWith('deck') ? '' : 'Clic : voir les cartes');
    return `<div class="pl-pile${own ? ' own' : ''}" data-pile="${zone}" data-owner="${owner}"${own ? ` data-drop="${zone}"` : ''} title="${label}${act ? ' — ' + act : ''}">
        <div class="pl-pile-face">${face}</div><span class="pl-pile-n">${count}</span><span class="pl-pile-l">${label}</span></div>`;
  }

  function side(owner, pos) {
    const own = owner === me() && isPlayer();
    const p = player(owner), drop = z => own && P.g?.status === 'en_cours' ? ` data-drop="${z}"` : '';
    const legend = of(owner, 'legende'), champ = of(owner, 'champion');
    const hand = of(owner, 'main');
    const hidden = Math.max(0, (p.hand_count || 0) - (own ? 0 : hand.length));
    const handRow = own
      ? `<div class="pl-hand"${drop('main')}><span class="pl-zl">Ta main · ${hand.length}</span><div class="pl-row">${hand.map(x => cardEl(x)).join('') || '<span class="pl-hint">Main vide</span>'}</div></div>`
      : `<div class="pl-hand opp"><span class="pl-zl">Main de ${pseudo(owner)} · ${p.hand_count || 0}</span><div class="pl-row">${hand.map(x => cardEl(x)).join('')}${Array.from({ length: hidden }, () => `<div class="pl-card mini">${back()}</div>`).join('')}</div></div>`;
    const zones = `<div class="pl-zones">
        <div class="pl-z pl-fixed"><span class="pl-zl">Légende</span><div class="pl-row">${legend.map(x => cardEl(x)).join('')}</div></div>
        <div class="pl-z pl-fixed"${drop('champion')}><span class="pl-zl">Champion</span><div class="pl-row">${champ.map(unitEl).join('') || '<span class="pl-hint">—</span>'}</div></div>
        <div class="pl-z pl-base"${drop('base')}><span class="pl-zl">Base${own ? '' : ' de ' + pseudo(owner)}</span><div class="pl-row">${units(of(owner, 'base')) || '<span class="pl-hint">Vide</span>'}</div></div>
        <div class="pl-z pl-runes"${drop('runes')}><span class="pl-zl">Runes · ${of(owner, 'runes').filter(x => !x.exhausted).length} / ${of(owner, 'runes').length} prêtes</span><div class="pl-row">${of(owner, 'runes').map(x => cardEl(x)).join('') || '<span class="pl-hint">—</span>'}</div></div>
        <div class="pl-piles">${pile(owner, 'deck', p.deck_count || 0, 'Deck')}${pile(owner, 'deck_runes', p.rune_deck_count || 0, 'Runes')}${pile(owner, 'defausse', 0, 'Défausse')}${pile(owner, 'bannissement', 0, 'Bannis')}</div>
      </div>`;
    const head = `<div class="pl-who"><span class="who"><i class="dot" style="--d:${esc(profile(owner)?.couleur || 'var(--line)')}"></i>${pseudo(owner)}</span>${own ? '<span class="num">toi</span>' : ''}${P.g.first_player === owner ? '<span class="dk-badge legal">A commencé</span>' : ''}</div>`;
    return `<div class="pl-side ${pos}">${pos === 'top' ? head + handRow + zones : head + zones + handRow}</div>`;
  }

  function bfCol(bf, i) {
    const b = bottomId(), t = topId(), at = owner => of(owner, 'champ_bataille').filter(x => x.bf === bf.id);
    const drop = isPlayer() && P.g?.status === 'en_cours' ? ` data-drop="champ_bataille" data-bf="${bf.id}"` : '';
    return `<div class="pl-bf"${drop}>
        <div class="pl-row pl-bf-units top">${units(at(t))}</div>
        <div class="pl-bf-card"><div class="pl-card bfc" data-gc="${bf.id}" title="${esc(card(bf.card)?.name_en || '')}">${art(card(bf.card), 'big')}</div><span class="pl-zl">${bfLabel(bf)} · apporté par ${pseudo(bf.owner)}</span></div>
        <div class="pl-row pl-bf-units bottom">${units(at(b))}</div>
      </div>`;
  }

  function toolbar() {
    if (!isPlayer() || P.g?.status !== 'en_cours') return `<div class="pl-tools"><span class="col-muted">${isPlayer() ? 'Partie terminée : plateau figé.' : 'Tu regardes : la main et les decks restent cachés.'}</span></div>`;
    return `<div class="pl-tools">
        <button type="button" class="pill glass" data-pl="piocher">Piocher</button>
        <button type="button" class="pill glass" data-pl="canaliser">Canaliser une rune</button>
        <button type="button" class="pill glass" data-pl="redresser">Redresser tout</button>
        <button type="button" class="pill glass" data-pl="voir">Voir le dessus du deck</button>
        <span class="col-muted pl-help">Glisser pour déplacer · clic : épuiser / redresser · clic droit : menu</span>
      </div>`;
  }

  function render() {
    const host = P.host; if (!host || !host.isConnected) return;
    if (dragId) { P.pending = true; return; }       // pas de nouveau rendu pendant un glisser (il serait annulé)
    P.pending = false;
    if (!P.st) { host.innerHTML = '<p class="count">Chargement du plateau…</p>'; return; }
    const bfs = battlefields();
    host.innerHTML = `${toolbar()}
      ${P.attach ? `<div class="pl-attach glass">Clique sur une de tes unités pour y attacher <b>${esc(card(byId(P.attach)?.card)?.name_en || 'l\'équipement')}</b>. <button type="button" class="link-btn" data-pl="noattach">Annuler (Échap)</button></div>` : ''}
      <div class="pl">
        ${side(topId(), 'top')}
        <div class="pl-bfs">${bfs.map(bfCol).join('')}</div>
        ${side(bottomId(), 'bottom')}
      </div>
      <aside class="pl-preview glass" hidden></aside>
      ${P.viewer ? viewerEl() : ''}${P.peek ? peekEl() : ''}${P.menu ? menuEl() : ''}`;
  }

  // ---------- Défausse et bannissement : liste des cartes ----------
  function viewerEl() {
    const { owner, zone } = P.viewer, list = of(owner, zone).slice().reverse();
    return `<div class="pl-viewer glass" role="dialog" aria-label="${ZONE[zone]}">
        <div class="pl-viewer-top"><b>${zone === 'defausse' ? 'Défausse' : 'Bannissement'} de ${pseudo(owner)} · ${list.length}</b><button type="button" class="link-btn" data-pl="closeviewer">Fermer</button></div>
        <p class="col-muted">${owner === me() && isPlayer() ? 'Glisse une carte vers le plateau ou clic droit pour le menu.' : 'Dernière carte arrivée en premier.'}</p>
        <div class="pl-row wrap">${list.map(x => cardEl(x)).join('') || '<span class="pl-hint">Aucune carte</span>'}</div></div>`;
  }

  // ---------- Voir le dessus du deck ----------
  function peekEl() {
    const k = P.peek;
    if (!k.list) return `<div class="pl-modal-bg"><div class="pl-peek glass" role="dialog">
        <h3>Voir le dessus du deck</h3><label class="pl-n">Nombre de cartes <input type="number" id="plPeekN" min="1" max="10" value="${k.n || 3}"></label>
        <div class="jr-actions"><button type="button" class="primary" data-pl="peekgo">Regarder</button><button type="button" class="pill glass" data-pl="peekno">Annuler</button></div></div></div>`;
    return `<div class="pl-modal-bg"><div class="pl-peek glass" role="dialog">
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
    if (!own) return it;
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
    if (z !== 'base') it.push([z === 'main' ? 'Jouer en base' : 'Vers la base', 'to:base']);
    bfs.forEach(bf => { if (!(z === 'champ_bataille' && gc.bf === bf.id)) it.push([`Sur ${bfLabel(bf)}`, 'bf:' + bf.id]); });
    if (z === 'main' || (z === 'champ_bataille' && !gc.down)) bfs.forEach(bf => it.push([`Face cachée sur ${bfLabel(bf)}`, 'hide:' + bf.id]));
    if (is(gc, 'gear')) {
      if (gc.att) it.push(['Détacher', 'detach']);
      else if (cards().some(x => mine(x) && is(x, 'unit') && ['base', 'champ_bataille'].includes(x.zone))) it.push(['Attacher à une unité…', 'attach']);
    }
    if (c?.super_types?.includes('champion') && z !== 'champion') it.push(['Remettre en zone Champion', 'to:champion']);
    if (z !== 'main') it.push(['Vers la main', 'to:main']);
    if (z !== 'defausse') it.push(['Défausser', 'to:defausse']);
    if (z !== 'bannissement') it.push(['Bannir', 'to:bannissement']);
    it.push(['Dessus du deck', 'to:deck:dessus'], ['Dessous du deck', 'to:deck:dessous']);
    return it;
  }
  function pileItems(zone) {
    if (zone === 'deck') return [['Piocher', 'piocher'], ['Voir le dessus du deck…', 'voir']];
    if (zone === 'deck_runes') return [['Canaliser une rune', 'canaliser']];
    return [];
  }
  function menuEl() {
    const m = P.menu, items = m.gc ? menuItems(byId(m.gc) || {}) : pileItems(m.pile);
    if (!items.length) return '';
    return `<div class="pl-menu glass" role="menu" style="left:${m.x}px;top:${m.y}px">${items.map(([l, a]) => `<button type="button" role="menuitem" data-plm="${a}">${l}</button>`).join('')}</div>`;
  }
  function openMenu(x, y, o) {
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
    else if (k === 'exhaust') await exhaust(gc);
    else if (k === 'flip') await act('partie_retourner', { p_card: gc.id }, () => { gc.down = false; });
    else if (k === 'reveal') await act('partie_reveler', { p_card: gc.id, p_montre: !gc.rev }, () => { gc.rev = !gc.rev; });
    else if (k === 'to') await move(gc, v, { dessous: w !== 'dessus' });
    else if (k === 'bf') await move(gc, 'champ_bataille', { bf: +v, cachee: gc.down && gc.zone === 'champ_bataille' });
    else if (k === 'hide') await move(gc, 'champ_bataille', { bf: +v, cachee: true });
    else if (k === 'detach') await act('partie_attacher', { p_card: gc.id, p_hote: null }, () => { gc.att = null; });
    else if (k === 'attach') { P.attach = gc.id; render(); }
  }

  async function tool(a) {
    if (a === 'piocher') await act('partie_piocher', {});
    else if (a === 'canaliser') await act('partie_canaliser', {});
    else if (a === 'redresser') await act('partie_redresser_tout', {}, () => cards().forEach(c => { if (c.owner === me()) c.exhausted = false; }));
    else if (a === 'voir') { P.peek = { n: 3 }; render(); setTimeout(() => P.host.querySelector('#plPeekN')?.select(), 0); }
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
    const rune = is(gc, 'rune');
    if (rune) return ['runes', 'deck_runes', 'defausse', 'bannissement'].includes(t.zone);
    if (['runes', 'deck_runes'].includes(t.zone)) return false;
    if (t.zone === 'champion') return !!card(gc.card)?.super_types?.includes('champion');
    return true;
  }
  function onDrop(t, gc) {
    if (t.host) return act('partie_attacher', { p_card: gc.id, p_hote: t.host }, () => { const h = byId(t.host); Object.assign(gc, { att: h.id, zone: h.zone, bf: h.bf, down: false, rev: false }); });
    if (t.zone === gc.zone && (t.bf ?? null) === (gc.bf ?? null) && !gc.att) return;
    return move(gc, t.zone, { bf: t.bf, cachee: t.zone === 'champ_bataille' && gc.zone === 'champ_bataille' && gc.down });
  }

  function bind(host) {
    host.addEventListener('dragstart', e => {
      const el = e.target.closest('[data-gc]'); const gc = el && byId(+el.dataset.gc);
      if (!mine(gc) || (gc.zone === 'champ_bataille' && gc.bf == null) || gc.zone === 'legende') { e.preventDefault(); return; }
      dragId = gc.id; closeMenu(); preview(null);
      e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'rift-' + gc.id);
      requestAnimationFrame(() => { el.classList.add('dragging'); host.querySelector('.pl')?.classList.add('is-dragging'); });
    });
    host.addEventListener('dragend', () => {
      dragId = null; host.querySelectorAll('.dragging,.over').forEach(x => x.classList.remove('dragging', 'over')); host.querySelector('.pl')?.classList.remove('is-dragging');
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
      if (e.target.closest('.pl-peek')) return;
      const el = e.target.closest('[data-gc]');
      if (el) {
        const gc = byId(+el.dataset.gc); if (!gc) return;
        if (P.attach) {
          const g = byId(P.attach);
          if (mine(gc) && is(gc, 'unit') && ['base', 'champ_bataille'].includes(gc.zone) && gc.id !== P.attach && g) {
            P.attach = null;
            act('partie_attacher', { p_card: g.id, p_hote: gc.id }, () => Object.assign(g, { att: gc.id, zone: gc.zone, bf: gc.bf, down: false, rev: false }));
          }
          return;
        }
        if (mine(gc) && PLATEAU.includes(gc.zone) && !(gc.zone === 'champ_bataille' && gc.bf == null)) exhaust(gc);
        else if (gc.card) C.openCard(gc.card);
        return;
      }
      const p = e.target.closest('[data-pile]');
      if (p) {
        const own = p.dataset.owner === me() && isPlayer() && P.g?.status === 'en_cours', z = p.dataset.pile;
        if (z === 'deck') { if (own) tool('piocher'); }
        else if (z === 'deck_runes') { if (own) tool('canaliser'); }
        else { P.viewer = { owner: p.dataset.owner, zone: z }; render(); }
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
      const el = e.target.closest('[data-gc],[data-peek]');
      if (!el) { preview(null); return; }
      if (el.dataset.peek) { const x = P.peek?.list?.find(y => y.id === +el.dataset.peek); preview(x && { id: -x.id, card: x.card }); }
      else preview(byId(+el.dataset.gc));
    });
    host.addEventListener('mouseleave', () => preview(null));
  }

  async function clickTool(t) {
    const a = t.dataset.pl, k = P.peek;
    if (['piocher', 'canaliser', 'redresser', 'voir'].includes(a)) return tool(a);
    if (a === 'noattach') { P.attach = null; render(); }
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
    else if (a === 'peekok') {
      const dessus = k.list.filter(x => !x.bas).map(x => x.id), dessous = k.list.filter(x => x.bas).map(x => x.id);
      P.peek = null;
      const ok = await act('partie_ranger_dessus', { p_dessus: dessus, p_dessous: dessous });
      if (ok) window.RIFT.toast(dessous.length ? `${dessus.length} dessus, ${dessous.length} dessous.` : 'Cartes remises sur le dessus.');
    }
  }

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !P.host?.isConnected) return;
    if (P.menu) closeMenu();
    else if (P.attach) { P.attach = null; render(); }
    else if (P.peek) { P.peek = null; render(); }
    else if (P.viewer) { P.viewer = null; render(); }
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
      if (!same) { P.st = null; P.players = []; P.seq = -1; P.menu = P.attach = P.viewer = P.peek = null; subscribe(g.id); load(); }
      render();
    },
    owns: (id, status) => P.g?.id === id && P.g.status === status && !!P.host?.isConnected,
    unmount() { unsubscribe(); clearTimeout(P.loadTimer); P.g = null; P.st = null; P.host?.remove(); },
    reload: load,
  };
})();
