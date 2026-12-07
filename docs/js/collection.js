// Rift+ — page Collection : vue d'ensemble, inventaire, comparaison des 4 joueurs.
// La saisie des quantités se fait dans la fiche carte (choix de Bastien, phase 6).
(() => {
  const { $ } = window.RIFT;
  const C = window.RIFT.cartes;
  const LIB = window.LIB;
  const PAGE = 96;
  const V = { tab: 'apercu', player: null, view: 'possedees', q: '', set: '', sort: 'valeur', shown: 0, list: [] };

  const pct = (a, b) => (b ? Math.floor((a / b) * 1000) / 10 : 0);
  const pctTxt = v => v.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %';
  const nb = n => n.toLocaleString('fr-FR');
  const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const isBase = c => c.variant === 'normale' && c.origine === 'riot';
  const profile = id => C.S.profiles.find(p => p.id === id);

  // Prix unitaire d'une finition ; à défaut, celui de l'autre finition (signalé comme estimation)
  function unitPrice(c, f) {
    const own = c.prices[f]?.trend_eur, other = c.prices[f === 'foil' ? 'normale' : 'foil']?.trend_eur;
    return own != null ? { v: +own, est: false } : other != null ? { v: +other, est: true } : null;
  }

  // Statistiques d'un joueur
  function stats(user) {
    const S = C.S, mine = S.col[user] || {};
    const st = { value: 0, copies: 0, distinct: 0, foil: 0, noPrice: 0, estimated: 0, base: 0, baseOwned: 0, sets: {}, rarity: {}, specials: {}, top: [] };
    for (const c of S.cards) {
      const q = mine[c.id], n = q ? q.normale + q.foil : 0;
      if (isBase(c)) {
        st.base++;
        const s = (st.sets[c.set_code] ||= { total: 0, owned: 0 }); s.total++;
        if (n) { st.baseOwned++; s.owned++; }
      } else {
        const k = c.origine === 'rifthunt' ? 'promo' : c.variant;
        const sp = (st.specials[k] ||= { total: 0, owned: 0 }); sp.total++; if (n) sp.owned++;
      }
      if (!n) continue;
      st.copies += n; st.distinct++; st.foil += q.foil;
      st.rarity[c.rarity] = (st.rarity[c.rarity] || 0) + n;
      for (const f of ['normale', 'foil']) {
        if (!q[f]) continue;
        const p = unitPrice(c, f);
        if (!p) { st.noPrice += q[f]; continue; }
        st.value += p.v * q[f]; if (p.est) st.estimated += q[f];
        st.top.push({ c, f, unit: p.v, n: q[f] });
      }
    }
    st.top.sort((a, b) => b.unit - a.unit);
    return st;
  }

  // ---------- Éléments ----------
  const panel = (title, body, cls = '') => `<section class="glass col-panel ${cls}"><h2>${title}</h2>${body}</section>`;
  const bar = (label, n, total, color) => `<div class="col-bar"><div class="col-line"><span>${label}</span><span class="num">${nb(n)} / ${nb(total)} · ${pctTxt(pct(n, total))}</span></div>
    <div class="col-track" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${n}" aria-label="${C.esc(String(label).replace(/<[^>]+>/g, ''))}"><i style="width:${pct(n, total)}%${color ? ';background:' + color : ''}"></i></div></div>`;
  const who = p => `<span class="who"><i class="dot" style="--d:${C.esc(p.couleur)}"></i>${C.esc(p.pseudo)}</span>`;
  const sortedSets = () => Object.values(C.S.sets).filter(s => s.origine === 'riot').sort((a, b) => (a.release_date || '').localeCompare(b.release_date || '') || a.code.localeCompare(b.code));

  function kpis(st) {
    const k = [
      ['Valeur totale', C.euro(st.value), st.noPrice ? `${nb(st.noPrice)} exemplaire${st.noPrice > 1 ? 's' : ''} sans prix` : 'Prix tendance du jour'],
      ['Exemplaires', nb(st.copies), `dont ${nb(st.foil)} foil`],
      ['Cartes différentes', nb(st.distinct), 'Toutes versions'],
      ['Progression', pctTxt(pct(st.baseOwned, st.base)), `${nb(st.base - st.baseOwned)} cartes de base manquantes`],
    ];
    return `<div class="col-kpis">${k.map(([l, v, d]) => `<div class="glass col-panel"><small>${l}</small><strong>${v}</strong><small>${d}</small></div>`).join('')}</div>`;
  }

  function apercu() {
    const st = stats(V.player), me = V.player === C.uid();
    if (!st.copies) {
      return kpis(st) + panel('Collection vide', me
        ? `<p class="col-muted">Ouvre une carte depuis la page <a href="#/cartes">Cartes</a> et utilise les boutons − / + de l'onglet Général pour saisir tes exemplaires, en normal et en foil.</p>`
        : `<p class="col-muted">${C.esc(profile(V.player)?.pseudo || 'Ce joueur')} n'a encore saisi aucune carte.</p>`);
    }
    const sets = sortedSets().map(s => bar(`${C.esc(s.name_fr)} <small>${C.esc(s.code)}</small>`, st.sets[s.code]?.owned || 0, st.sets[s.code]?.total || 0)).join('');
    const spLabels = { alt_art: 'Illustrations alternatives', overnumbered: 'Overnumbered', signee: 'Signées', speciale: 'Spéciales', promo: 'Promos hors galerie' };
    const specials = Object.keys(spLabels).filter(k => st.specials[k]).map(k => bar(spLabels[k], st.specials[k].owned, st.specials[k].total)).join('');
    const rar = LIB.ordreRaretes.filter(r => st.rarity[r]).map(r => bar(C.esc(LIB.raretes[r]), st.rarity[r], st.copies)).join('');
    const top = st.top.slice(0, 6).map(t => `<div class="col-entry"><button type="button" class="col-smallart" data-card="${C.esc(t.c.id)}" aria-label="Ouvrir ${C.esc(t.c.name_en)}"><span class="art">${t.c.image_url ? `<img src="${C.esc(C.thumb(t.c.image_url))}" alt="" loading="lazy">` : ''}</span></button>
      <span class="col-entry-name"><b>${C.esc(t.c.name_en)}</b><small>${C.esc(t.c.public_code || t.c.id)} · ${C.esc(LIB.variantes[t.c.variant])}${t.f === 'foil' ? ' · foil' : ''} · ×${t.n}</small></span><span class="num">${C.euro(t.unit)}</span></div>`).join('');
    return kpis(st)
      + panel('Évolution de la valeur', '<div id="colHistory"><p class="col-muted">Chargement…</p></div>')
      + `<div class="col-pair">${panel('Progression par extension', sets + '<p class="col-muted">Cartes de base de la galerie officielle (version normale).</p>')}${panel('Versions spéciales', specials + '<p class="col-muted">Références distinctes possédées, hors progression.</p>')}</div>`
      + `<div class="col-pair">${panel('Répartition par rareté', rar + '<p class="col-muted">Part des exemplaires.</p>')}${panel('Cartes les plus précieuses', top + (st.estimated ? `<p class="col-muted">${nb(st.estimated)} exemplaire(s) évalué(s) au prix de l'autre finition, faute de prix pour la leur.</p>` : ''))}</div>`;
  }

  // ---------- Évolution de la valeur (relevé chaque nuit par le script, phase 8) ----------
  async function loadHistory(user) {
    const { data, error } = await window.RIFT.sb.from('collection_value_history').select('snapshot_date,value_eur').eq('user_id', user).order('snapshot_date');
    const el = $('#colHistory');
    if (!el || V.player !== user || V.tab !== 'apercu') return;
    if (error) { el.innerHTML = '<p class="col-muted">Données indisponibles (erreur de lecture).</p>'; return; }
    if (data.length < 2) {
      el.innerHTML = `<p class="col-muted">Données indisponibles : ${data.length ? `premier relevé le ${C.dateFr(data[0].snapshot_date)} (${C.euro(+data[0].value_eur)}). ` : ''}La valeur est relevée chaque nuit au prix tendance du jour ; la courbe apparaît dès le deuxième relevé.</p>`;
      return;
    }
    const W = 640, H = 180, L = 56, R = 12, T = 12, B = 28, n = data.length;
    const vals = data.map(d => +d.value_eur);
    let lo = Math.min(...vals), hi = Math.max(...vals); if (hi === lo) { lo = Math.max(0, lo - 1); hi += 1; }
    const x = i => L + (i / (n - 1)) * (W - L - R), y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const first = vals[0], last = vals[n - 1], diff = last - first;
    el.innerHTML = `<svg class="chart wide" viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution de la valeur de la collection en euros">
      ${[lo, (lo + hi) / 2, hi].map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="grid-line"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${C.euro(t)}</text>`).join('')}
      <text x="${L}" y="${H - 8}">${C.dateFr(data[0].snapshot_date)}</text><text x="${W - R}" y="${H - 8}" text-anchor="end">${C.dateFr(data[n - 1].snapshot_date)}</text>
      <polyline class="line normale" points="${vals.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>
    </svg><p class="col-muted">${n} relevés · ${diff >= 0 ? '+' : '−'}${C.euro(Math.abs(diff))} depuis le ${C.dateFr(data[0].snapshot_date)}. Relevé chaque nuit ; la valeur affichée en haut utilise les prix du jour et les quantités actuelles.</p>`;
  }

  // ---------- Inventaire ----------
  const VIEWS = { possedees: 'Possédées', manquantes: 'Manquantes', doublons: 'Doublons', toutes: 'Toutes' };
  const totalOf = id => C.qtyOf(V.player, id, 'normale') + C.qtyOf(V.player, id, 'foil');
  function valueOf(c) {
    let v = 0;
    for (const f of ['normale', 'foil']) { const n = C.qtyOf(V.player, c.id, f), p = n && unitPrice(c, f); if (p) v += p.v * n; }
    return v;
  }
  const ISORTS = {
    valeur: (a, b) => valueOf(b) - valueOf(a) || (b.price ?? -1) - (a.price ?? -1) || a.name_en.localeCompare(b.name_en),
    quantite: (a, b) => totalOf(b) - totalOf(a) || a.name_en.localeCompare(b.name_en),
    nom: C.SORTS.name,
    ref: C.SORTS.ref,
  };
  function inventaireShell() {
    const sets = Object.values(C.S.sets).sort((a, b) => (a.origine === b.origine ? 0 : a.origine === 'riot' ? -1 : 1) || (b.release_date || '').localeCompare(a.release_date || ''));
    return `<div class="toolbar">
      <label class="search glass"><svg><use href="#ico-search"/></svg><input id="colSearch" type="search" placeholder="Rechercher dans la collection…" aria-label="Rechercher dans la collection" autocomplete="off" value="${C.esc(V.q)}"></label>
      <label class="pill glass"><select id="colSet" aria-label="Extension"><option value="">Toutes les extensions</option>${sets.map(s => `<option value="${C.esc(s.code)}"${V.set === s.code ? ' selected' : ''}>${C.esc(s.name_fr)} (${C.esc(s.code)})</option>`).join('')}</select></label>
      <label class="pill glass sort"><svg><use href="#ico-sort"/></svg><select id="colSort" aria-label="Trier">${[['valeur', 'Valeur ↓'], ['quantite', 'Quantité ↓'], ['nom', 'Nom A–Z'], ['ref', 'Référence']].map(([v, l]) => `<option value="${v}"${V.sort === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <div class="col-views" role="group" aria-label="Cartes affichées">${Object.entries(VIEWS).map(([k, l]) => `<button type="button" data-colview="${k}" aria-pressed="${V.view === k}">${l}</button>`).join('')}</div>
    <div class="results"><span id="colCount" class="count" aria-live="polite"></span></div>
    <div class="grid col-grid" id="colGrid"></div>
    <div class="more-wrap"><button type="button" class="pill glass" id="colMore" hidden>Afficher plus</button></div>`;
  }
  function inventaireList() {
    const words = norm(V.q).split(/\s+/).filter(Boolean);
    V.list = C.S.cards.filter(c => {
      const n = totalOf(c.id);
      if (V.view === 'possedees' && !n) return false;
      if (V.view === 'manquantes' && (n || !isBase(c))) return false;
      if (V.view === 'doublons' && n < 2) return false;
      if (V.set && c.set_code !== V.set) return false;
      for (const w of words) if (!c.hay.includes(w)) return false;
      return true;
    }).sort(ISORTS[V.sort] || ISORTS.valeur);
    V.shown = 0;
    $('#colGrid').innerHTML = V.list.length ? '' : `<p class="empty">${V.view === 'manquantes' ? 'Aucune carte de base manquante pour ces critères.' : 'Aucune carte pour ces critères.'}</p>`;
    $('#colCount').textContent = `${nb(V.list.length)} carte${V.list.length > 1 ? 's' : ''}${V.view === 'manquantes' ? ' de base manquante' + (V.list.length > 1 ? 's' : '') : ''}`;
    inventaireMore();
  }
  function tile(c) {
    const qn = C.qtyOf(V.player, c.id, 'normale'), qf = C.qtyOf(V.player, c.id, 'foil'), n = qn + qf;
    const v = valueOf(c);
    return `<button class="card" data-card="${C.esc(c.id)}" type="button">
      <div class="art">${c.image_url ? `<img src="${C.esc(C.thumb(c.image_url))}" data-full="${C.esc(c.image_url)}" alt="" loading="lazy" decoding="async" onerror="riftImgFallback(this)" onload="riftImgLoaded(this)">` : ''}
        <div class="art-mark"><span>Image indisponible</span></div></div>
      <div class="meta">
        <div class="card-stats"><span class="qty${n ? '' : ' zero'}" title="${nb(qn)} normale${qn > 1 ? 's' : ''}, ${nb(qf)} foil">×${n}${qf ? `<small> dont ${qf} F</small>` : ''}</span><span class="value" title="${n ? 'Valeur des exemplaires' : 'Prix tendance'}">${n ? C.euro(v) : C.euro(c.price)}</span></div>
        <span class="card-name">${C.esc(c.name_en)}</span>
        <span class="card-desc">${c.domains.map(d => `<i class="dot" style="--d:${C.domColor(d)}"></i>`).join('')}${C.esc(LIB.raretes[c.rarity] || c.rarity || '')} · ${C.esc(c.public_code || c.id)}${c.variant !== 'normale' ? ' · ' + C.esc(LIB.variantes[c.variant]) : ''}</span>
      </div></button>`;
  }
  function inventaireMore() {
    const next = V.list.slice(V.shown, V.shown + PAGE);
    $('#colGrid').insertAdjacentHTML('beforeend', next.map(tile).join(''));
    V.shown += next.length;
    $('#colMore').hidden = V.shown >= V.list.length;
  }

  // ---------- Comparaison ----------
  function comparaison() {
    const all = C.S.profiles.map(p => ({ p, st: stats(p.id) }));
    const maxV = Math.max(1, ...all.map(x => x.st.value));
    const val = all.map(({ p, st }) => `<div class="col-bar"><div class="col-line">${who(p)}<span class="num">${C.euro(st.value)}</span></div><div class="col-track"><i style="width:${(st.value / maxV) * 100}%;background:${C.esc(p.couleur)}"></i></div></div>`).join('');
    const prog = all.map(({ p, st }) => bar(who(p), st.baseOwned, st.base, C.esc(p.couleur))).join('');
    const cards = all.map(({ p, st }) => panel(who(p), `<div class="detail-row"><span>Exemplaires</span><b>${nb(st.copies)}</b></div><div class="detail-row"><span>Cartes différentes</span><b>${nb(st.distinct)}</b></div><div class="detail-row"><span>Cartes de base manquantes</span><b>${nb(st.base - st.baseOwned)}</b></div>
      <button type="button" class="pill glass col-see" data-colsee="${C.esc(p.id)}">Voir la collection</button>`)).join('');
    return `<div class="col-pair">${panel('Valeur des collections', val)}${panel('Progression (cartes de base)', prog)}</div><div class="col-comparison">${cards}</div>`;
  }

  // ---------- Rendu ----------
  function players() {
    const me = C.uid();
    $('#colPlayer').innerHTML = C.S.profiles.map(p => `<option value="${C.esc(p.id)}"${p.id === V.player ? ' selected' : ''}>${p.id === me ? 'Moi (' + C.esc(p.pseudo) + ')' : C.esc(p.pseudo)}</option>`).join('');
  }
  function render() {
    if (!C.S.loaded) return;
    document.querySelectorAll('#colTabs [data-coltab]').forEach(b => b.setAttribute('aria-selected', b.dataset.coltab === V.tab));
    $('#colPlayer').closest('.col-person').style.visibility = V.tab === 'comparaison' ? 'hidden' : 'visible';
    const p = profile(V.player);
    $('#colInfo').textContent = V.tab === 'comparaison' ? 'Les collections des 4 joueurs côte à côte.'
      : V.player === C.uid() ? 'Ta collection. Pour modifier une quantité, ouvre la carte.' : `Collection de ${p?.pseudo || '?'} (consultation).`;
    if (V.tab === 'inventaire') { $('#colBody').innerHTML = inventaireShell(); inventaireList(); }
    else $('#colBody').innerHTML = V.tab === 'comparaison' ? comparaison() : apercu();
    if (V.tab === 'apercu' && $('#colHistory')) loadHistory(V.player);
  }
  // Après une saisie : mise à jour sans perdre la position ni la recherche
  let pendingRender = false;
  window.RIFT.on('collection', () => {
    if ($('#page-collection').hidden || pendingRender) return;
    pendingRender = true;
    requestAnimationFrame(() => {
      pendingRender = false;
      if (V.tab !== 'inventaire') { render(); return; }
      document.querySelectorAll('#colGrid .card[data-card]').forEach(el => { const c = C.S.byId[el.dataset.card]; if (c) el.outerHTML = tile(c); });
    });
  });

  // ---------- Événements ----------
  let qTimer;
  document.addEventListener('input', e => {
    if (e.target.id === 'colSearch') { clearTimeout(qTimer); qTimer = setTimeout(() => { V.q = e.target.value; inventaireList(); }, 150); }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'colPlayer') { V.player = e.target.value; render(); }
    else if (e.target.id === 'colSet') { V.set = e.target.value; inventaireList(); }
    else if (e.target.id === 'colSort') { V.sort = e.target.value; inventaireList(); }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.coltab) { V.tab = b.dataset.coltab; render(); }
    else if (b.dataset.colview) { V.view = b.dataset.colview; document.querySelectorAll('[data-colview]').forEach(x => x.setAttribute('aria-pressed', x === b)); inventaireList(); }
    else if (b.dataset.colsee) { V.player = b.dataset.colsee; V.tab = 'apercu'; players(); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else if (b.id === 'colMore') inventaireMore();
  });

  window.RIFT.collectionStats = stats;   // valeur par joueur, reprise par l'accueil

  window.RIFT.pages.collection = {
    async show() {
      const want = window.RIFT.params().get('joueur');
      await C.ensure();
      if (!C.S.loaded) { $('#colBody').innerHTML = '<p class="count">Données indisponibles : lecture de la base impossible.</p>'; return; }
      try { await C.refreshCollection(); C.refreshGridQty(); } catch (err) { window.RIFT.toast('Collections non actualisées : ' + (err.message || err)); }
      if (want && profile(want)) V.player = want;
      if (!V.player || !profile(V.player)) V.player = C.uid();
      players(); render();
    },
    reset() { V.player = null; V.tab = 'apercu'; V.q = ''; V.set = ''; $('#colBody').innerHTML = ''; },
  };
})();
