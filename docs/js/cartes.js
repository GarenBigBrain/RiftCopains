// Rift+ — page Cartes : grille, recherche, 11 filtres, fiche carte (avec saisie de sa collection).
(() => {
  const { sb, $ } = window.RIFT;
  const LIB = window.LIB;
  const PAGE = 96;                       // cartes ajoutées à chaque défilement
  const DOM = Object.fromEntries(LIB.domaines.map(d => [d.id, d]));

  // ---------- Outils ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const euro = v => v == null ? '—' : v.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
  const usd = v => v == null ? '—' : v.toLocaleString('fr-FR', { style: 'currency', currency: 'USD' });
  const dateFr = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const baseName = n => String(n).replace(/\s*\([^)]*\)\s*$/, '').trim();
  const domColor = id => `var(${(DOM[id] || DOM.colorless).couleur})`;
  const svg = (paths, cls = '') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true">${paths}</svg>`;

  // Vignette allégée quand la source le permet ; en cas d'échec, image d'origine.
  function thumb(url) {
    if (!url) return '';
    if (url.includes('cmsassets.rgpub.io/sanity/images/')) return url + (url.includes('?') ? '&' : '?') + 'w=400&auto=format';
    if (/tcgplayer-cdn\.tcgplayer\.com\/product\/\d+_in_1000x1000\.jpg$/.test(url)) return url.replace('_in_1000x1000.jpg', '_400w.jpg');
    return url;
  }
  window.riftImgFallback = img => { if (img.dataset.full && img.src !== img.dataset.full) { img.src = img.dataset.full; } else { img.closest('.art')?.classList.add('noimg'); img.remove(); } };
  window.riftImgLoaded = img => { const a = img.closest('.art'); if (!a) return; a.classList.add('has-img'); if (img.naturalWidth > img.naturalHeight) a.classList.add('landscape'); };

  // Texte de carte : HTML d'origine nettoyé (liste blanche), symboles et mots-clés mis en forme.
  const SYM = {
    might: '<span class="sym might" title="Puissance">' + svg('<path d="M14 4h6v6L9 21l-6-6L14 4Z"/><path d="m5 13 6 6"/>') + '</span>',
    exhaust: '<span class="sym" title="Épuiser">' + svg('<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 4v5h-5"/>') + '</span>',
  };
  function symbol(code) {
    let m;
    if ((m = code.match(/^energy_(\d+)$/))) return `<span class="sym energy" title="Énergie ${m[1]}">${m[1]}</span>`;
    if ((m = code.match(/^rune_(\w+)$/))) {
      if (m[1] === 'rainbow') return '<span class="sym rune rainbow" title="Rune de n\'importe quel domaine"></span>';
      const d = DOM[m[1]];
      return `<span class="sym rune" style="--d:${domColor(m[1])}" title="Rune ${esc(d ? d.nom : m[1])}"></span>`;
    }
    if (SYM[code]) return SYM[code];
    return `<span class="sym txt">${esc(code.replace(/_/g, ' '))}</span>`;
  }
  function decorate(text) {
    return esc(text)
      .replace(/:rb_([a-z0-9_]+):/g, (_, c) => symbol(c))
      .replace(/\[([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' \-]*?(?: \d+)?)\]/g, (_, k) => `<span class="kw">${k}</span>`);
  }
  function cardText(html) {
    if (!html) return '';
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const walk = node => [...node.childNodes].map(n => {
      if (n.nodeType === 3) return decorate(n.textContent);
      if (n.nodeType !== 1) return '';
      const tag = n.tagName.toLowerCase(), inner = walk(n);
      if (tag === 'br') return '<br>';
      if (tag === 'p') return `<p>${inner}</p>`;
      if (['strong', 'b'].includes(tag)) return `<strong>${inner}</strong>`;
      if (['em', 'i'].includes(tag)) return `<em>${inner}</em>`;
      return inner;
    }).join('');
    return walk(doc.body);
  }
  const plainText = html => html ? new DOMParser().parseFromString(html, 'text/html').body.textContent : '';
  const keywordsOf = txt => [...new Set([...String(txt).matchAll(/\[([A-Za-z][A-Za-z' \-]*?)(?: \d+)?\]/g)].map(m => m[1].trim()))];

  // ---------- Données ----------
  const S = { loaded: false, loading: null, cards: [], byId: {}, sets: {}, priceDate: null, owned: {}, col: {}, profiles: [], result: [], shown: 0, keywords: [], current: null };
  const uid = () => window.RIFT.session.user.id;
  const pending = {};                    // saisies pas encore écrites : 'carte|finition' -> quantité

  // Collection de tous les joueurs : S.col[joueur][carte] = { normale, foil } ; S.owned = mes totaux par carte.
  function setCollection(rows) {
    S.col = {};
    for (const r of rows) ((S.col[r.user_id] ||= {})[r.card_id] ||= { normale: 0, foil: 0 })[r.finish] = r.quantity;
    for (const [k, n] of Object.entries(pending)) { const [id, f] = k.split('|'); ((S.col[uid()] ||= {})[id] ||= { normale: 0, foil: 0 })[f] = n; }
    computeOwned();
  }
  function computeOwned() {
    S.owned = {};
    for (const [id, q] of Object.entries(S.col[uid()] || {})) if (q.normale + q.foil) S.owned[id] = q.normale + q.foil;
  }
  const qtyOf = (user, id, f) => S.col[user]?.[id]?.[f] || 0;
  const readCollection = () => all(() => sb.from('collection').select('user_id,card_id,finish,quantity').order('user_id').order('card_id').order('finish'));

  async function all(query) {          // lecture complète, par paquets de 1000 lignes
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await query().range(from, from + 999);
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) return out;
    }
  }

  async function load() {
    const [sets, cards, last, owned, profiles] = await Promise.all([
      all(() => sb.from('sets').select('code,name_fr,release_date,origine').order('code')),
      all(() => sb.from('cards').select('id,set_code,collector_number,public_code,name_en,subtitle,card_types,super_types,domains,energy,power,might,rarity,text_en,image_url,variant,cardmarket_id,tags,origine,finishes').order('id')),
      sb.from('prices').select('price_date').order('price_date', { ascending: false }).limit(1),
      readCollection(),
      sb.from('profiles').select('id,pseudo,couleur,created_at').order('created_at'),
    ]);
    if (last.error) throw last.error;
    if (profiles.error) throw profiles.error;
    S.priceDate = last.data[0]?.price_date || null;
    const prices = S.priceDate ? await all(() => sb.from('prices').select('card_id,finish,trend_eur,tcg_usd,cardmarket_url').eq('price_date', S.priceDate).order('card_id')) : [];
    S.profiles = profiles.data || [];
    S.sets = Object.fromEntries(sets.map(s => [s.code, s]));
    const pr = {};
    for (const p of prices) (pr[p.card_id] ||= {})[p.finish] = p;
    setCollection(owned);
    const kw = new Map();
    S.cards = cards.map(c => {
      const txt = plainText(c.text_en);
      const p = pr[c.id] || {};
      const keys = keywordsOf(txt);
      keys.forEach(k => kw.set(k, (kw.get(k) || 0) + 1));
      const set = S.sets[c.set_code] || {};
      return Object.assign(c, {
        prices: p,
        price: p.normale?.trend_eur ?? p.foil?.trend_eur ?? null,
        priceIsFoil: p.normale?.trend_eur == null && p.foil?.trend_eur != null,
        keywords: keys,
        setName: set.name_fr || c.set_code,
        setDate: set.release_date || '',
        hay: norm([c.name_en, c.subtitle, txt, (c.tags || []).join(' '), c.public_code, c.id, set.name_fr].join(' ')),
      });
    });
    S.byId = Object.fromEntries(S.cards.map(c => [c.id, c]));
    S.keywords = [...kw.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => ({ k, n }));
    S.loaded = true;
  }

  // ---------- Filtres ----------
  const F = {};
  function resetFilters() {
    Object.assign(F, { q: '', domains: new Set(), types: new Set(), supers: new Set(), rarities: new Set(), sets: new Set(),
      eMin: '', eMax: '', powers: new Set(), mMin: '', mMax: '', owned: 'all', pMin: '', pMax: '', variants: new Set(), origine: 'all', keywords: new Set(), kwSearch: '' });
  }
  resetFilters();

  const range = (v, min, max) => (min === '' || (v != null && v >= +min)) && (max === '' || (v != null && v <= +max));
  function match(c) {
    if (F.q) { for (const w of norm(F.q).split(/\s+/).filter(Boolean)) if (!c.hay.includes(w)) return false; }
    if (F.domains.size && !c.domains.some(d => F.domains.has(d))) return false;
    if (F.types.size && !c.card_types.some(t => F.types.has(t))) return false;
    if (F.supers.size && !c.super_types.some(t => F.supers.has(t))) return false;
    if (F.rarities.size && !F.rarities.has(c.rarity)) return false;
    if (F.sets.size && !F.sets.has(c.set_code)) return false;
    if ((F.eMin !== '' || F.eMax !== '') && !range(c.energy, F.eMin, F.eMax)) return false;
    if (F.powers.size && !F.powers.has(c.power == null ? 'aucun' : String(c.power))) return false;
    if ((F.mMin !== '' || F.mMax !== '') && !range(c.might, F.mMin, F.mMax)) return false;
    if (F.owned === 'owned' && !S.owned[c.id]) return false;
    if (F.owned === 'missing' && S.owned[c.id]) return false;
    if ((F.pMin !== '' || F.pMax !== '') && !range(c.price, F.pMin, F.pMax)) return false;
    if (F.variants.size && !F.variants.has(c.variant)) return false;
    if (F.origine !== 'all' && c.origine !== F.origine) return false;
    for (const k of F.keywords) if (!c.keywords.includes(k)) return false;
    return true;
  }

  const SORTS = {
    ref: (a, b) => setRank(a) - setRank(b) || (a.collector_number ?? 9999) - (b.collector_number ?? 9999) || a.id.localeCompare(b.id),
    name: (a, b) => a.name_en.localeCompare(b.name_en) || a.id.localeCompare(b.id),
    'price-asc': (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity) || a.name_en.localeCompare(b.name_en),
    'price-desc': (a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity) || a.name_en.localeCompare(b.name_en),
    energy: (a, b) => (a.energy ?? 99) - (b.energy ?? 99) || a.name_en.localeCompare(b.name_en),
    recent: (a, b) => (b.setDate || '').localeCompare(a.setDate || '') || (a.collector_number ?? 9999) - (b.collector_number ?? 9999),
  };
  let setOrder = {};
  const setRank = c => setOrder[c.set_code] ?? 999;

  // Panneau de filtres
  const check = (name, value, label, count, checked) =>
    `<label class="check"><input type="checkbox" data-f="${name}" value="${esc(value)}"${checked ? ' checked' : ''}>${esc(label)}${count != null ? `<span class="n">${count}</span>` : ''}</label>`;
  const radio = (name, value, label, cur) =>
    `<label class="check"><input type="radio" name="${name}" data-f="${name}" value="${value}"${cur === value ? ' checked' : ''}>${esc(label)}</label>`;
  function minMax(key, label, values) {
    const opt = (sel) => `<option value="">${sel}</option>` + values.map(v => `<option value="${v}">${v}</option>`).join('');
    return `<div class="group"><h3>${label}</h3><div class="minmax">
      <label>Min<select data-f="${key}Min">${opt('—')}</select></label>
      <label>Max<select data-f="${key}Max">${opt('—')}</select></label></div></div>`;
  }
  function count(fn) { const m = {}; for (const c of S.cards) for (const v of fn(c)) m[v] = (m[v] || 0) + 1; return m; }

  function buildFilters() {
    const nType = count(c => c.card_types), nSuper = count(c => c.super_types), nRar = count(c => [c.rarity]),
      nSet = count(c => [c.set_code]), nPow = count(c => [c.power == null ? 'aucun' : String(c.power)]), nVar = count(c => [c.variant]);
    const sets = Object.values(S.sets).sort((a, b) => (a.origine === b.origine ? 0 : a.origine === 'riot' ? -1 : 1) || (b.release_date || '').localeCompare(a.release_date || ''));
    setOrder = Object.fromEntries(Object.values(S.sets).sort((a, b) => (a.origine === b.origine ? 0 : a.origine === 'riot' ? -1 : 1) || (a.release_date || '').localeCompare(b.release_date || '') || a.code.localeCompare(b.code)).map((s, i) => [s.code, i]));
    const energies = [...new Set(S.cards.map(c => c.energy).filter(v => v != null))].sort((a, b) => a - b);
    const mights = [...new Set(S.cards.map(c => c.might).filter(v => v != null))].sort((a, b) => a - b);
    const html = [];
    // 1. Domaines
    html.push(`<div class="group"><h3>Domaine</h3><div class="domains">${LIB.domaines.map(d =>
      `<button type="button" class="domain" data-domain="${d.id}" aria-pressed="false" style="--d:var(${d.couleur})">${svg(d.icone)}${esc(d.nom)}</button>`).join('')}</div></div>`);
    // 2. Type de carte (+ super-types)
    html.push(`<div class="group"><h3>Type de carte</h3>${LIB.ordreTypes.filter(t => nType[t]).map(t => check('types', t, LIB.types[t], nType[t])).join('')}
      <div class="subgroup">${Object.keys(LIB.superTypes).filter(t => nSuper[t]).map(t => check('supers', t, LIB.superTypes[t], nSuper[t])).join('')}</div></div>`);
    // 3. Rareté
    html.push(`<div class="group"><h3>Rareté</h3>${LIB.ordreRaretes.filter(r => nRar[r]).map(r => check('rarities', r, LIB.raretes[r], nRar[r])).join('')}</div>`);
    // 4. Extension
    html.push(`<div class="group"><h3>Extension</h3>${sets.map(s => check('sets', s.code, `${s.name_fr} (${s.code})`, nSet[s.code] || 0)).join('')}</div>`);
    // 5. Coût en énergie
    html.push(minMax('e', 'Coût en énergie', energies));
    // 6. Coût en pouvoir
    html.push(`<div class="group"><h3>Coût en pouvoir</h3><div class="inline-checks">${['1', '2', '3', '4'].filter(v => nPow[v]).map(v => check('powers', v, v, null)).join('')}${check('powers', 'aucun', 'Aucun', null)}</div></div>`);
    // 7. Puissance
    html.push(minMax('m', 'Puissance', mights));
    // 8. Possédées / manquantes
    html.push(`<div class="group"><h3>Ma collection</h3>${radio('owned', 'all', 'Toutes', F.owned)}${radio('owned', 'owned', 'Possédées', F.owned)}${radio('owned', 'missing', 'Manquantes', F.owned)}</div>`);
    // 9. Prix
    html.push(`<div class="group"><h3>Prix Cardmarket (€)</h3><div class="minmax">
      <label>Min<input type="number" inputmode="decimal" min="0" step="0.5" data-f="pMin" placeholder="0"></label>
      <label>Max<input type="number" inputmode="decimal" min="0" step="0.5" data-f="pMax" placeholder="∞"></label></div></div>`);
    // 10. Variante et édition
    html.push(`<div class="group"><h3>Variante et édition</h3>${LIB.ordreVariantes.filter(v => nVar[v]).map(v => check('variants', v, LIB.variantes[v], nVar[v])).join('')}
      <div class="subgroup">${radio('origine', 'all', 'Toutes les éditions', F.origine)}${radio('origine', 'riot', 'Galerie officielle', F.origine)}${radio('origine', 'rifthunt', 'Promos hors galerie', F.origine)}</div></div>`);
    // 11. Mots-clés et capacités
    html.push(`<div class="group"><h3>Mots-clés et capacités</h3><input class="kw-search" type="search" data-f="kwSearch" placeholder="Filtrer la liste…" aria-label="Chercher un mot-clé"><div class="kw-list" id="kwList"></div></div>`);
    $('#filterGroups').innerHTML = html.join('');
    renderKeywordList();
  }
  function renderKeywordList() {
    const q = norm(F.kwSearch);
    $('#kwList').innerHTML = S.keywords.filter(({ k }) => !q || norm(k).includes(q)).map(({ k, n }) =>
      `<button type="button" class="kw-chip" data-kw="${esc(k)}" aria-pressed="${F.keywords.has(k)}">${esc(k)}<span class="n">${n}</span></button>`).join('') || '<span class="count">Aucun mot-clé</span>';
  }
  function syncFilterInputs() {
    document.querySelectorAll('#filterGroups [data-f]').forEach(el => {
      const k = el.dataset.f, v = F[k];
      if (el.type === 'checkbox') el.checked = v.has(el.value);
      else if (el.type === 'radio') el.checked = v === el.value;
      else if (k !== 'kwSearch') el.value = v;
    });
    document.querySelectorAll('.domain').forEach(b => b.setAttribute('aria-pressed', F.domains.has(b.dataset.domain)));
    $('#search').value = F.q;
    renderKeywordList();
  }

  // Pastilles des filtres actifs
  function activeChips() {
    const chips = [];
    const add = (label, undo) => chips.push({ label, undo });
    F.domains.forEach(d => add(DOM[d].nom, () => F.domains.delete(d)));
    F.types.forEach(t => add(LIB.types[t], () => F.types.delete(t)));
    F.supers.forEach(t => add(LIB.superTypes[t], () => F.supers.delete(t)));
    F.rarities.forEach(r => add(LIB.raretes[r], () => F.rarities.delete(r)));
    F.sets.forEach(s => add(S.sets[s]?.name_fr || s, () => F.sets.delete(s)));
    if (F.eMin !== '' || F.eMax !== '') add(`Énergie ${F.eMin || '…'}–${F.eMax || '…'}`, () => { F.eMin = F.eMax = ''; });
    F.powers.forEach(p => add(`Pouvoir ${p === 'aucun' ? 'aucun' : p}`, () => F.powers.delete(p)));
    if (F.mMin !== '' || F.mMax !== '') add(`Puissance ${F.mMin || '…'}–${F.mMax || '…'}`, () => { F.mMin = F.mMax = ''; });
    if (F.owned !== 'all') add(F.owned === 'owned' ? 'Possédées' : 'Manquantes', () => { F.owned = 'all'; });
    if (F.pMin !== '' || F.pMax !== '') add(`Prix ${F.pMin || '0'}–${F.pMax || '∞'} €`, () => { F.pMin = F.pMax = ''; });
    F.variants.forEach(v => add(LIB.variantes[v], () => F.variants.delete(v)));
    if (F.origine !== 'all') add(F.origine === 'riot' ? 'Galerie officielle' : 'Promos hors galerie', () => { F.origine = 'all'; });
    F.keywords.forEach(k => add(k, () => F.keywords.delete(k)));
    return chips;
  }
  let chipList = [];

  // ---------- Grille ----------
  function cardHtml(c) {
    const owned = S.owned[c.id] || 0;
    const dom = c.domains[0] || 'colorless';
    return `<button class="card" data-card="${esc(c.id)}" type="button">
      <div class="art">${c.image_url ? `<img src="${esc(thumb(c.image_url))}" data-full="${esc(c.image_url)}" alt="" loading="lazy" decoding="async" onerror="riftImgFallback(this)" onload="riftImgLoaded(this)">` : ''}
        <div class="art-mark">${svg('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="8" r="2"/><path d="m3 17 5-5 4 4 4-5 5 6"/>')}<span>Image indisponible</span></div></div>
      <div class="meta">
        <div class="card-stats"><span class="qty${owned ? '' : ' zero'}" title="Exemplaires possédés">×${owned}</span><span class="value" title="${c.priceIsFoil ? 'Prix tendance foil' : 'Prix tendance'}">${euro(c.price)}${c.priceIsFoil ? '<small> F</small>' : ''}</span></div>
        <span class="card-name">${esc(c.name_en)}</span>
        <span class="card-desc">${c.domains.map(d => `<i class="dot" style="--d:${domColor(d)}"></i>`).join('') || `<i class="dot" style="--d:${domColor(dom)}"></i>`}${esc(LIB.raretes[c.rarity] || c.rarity || '')} · ${esc(c.public_code || c.id)}</span>
      </div></button>`;
  }
  function apply() {
    const sort = SORTS[$('#sort').value] || SORTS.ref;
    S.result = S.cards.filter(match).sort(sort);
    S.shown = 0;
    $('#cardGrid').innerHTML = S.result.length ? '' : '<p class="empty">Aucune carte ne correspond à ces critères.</p>';
    more();
    $('#count').textContent = `${S.result.length.toLocaleString('fr-FR')} carte${S.result.length > 1 ? 's' : ''} sur ${S.cards.length.toLocaleString('fr-FR')}`;
    chipList = activeChips();
    $('#chips').innerHTML = chipList.map((c, i) => `<button type="button" class="chip" data-chip="${i}" aria-label="Retirer le filtre ${esc(c.label)}">${esc(c.label)} ${svg('<path d="m6 6 12 12M18 6 6 18"/>', 'x')}</button>`).join('');
    const n = chipList.length; $('#filterBadge').hidden = !n; $('#filterBadge').textContent = n;
  }
  function more() {
    if (S.shown >= S.result.length) return;
    const next = S.result.slice(S.shown, S.shown + PAGE);
    $('#cardGrid').insertAdjacentHTML('beforeend', next.map(cardHtml).join(''));
    S.shown += next.length;
  }
  new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && S.loaded) more(); }, { rootMargin: '900px' }).observe($('#sentinel'));

  // ---------- Fiche carte ----------
  let lastFocus = null, tab = 'general';
  function row(label, value) { return value === '' || value == null ? '' : `<div class="detail-row"><span>${label}</span><b>${value}</b></div>`; }
  function openCard(id) {
    const c = S.byId[id]; if (!c) return;
    S.current = c; tab = 'general';
    lastFocus = document.activeElement;
    $('#modalTitle').textContent = c.name_en;
    $('#modalSub').textContent = [c.subtitle, c.public_code || c.id].filter(Boolean).join(' · ');
    renderTab();
    $('#overlay').classList.add('show'); $('#modal').classList.add('show');
    document.body.classList.add('modal-open');
    $('#closeModal').focus();
  }
  function closeCard() {
    if (!$('#modal').classList.contains('show')) return;
    $('#overlay').classList.remove('show'); $('#modal').classList.remove('show');
    document.body.classList.remove('modal-open');
    lastFocus?.focus();
    window.RIFT.emit('fiche-fermee', S.current);   // le scanner reprend à la fermeture
  }
  function renderTab() {
    document.querySelectorAll('#modalTabs [data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === tab));
    const c = S.current, body = $('#modalBody');
    if (tab === 'general') body.innerHTML = tabGeneral(c);
    else if (tab === 'marche') { body.innerHTML = tabMarche(c); loadHistory(c); }
    else { body.innerHTML = '<p class="count">Chargement…</p>'; loadPlayers(c); }
  }
  function tabGeneral(c) {
    const others = S.cards.filter(x => x !== c && baseName(x.name_en) === baseName(c.name_en)).sort(SORTS.ref);
    return `<div class="modal-body">
      <div class="art big${c.image_url ? '' : ' noimg'}">${c.image_url ? `<img src="${esc(c.image_url)}" alt="${esc(c.name_en)}" onerror="riftImgFallback(this)" onload="riftImgLoaded(this)">` : ''}<div class="art-mark">${svg('<rect x="3" y="3" width="18" height="18" rx="3"/>')}<span>Image indisponible</span></div></div>
      <div class="details">
        ${myQtyBlock(c)}
        ${c.text_en ? `<div class="card-text">${cardText(c.text_en)}</div>` : ''}
        ${row('Extension', `${esc(c.setName)} (${esc(c.set_code)})`)}
        ${row('Numéro', esc(c.public_code || c.id))}
        ${row('Type', esc([...c.card_types.map(t => LIB.types[t] || t), ...c.super_types.map(t => LIB.superTypes[t] || t)].join(' · ')))}
        ${row('Domaine', c.domains.map(d => `<span class="dom-tag"><i class="dot" style="--d:${domColor(d)}"></i>${esc(DOM[d]?.nom || d)}</span>`).join(' '))}
        ${row('Coût en énergie', c.energy ?? '')}
        ${row('Coût en pouvoir', c.power ?? '')}
        ${row('Puissance', c.might ?? '')}
        ${row('Rareté', esc(LIB.raretes[c.rarity] || c.rarity || ''))}
        ${row('Variante', esc(LIB.variantes[c.variant] || c.variant))}
        ${row('Étiquettes', esc((c.tags || []).join(', ')))}
        ${row('Prix tendance', c.price == null ? 'Données indisponibles' : euro(c.price) + (c.priceIsFoil ? ' (foil)' : ''))}
        ${c.origine === 'rifthunt' ? '<p class="notice">Carte absente de la galerie officielle Riot : données RiftHunt (non officielles).</p>' : ''}
      </div></div>
      ${others.length ? `<h3 class="section-title">Autres versions (${others.length})</h3><div class="versions">${others.map(o =>
        `<button type="button" class="version" data-card="${esc(o.id)}"><div class="art">${o.image_url ? `<img src="${esc(thumb(o.image_url))}" data-full="${esc(o.image_url)}" alt="" loading="lazy" onerror="riftImgFallback(this)" onload="riftImgLoaded(this)">` : ''}</div><span>${esc(LIB.variantes[o.variant])}</span><small>${esc(o.public_code || o.id)} · ${euro(o.price)}</small></button>`).join('')}</div>` : ''}`;
  }
  const fins = c => (c.finishes && c.finishes.length ? c.finishes : ['normale', 'foil']);
  function myQtyBlock(c) {
    const step = f => {
      const n = qtyOf(uid(), c.id, f), p = c.prices[f]?.trend_eur;
      return `<div class="qty-row" data-finish="${f}"><span class="qty-label">${LIB.finitions[f]}<small>${p != null ? euro(p) : 'prix indisponible'}</small></span>
        <span class="stepper"><button type="button" class="step" data-step="-1" data-finish="${f}" aria-label="Retirer un exemplaire ${LIB.finitions[f].toLowerCase()}"${n ? '' : ' disabled'}>−</button>
        <output aria-live="polite" aria-label="Exemplaires ${LIB.finitions[f].toLowerCase()}">${n}</output>
        <button type="button" class="step" data-step="1" data-finish="${f}" aria-label="Ajouter un exemplaire ${LIB.finitions[f].toLowerCase()}">+</button></span></div>`;
    };
    // Phase 8 : seules les finitions qui existent pour la carte (RiftHunt) sont proposées
    return `<div class="my-qty"><div class="my-qty-head">Ma collection</div>${fins(c).map(step).join('')}</div>`;
  }

  // Saisie : affichage immédiat, écriture groupée 500 ms après le dernier clic.
  const timers = {};
  function changeQty(id, f, delta) {
    const me = uid(), q = ((S.col[me] ||= {})[id] ||= { normale: 0, foil: 0 });
    const n = Math.max(0, Math.min(999, q[f] + delta));
    if (n === q[f]) return;
    q[f] = n; pending[id + '|' + f] = n;
    computeOwned(); refreshQty(id);
    clearTimeout(timers[id + '|' + f]);
    timers[id + '|' + f] = setTimeout(() => saveQty(id, f), 500);
  }
  async function saveQty(id, f) {
    const key = id + '|' + f, n = pending[key];
    if (n == null) return;
    const me = uid();
    const { error } = n > 0
      ? await sb.from('collection').upsert({ user_id: me, card_id: id, finish: f, quantity: n, updated_at: new Date().toISOString() }, { onConflict: 'user_id,card_id,finish' })
      : await sb.from('collection').delete().eq('user_id', me).eq('card_id', id).eq('finish', f);
    if (pending[key] !== n) return;            // une saisie plus récente suivra
    delete pending[key];
    if (error) {
      console.error(error);
      window.RIFT.toast('Quantité non enregistrée : ' + error.message);
      try { setCollection(await readCollection()); } catch (e) {}
      refreshQty(id);
    }
  }
  // Mise à jour de la fiche ouverte, de la vignette de la grille et des autres pages
  function refreshQty(id) {
    const c = S.byId[id];
    if (S.current === c && tab === 'general') {
      const blk = document.querySelector('#modalBody .my-qty');
      if (blk) blk.outerHTML = myQtyBlock(c);
    }
    document.querySelectorAll(`#cardGrid [data-card="${CSS.escape(id)}"] .qty`).forEach(el => {
      const n = S.owned[id] || 0; el.textContent = '×' + n; el.classList.toggle('zero', !n);
    });
    window.RIFT.emit?.('collection');
  }

  function tabMarche(c) {
    const p = c.prices, url = p.normale?.cardmarket_url || p.foil?.cardmarket_url
      || `https://www.cardmarket.com/fr/Riftbound/Products/Search?searchString=${encodeURIComponent(baseName(c.name_en))}`;
    const line = f => `<tr><th scope="row">${LIB.finitions[f]}</th><td>${p[f]?.trend_eur != null ? euro(p[f].trend_eur) : '—'}</td><td>${p[f]?.tcg_usd != null ? usd(p[f].tcg_usd) : '—'}</td></tr>`;
    return `<table class="price-table"><thead><tr><th></th><th scope="col">Cardmarket (tendance)</th><th scope="col">TCGplayer</th></tr></thead>
      <tbody>${fins(c).map(line).join('')}</tbody></table>
      <p class="count">Prix du ${dateFr(S.priceDate)}. Mise à jour chaque nuit.${c.cardmarket_id ? '' : ' Pas de produit Cardmarket connu pour cette carte : le bouton lance une recherche.'}</p>
      <a class="primary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Voir sur Cardmarket ${svg('<path d="M4 12h16m-6-6 6 6-6 6"/>')}</a>
      <h3 class="section-title">Historique du prix tendance</h3><div id="history"><p class="count">Chargement…</p></div>`;
  }
  async function loadHistory(c) {
    const { data, error } = await sb.from('prices').select('price_date,finish,trend_eur').eq('card_id', c.id).order('price_date');
    if (S.current !== c || tab !== 'marche') return;
    const el = $('#history');
    if (error) { el.innerHTML = '<p class="count">Données indisponibles (erreur de lecture).</p>'; return; }
    const days = [...new Set(data.map(d => d.price_date))];
    if (days.length < 2) { el.innerHTML = `<p class="count">Données indisponibles : l'historique commence le ${dateFr(days[0] || S.priceDate)} et s'enrichit d'un point par jour.</p>`; return; }
    el.innerHTML = chart(data, days);
  }
  function chart(data, days) {
    const W = 520, H = 170, L = 46, R = 12, T = 12, B = 28;
    const series = ['normale', 'foil'].map(f => ({ f, pts: data.filter(d => d.finish === f && d.trend_eur != null) })).filter(s => s.pts.length);
    const vals = series.flatMap(s => s.pts.map(p => +p.trend_eur));
    let lo = Math.min(...vals), hi = Math.max(...vals); if (hi === lo) { lo = Math.max(0, lo - 1); hi += 1; }
    const x = d => L + (days.indexOf(d) / (days.length - 1)) * (W - L - R);
    const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const ticks = [lo, (lo + hi) / 2, hi];
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Historique du prix tendance en euros">
      ${ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="grid-line"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${euro(t)}</text>`).join('')}
      <text x="${L}" y="${H - 8}">${dateFr(days[0])}</text><text x="${W - R}" y="${H - 8}" text-anchor="end">${dateFr(days[days.length - 1])}</text>
      ${series.map(s => `<polyline class="line ${s.f}" points="${s.pts.map(p => `${x(p.price_date)},${y(+p.trend_eur)}`).join(' ')}"/>`).join('')}
    </svg><div class="legend">${series.map(s => `<span class="lg ${s.f}">${LIB.finitions[s.f]}</span>`).join('')}</div>`;
  }
  async function loadPlayers(c) {
    const [col, dk] = await Promise.all([
      sb.from('collection').select('user_id,finish,quantity').eq('card_id', c.id),
      sb.from('deck_cards').select('quantity,zone,decks(id,name,format,author_id)').eq('card_id', c.id),
    ]);
    if (S.current !== c || tab !== 'joueurs') return;
    if (col.error || dk.error) { $('#modalBody').innerHTML = '<p class="count">Données indisponibles (erreur de lecture).</p>'; return; }
    const pseudo = id => S.profiles.find(p => p.id === id);
    const rows = S.profiles.map(p => {
      const mine = col.data.filter(r => r.user_id === p.id);
      const n = f => p.id === uid() ? qtyOf(p.id, c.id, f) : mine.filter(r => r.finish === f).reduce((a, r) => a + r.quantity, 0);
      return `<tr><th scope="row"><i class="dot" style="--d:${esc(p.couleur)}"></i>${esc(p.pseudo)}</th><td>${n('normale')}</td><td>${n('foil')}</td></tr>`;
    }).join('');
    const formats = { construit: 'Construit', '2v2': '2v2', multijoueur: 'Multijoueur' };
    const zones = { principal: 'Principal', champion: 'Champion', runes: 'Runes', champs_de_bataille: 'Champs de bataille', reserve: 'Réserve' };
    const decks = dk.data.filter(r => r.decks);
    $('#modalBody').innerHTML = `<h3 class="section-title">Exemplaires possédés</h3>
      <table class="price-table"><thead><tr><th scope="col">Joueur</th><th scope="col">Normale</th><th scope="col">Foil</th></tr></thead><tbody>${rows || '<tr><td colspan="3">Aucun profil</td></tr>'}</tbody></table>
      <p class="count">Ta quantité se modifie dans l'onglet Général.</p>
      <h3 class="section-title">Decks qui la jouent</h3>
      ${decks.length ? `<ul class="deck-list">${decks.map(r => `<li><a href="#/decks?id=${esc(r.decks.id)}"><b>${esc(r.decks.name)}</b></a> · ${esc(formats[r.decks.format] || r.decks.format)} · ${esc(pseudo(r.decks.author_id)?.pseudo || '?')} · ×${r.quantity} (${esc(zones[r.zone] || r.zone)})</li>`).join('')}</ul>`
        : '<p class="count">Aucun deck ne contient cette carte pour l\'instant.</p>'}`;
  }

  // ---------- Événements ----------
  const filtersEl = $('#filters');
  function openFilters() { filtersEl.classList.add('open'); $('#filterOverlay').classList.add('open'); $('.filter-open').setAttribute('aria-expanded', 'true'); }
  function closeFilters() { filtersEl.classList.remove('open'); $('#filterOverlay').classList.remove('open'); $('.filter-open').setAttribute('aria-expanded', 'false'); }

  let qTimer;
  $('#search').addEventListener('input', e => { clearTimeout(qTimer); qTimer = setTimeout(() => { F.q = e.target.value; apply(); }, 150); });
  $('#sort').addEventListener('change', apply);
  $('#density').addEventListener('input', e => { $('#cardGrid').style.setProperty('--cols', e.target.value); $('#densityLabel').textContent = e.target.value; try { localStorage.setItem('rift-cols', e.target.value); } catch (x) {} });
  try { const n = localStorage.getItem('rift-cols'); if (n) { $('#density').value = n; $('#cardGrid').style.setProperty('--cols', n); $('#densityLabel').textContent = n; } } catch (x) {}

  $('#filterGroups').addEventListener('input', e => {
    const el = e.target, k = el.dataset.f; if (!k) return;
    if (k === 'kwSearch') { F.kwSearch = el.value; renderKeywordList(); return; }
    if (el.type === 'checkbox') { el.checked ? F[k].add(el.value) : F[k].delete(el.value); }
    else F[k] = el.value;
    apply();
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('button, .overlay, .mobile-filter-overlay');
    if (!b) return;
    if (b.dataset.domain) { const d = b.dataset.domain; F.domains.has(d) ? F.domains.delete(d) : F.domains.add(d); b.setAttribute('aria-pressed', F.domains.has(d)); apply(); }
    else if (b.dataset.kw) { const k = b.dataset.kw; F.keywords.has(k) ? F.keywords.delete(k) : F.keywords.add(k); b.setAttribute('aria-pressed', F.keywords.has(k)); apply(); }
    else if (b.dataset.chip) { chipList[+b.dataset.chip]?.undo(); syncFilterInputs(); apply(); }
    else if (b.dataset.step) { if (S.current) changeQty(S.current.id, b.dataset.finish, +b.dataset.step); }
    else if (b.dataset.card) openCard(b.dataset.card);
    else if (b.dataset.tab) { tab = b.dataset.tab; renderTab(); }
    else if (b.id === 'reset') { resetFilters(); syncFilterInputs(); apply(); }
    else if (b.classList.contains('filter-open')) openFilters();
    else if (b.classList.contains('filter-close') || b.id === 'filterOverlay') closeFilters();
    else if (b.id === 'closeModal' || b.id === 'overlay') closeCard();
  });
  window.addEventListener('hashchange', closeCard);   // lien vers un deck depuis la fiche
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeCard(); closeFilters(); }
    if (e.key === 'Tab' && $('#modal').classList.contains('show')) {     // focus gardé dans la fiche
      const f = [...$('#modal').querySelectorAll('button, a[href], input, select')].filter(x => !x.disabled && x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });

  // Inclinaison des cartes au survol (souris seulement, coupée si mouvement réduit)
  const fine = matchMedia('(hover: hover) and (pointer: fine)'), calm = matchMedia('(prefers-reduced-motion: reduce)');
  $('#cardGrid').addEventListener('pointermove', e => {
    if (!fine.matches || calm.matches) return;
    const art = e.target.closest('.art'); if (!art) return;
    const r = art.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    art.style.setProperty('--ry', ((px - .5) * 16).toFixed(2) + 'deg'); art.style.setProperty('--rx', ((.5 - py) * 16).toFixed(2) + 'deg');
    art.style.setProperty('--mx', (px * 100).toFixed(1) + '%'); art.style.setProperty('--my', (py * 100).toFixed(1) + '%');
    art.style.setProperty('--scale', 1.055);
  });
  $('#cardGrid').addEventListener('pointerout', e => {
    const art = e.target.closest('.art'); if (!art || art.contains(e.relatedTarget)) return;
    ['--rx', '--ry', '--scale'].forEach(p => art.style.removeProperty(p));
  });

  // ---------- Page ----------
  window.RIFT.pages.cartes = {
    async show() {
      if (S.loaded) return;
      if (S.loading) return S.loading;
      $('#dataInfo').textContent = 'Chargement des cartes…';
      S.loading = load().then(() => {
        buildFilters(); syncFilterInputs(); apply();
        $('#dataInfo').textContent = `${S.cards.length.toLocaleString('fr-FR')} cartes · ${Object.keys(S.sets).length} extensions · prix du ${dateFr(S.priceDate) || '—'}`;
      }).catch(err => {
        console.error(err);
        $('#dataInfo').textContent = 'Données indisponibles : lecture de la base impossible.';
        window.RIFT.toast('Erreur de lecture : ' + (err.message || err));
      }).finally(() => { S.loading = null; });
      return S.loading;
    },
    reset() { S.loaded = false; S.cards = []; S.col = {}; S.owned = {}; $('#cardGrid').innerHTML = ''; closeCard(); },
  };

  // Outils et données partagés avec les pages Collection et Profil
  window.RIFT.cartes = {
    S, esc, euro, thumb, svg, dateFr, domColor, qtyOf, uid, SORTS, openCard,
    ensure: () => window.RIFT.pages.cartes.show(),
    async refreshCollection() {          // collections et liste des joueurs (un compte peut avoir été créé depuis le chargement)
      const [rows, prof] = await Promise.all([readCollection(), sb.from('profiles').select('id,pseudo,couleur,created_at').order('created_at')]);
      if (prof.error) throw prof.error;
      S.profiles = prof.data; setCollection(rows);
    },
    setProfile(p) { const i = S.profiles.findIndex(x => x.id === p.id); if (i >= 0) Object.assign(S.profiles[i], p); },
    refreshGridQty() { document.querySelectorAll('#cardGrid .card[data-card]').forEach(el => { const n = S.owned[el.dataset.card] || 0, q = el.querySelector('.qty'); if (q) { q.textContent = '×' + n; q.classList.toggle('zero', !n); } }); },
  };
})();
