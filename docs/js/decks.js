// Rift+ — page Decks (phase 7) : bibliothèque (mes decks / decks des autres), constructeur,
// analyse, légalité, compatibilité avec les collections, export / import texte, copie d'un deck.
// Règles : Riftbound Core Rules du 2026-10-09 (103, 487-491), Tournament Rules (réserve ≤ 10),
// liste d'interdictions du 2026-11-23. Choix de Bastien (2026-12-06) : version exacte des cartes,
// interdictions bloquantes, format texte lisible, sous-onglets « Mes decks » / « Decks des autres ».
(() => {
  const { sb, $ } = window.RIFT;
  const C = window.RIFT.cartes;
  const LIB = window.LIB;
  const esc = C.esc, euro = C.euro;
  const nb = n => n.toLocaleString('fr-FR');
  const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").toLowerCase().trim();
  const uid = () => C.uid();

  // ---------- Constantes de jeu ----------
  const FORMATS = { construit: 'Construit', '2v2': '2v2', multijoueur: 'Multijoueur' };
  const ZONES = [
    { id: 'champion', nom: 'Champion choisi' },
    { id: 'principal', nom: 'Deck principal' },
    { id: 'runes', nom: 'Runes' },
    { id: 'champs_de_bataille', nom: 'Champs de bataille' },
    { id: 'reserve', nom: 'Réserve' },
  ];
  const ZNOM = Object.fromEntries(ZONES.map(z => [z.id, z.nom]));
  const MAIN_TYPES = ['unit', 'spell', 'gear'];
  // Étiquettes traduites par erreur dans le flux Riot (constat du 2026-12-06)
  const TAG_ALIAS = { 'Maître Yi': 'Master Yi' };
  // Interdictions officielles (playriftbound.com, Rules Hub, mise à jour du 2026-11-23).
  // Riot ne publie pas de liste propre au multijoueur : la liste du Construit y est appliquée.
  const BANS_DATE = '23 novembre 2026';
  const BAN_CARTES = ['Called Shot', 'Ekko, Recurrent', 'Draven, Vanquisher', 'Fight or Flight', 'Scrapheap', 'Stealthy Pursuer',
    'Stacked Deck', 'Riven, Broken Blade', "Zhonya's Hourglass", 'Stellacorn Herder', 'Nocturne, Horrifying', 'Rhasa the Sunderer',
    'Brynhir Thundersong', 'Dazzling Aurora', 'Baited Hook'];
  const BAN_CHAMPS = ["The Arena's Greatest", "Aspirant's Climb", 'Dreaming Tree', 'Obelisk of Power', "Reaver's Row", 'Star Spring', "Emperor's Dais"];
  // « Master Yi, Wuju Bladesman » = Légende ogs-019 (« Wuju Bladesman », sous-titre « Starter » dans le flux Riot)
  const BAN_LEGENDES_2V2 = ['Wuju Bladesman', 'Master Yi, Wuju Bladesman'];
  const banKey = s => norm(s).replace(/^the /, '');
  const BAN = new Set([...BAN_CARTES, ...BAN_CHAMPS].map(banKey));
  const BAN2V2 = new Set(BAN_LEGENDES_2V2.map(banKey));

  // ---------- Noms et étiquettes ----------
  // Nom complet au sens des règles (132.4) : « Nom, Sous-titre ». Les promos RiftHunt ont déjà
  // le sous-titre dans le nom, parfois suivi d'une mention entre parenthèses (« (Champion) »).
  const fullName = c => { const b = String(c.name_en).replace(/\s*\([^)]*\)\s*$/, '').trim(); return c.subtitle && !b.includes(',') ? `${b}, ${c.subtitle}` : b; };
  const nameKey = c => (c._nk ||= norm(fullName(c)));
  const shortName = c => fullName(c).split(',')[0].trim();
  const tagsOf = c => (c.tags || []).map(t => TAG_ALIAS[t] || t);
  const is = (c, t) => c.card_types.includes(t);
  const isToken = c => c.super_types.includes('token');
  let CHAMP_TAGS = null;
  function champTags() {
    if (CHAMP_TAGS) return CHAMP_TAGS;
    CHAMP_TAGS = new Set();
    for (const c of C.S.cards) if (is(c, 'unit') && c.super_types.includes('champion') && tagsOf(c).includes(shortName(c))) CHAMP_TAGS.add(shortName(c));
    return CHAMP_TAGS;
  }
  const legendTag = l => { if (!l) return null; const t = tagsOf(l); return t.find(x => champTags().has(x)) || t[t.length - 1] || null; };
  const versionsOf = c => C.S.cards.filter(x => nameKey(x) === nameKey(c) && !isToken(x)).sort(C.SORTS.ref);
  const card = id => C.S.byId[id];
  const priceOf = c => (c?.price == null ? null : +c.price);

  // ---------- État ----------
  const V = { tab: 'miens', fmt: 'tous', who: 'tous', q: '', decks: [], rows: {}, loaded: false,
    deck: null, panel: 'deck', pool: { q: '', type: '', compat: true, owned: false, all: false, champ: false, target: 'auto', shown: 60 } };
  const profile = id => C.S.profiles.find(p => p.id === id);

  async function all(query) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await query().range(from, from + 999);
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) return out;
    }
  }
  async function loadDecks() {
    const [decks, rows] = await Promise.all([
      all(() => sb.from('decks').select('id,author_id,name,format,legend_id,notes,created_at,updated_at').order('updated_at', { ascending: false }).order('id')),
      all(() => sb.from('deck_cards').select('deck_id,card_id,zone,quantity').order('deck_id').order('zone').order('card_id')),
    ]);
    V.rows = {};
    for (const r of rows) (V.rows[r.deck_id] ||= new Map()).set(r.zone + '|' + r.card_id, r.quantity);
    V.decks = decks.map(d => ({ ...d, cards: V.rows[d.id] || new Map() }));
    V.loaded = true;
  }
  // ---------- Decks officiels (decks de champions de Riot, 2026-12-08) ----------
  // Listes dans precons.js ; chaque code « OGN-251 » vise la version normale de la galerie officielle.
  const OFF = 'officiel-';
  let PRECONS = null;
  function baseCard(set, num) {
    const pre = `${set}-${String(num).padStart(3, '0')}/`;
    const m = C.S.cards.filter(c => !isToken(c) && c.set_code === set && (c.public_code ? c.public_code.toUpperCase().startsWith(pre) : c.collector_number === num));
    return m.sort((a, b) => (b.variant === 'normale') - (a.variant === 'normale') || (b.origine === 'riot') - (a.origine === 'riot') || a.id.localeCompare(b.id))[0] || null;
  }
  function precons() {
    if (PRECONS) return PRECONS;
    PRECONS = (window.RIFT_PRECONS || []).slice().reverse().map(p => {
      const set = C.S.sets[p.extension];
      const d = { id: OFF + p.id, author_id: null, official: { ...p, setName: set?.name_fr || p.extension }, name: p.produit === 'showdown' ? `Deck Showdown ${p.nom}` : `Deck de champion ${p.nom}`, format: 'construit',
        legend_id: null, created_at: p.sortie, updated_at: p.sortie, cards: new Map(), unknown: [] };
      let champ = false;
      for (const tok of p.liste.trim().split(/\s+/)) {
        const m = tok.match(/^(\d+)x([A-Z]+)-(\d+)$/), c = m && baseCard(m[2], +m[3]);
        if (!c) { d.unknown.push(tok); continue; }
        let n = +m[1];
        if (is(c, 'legend')) { d.legend_id = c.id; continue; }
        const zone = is(c, 'battlefield') ? 'champs_de_bataille' : is(c, 'rune') ? 'runes' : 'principal';
        if (zone === 'principal' && !champ && fullName(c) === p.champion) { d.cards.set('champion|' + c.id, 1); champ = true; n--; }
        if (n > 0) d.cards.set(zone + '|' + c.id, (d.cards.get(zone + '|' + c.id) || 0) + n);
      }
      const sd = p.produit === 'showdown';
      d.notes = (sd ? `Produit officiel Riot : deck ${p.nom} du coffret Showdown « ${p.coffretNom} » (deux decks par coffret ; ${d.official.setName}, sorti le ${dateLongue(p.sortie)}), 56 cartes, jetons non repris. `
          : `Produit officiel Riot : deck de champion ${p.nom} (${d.official.setName}, sorti le ${dateLongue(p.sortie)}), 56 cartes, jetons non repris. `)
        + `Liste relevée le ${sd ? '12' : '8'} décembre 2026 (source : ${p.source}). Champion choisi proposé : ${p.champion}.`
        + (d.unknown.length ? ` Cartes introuvables dans la base, non reprises : ${d.unknown.join(', ')}.` : '');
      return d;
    });
    return PRECONS;
  }
  const dateLongue = s => new Date(s + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const findDeck = id => V.decks.find(x => x.id === id) || (String(id).startsWith(OFF) ? precons().find(x => x.id === id) : null);
  const nCards = d => (d.legend_id ? 1 : 0) + [...d.cards.values()].reduce((a, n) => a + n, 0);
  // Showdown (2026-12-12) : l'autre deck du même coffret
  const partnerOf = d => d.official?.coffret ? precons().find(x => x !== d && x.official.coffret === d.official.coffret) || null : null;
  const offLabel = o => o.produit === 'showdown' ? `Showdown · ${esc(o.setName)}` : `Officiel · ${esc(o.setName)}`;

  const entries = (d, zone) => [...d.cards.entries()].map(([k, n]) => { const [z, id] = k.split('|'); return { zone: z, id, n, c: card(id) }; })
    .filter(e => (!zone || e.zone === zone));
  const sumZone = (d, zone) => entries(d, zone).reduce((a, e) => a + e.n, 0);

  // ---------- Légalité ----------
  function legality(d) {
    const out = [], L = card(d.legend_id), tag = legendTag(L);
    const add = (level, kind, label, detail = '') => out.push({ level, kind, label, detail });
    const names = list => [...new Set(list.map(e => e.c ? fullName(e.c) : e.id))].map(esc).join(', ');
    const allowed = L ? new Set([...L.domains, 'colorless']) : null;
    // Légende
    if (!L) add('err', 'count', 'Légende', 'Aucune Légende choisie.');
    else if (!is(L, 'legend')) add('err', 'rule', 'Légende', `${esc(fullName(L))} n'est pas une Légende.`);
    else add('ok', 'count', 'Légende', `${esc(fullName(L))} · ${L.domains.map(x => esc(LIB.domaines.find(y => y.id === x)?.nom || x)).join(' + ')} · étiquette ${esc(tag || '?')}`);
    // Champion choisi
    const ch = entries(d, 'champion'), nCh = ch.reduce((a, e) => a + e.n, 0);
    if (nCh !== 1) add('err', 'count', 'Champion choisi', nCh ? `${nCh} cartes au lieu d'une.` : 'Aucun champion choisi.');
    else {
      const c = ch[0].c;
      if (!c || !is(c, 'unit') || !c.super_types.includes('champion')) add('err', 'rule', 'Champion choisi', `${names(ch)} n'est pas une unité Champion.`);
      else if (L && !tagsOf(c).includes(tag)) add('err', 'rule', 'Champion choisi', `${esc(fullName(c))} ne porte pas l'étiquette ${esc(tag)} de la Légende.`);
      else add('ok', 'count', 'Champion choisi', esc(fullName(c)));
    }
    // Deck principal
    const main = entries(d, 'principal'), nMain = sumZone(d, 'principal') + nCh;
    if (nMain < 40) add('err', 'count', 'Deck principal', `${nMain} / 40 cartes, Champion choisi compris (40 au minimum).`);
    else add('ok', 'count', 'Deck principal', `${nMain} cartes, Champion choisi compris${nMain > 40 ? ' (plus de 40 : permis par les règles)' : ''}.`);
    const badMain = [...main, ...entries(d, 'reserve')].filter(e => !e.c || isToken(e.c) || !e.c.card_types.some(t => MAIN_TYPES.includes(t)));
    if (badMain.length) add('err', 'rule', 'Cartes du deck', `Seules les unités, sorts et équipements vont dans le deck principal et la réserve : ${names(badMain)}.`);
    // Exemplaires par nom (deck principal + champion + réserve)
    const per = new Map();
    for (const e of [...main, ...ch, ...entries(d, 'reserve')]) if (e.c) per.set(nameKey(e.c), { c: e.c, n: (per.get(nameKey(e.c))?.n || 0) + e.n });
    const over = [...per.values()].filter(x => x.n > 3);
    if (over.length) add('err', 'rule', '3 exemplaires au plus', over.map(x => `${esc(fullName(x.c))} ×${x.n}`).join(', ') + ' (deck principal, champion et réserve réunis).');
    else add('ok', 'rule', '3 exemplaires au plus', 'Par nom complet, réserve comprise.');
    // Signatures
    const sig = main.filter(e => e.c?.super_types.includes('signature')), nSig = sig.reduce((a, e) => a + e.n, 0);
    if (nSig > 3) add('err', 'rule', 'Cartes Signature', `${nSig} au total (3 au plus).`);
    const sigBad = L ? [...sig, ...entries(d, 'reserve').filter(e => e.c?.super_types.includes('signature'))].filter(e => !tagsOf(e.c).includes(tag)) : [];
    if (sigBad.length) add('err', 'rule', 'Cartes Signature', `Étiquette différente de celle de la Légende (${esc(tag)}) : ${names(sigBad)}.`);
    if (nSig <= 3 && !sigBad.length) add('ok', 'rule', 'Cartes Signature', `${nSig} / 3${L ? `, étiquette ${esc(tag)}` : ''}.`);
    // Domaines
    if (L) {
      const pool = [...main, ...ch, ...entries(d, 'reserve'), ...entries(d, 'runes'), ...entries(d, 'champs_de_bataille')].filter(e => e.c);
      const off = pool.filter(e => e.c.domains.length && !e.c.domains.every(x => allowed.has(x)));
      const unknown = pool.filter(e => !e.c.domains.length);
      if (off.length) add('err', 'rule', 'Domaines', `Hors des domaines de la Légende : ${names(off)}.`);
      else add('ok', 'rule', 'Domaines', 'Toutes les cartes respectent les domaines de la Légende.');
      if (unknown.length) add('warn', 'rule', 'Domaine inconnu', `Domaine absent des données : ${names(unknown)}. À vérifier sur la carte.`);
    } else add('wait', 'rule', 'Domaines', 'En attente de la Légende.');
    // Runes
    const runes = entries(d, 'runes'), nRunes = sumZone(d, 'runes');
    const badRunes = runes.filter(e => !e.c || !is(e.c, 'rune'));
    if (badRunes.length) add('err', 'rule', 'Runes', `Pas des runes : ${names(badRunes)}.`);
    // Choix de Bastien (2026-12-06) : runes facultatives dans Rift+ (les règles officielles en exigent 12)
    if (!nRunes) add('info', 'rule', 'Runes', 'Non renseignées (facultatives dans Rift+). En tournoi : exactement 12 runes des domaines de la Légende.');
    else if (nRunes !== 12) add('warn', 'rule', 'Runes', `${nRunes} / 12 : les règles officielles en exigent exactement 12 (non bloquant dans Rift+).`);
    else if (!badRunes.length) add('ok', 'rule', 'Runes', '12 / 12.');
    // Champs de bataille
    const bf = entries(d, 'champs_de_bataille'), nBf = sumZone(d, 'champs_de_bataille');
    const badBf = bf.filter(e => !e.c || !is(e.c, 'battlefield'));
    if (badBf.length) add('err', 'rule', 'Champs de bataille', `Pas des champs de bataille : ${names(badBf)}.`);
    const bfNames = new Map(); for (const e of bf) if (e.c) bfNames.set(nameKey(e.c), (bfNames.get(nameKey(e.c)) || 0) + e.n);
    const dupBf = [...bfNames.values()].some(n => n > 1);
    if (dupBf) add('err', 'rule', 'Champs de bataille', 'Deux champs de bataille portent le même nom.');
    if (nBf !== 3) add('err', 'count', 'Champs de bataille', `${nBf} / 3.`);
    else if (!badBf.length && !dupBf) add('ok', 'count', 'Champs de bataille', '3 / 3, noms différents.');
    // Réserve
    const nRes = sumZone(d, 'reserve');
    if (nRes > 10) add('err', 'rule', 'Réserve', `${nRes} / 10 (10 au plus).`);
    else add('ok', 'rule', 'Réserve', `${nRes} / 10.`);
    // Interdictions
    const every = [...(L ? [{ c: L, id: L.id, n: 1 }] : []), ...entries(d)].filter(e => e.c);
    const banned = every.filter(e => BAN.has(banKey(fullName(e.c))) || (d.format === '2v2' && is(e.c, 'legend') && (BAN2V2.has(banKey(fullName(e.c))) || BAN2V2.has(banKey(shortName(e.c))))));
    if (banned.length) add('err', 'rule', 'Cartes interdites', `${names(banned)} (liste du ${BANS_DATE}).`);
    else add('ok', 'rule', 'Cartes interdites', `Aucune (liste du ${BANS_DATE}${d.format === 'multijoueur' ? ', celle du Construit' : ''}).`);
    if (d.format === '2v2') add('info', 'rule', '2v2', 'Deux coéquipiers ne peuvent pas jouer la même Légende ni les mêmes champs de bataille : à vérifier entre vos deux decks.');
    const errs = out.filter(x => x.level === 'err');
    const status = !errs.length ? 'legal' : errs.some(x => x.kind === 'rule') ? 'illegal' : 'incomplet';
    return { items: out, status, nMain, nRunes, nBf, nRes };
  }
  const STATUS = { legal: 'Légal', incomplet: 'Incomplet', illegal: 'Non légal' };

  // ---------- Valeur et compatibilité ----------
  function ownedByName(user) {
    const m = new Map();
    for (const [id, q] of Object.entries(C.S.col[user] || {})) { const c = card(id); if (c) m.set(nameKey(c), (m.get(nameKey(c)) || 0) + q.normale + q.foil); }
    return m;
  }
  function needs(d) {           // besoin par nom complet, toutes zones, Légende comprise
    const m = new Map();
    const add = (c, n) => { if (!c) return; const k = nameKey(c); const x = m.get(k) || { c, n: 0 }; x.n += n; m.set(k, x); };
    add(card(d.legend_id), 1);
    for (const e of entries(d)) add(e.c, e.n);
    return m;
  }
  function compat(d, user, need = needs(d)) {
    const own = ownedByName(user);
    let total = 0, have = 0, missCost = 0, noPrice = 0; const missing = [];
    for (const [k, x] of need) {
      total += x.n; const h = Math.min(x.n, own.get(k) || 0); have += h;
      if (h < x.n) { const p = priceOf(x.c); missing.push({ c: x.c, n: x.n - h }); if (p == null) noPrice += x.n - h; else missCost += p * (x.n - h); }
    }
    return { total, have, pct: total ? Math.floor((have / total) * 1000) / 10 : 0, missing, missCost, noPrice };
  }
  function value(d) {
    let v = 0, noPrice = 0;
    const L = card(d.legend_id); const list = [...(L ? [{ c: L, n: 1 }] : []), ...entries(d)];
    for (const e of list) { const p = priceOf(e.c); if (p == null) noPrice += e.n; else v += p * e.n; }
    return { v, noPrice };
  }
  const pctTxt = v => v.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %';

  // ---------- Bibliothèque ----------
  const art = (c, cls = '') => `<span class="art ${cls}${c?.image_url ? '' : ' noimg'}">${c?.image_url ? `<img src="${esc(C.thumb(c.image_url))}" data-full="${esc(c.image_url)}" alt="" loading="lazy" onerror="riftImgFallback(this)" onload="riftImgLoaded(this)">` : ''}</span>`;
  const who = p => `<span class="who"><i class="dot" style="--d:${esc(p?.couleur || 'var(--line)')}"></i>${esc(p?.pseudo || '?')}</span>`;
  const domDots = c => (c?.domains || []).map(x => `<i class="dot" style="--d:${C.domColor(x)}"></i>`).join('');
  const dateCourte = s => new Date(s).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

  function library() {
    const me = uid();
    const mine = V.decks.filter(d => d.author_id === me), others = V.decks.filter(d => d.author_id !== me);
    const off = V.tab === 'officiels';
    const base = V.tab === 'miens' ? mine : off ? precons() : others;
    const q = norm(V.q);
    const list = base.filter(d => (off || V.fmt === 'tous' || d.format === V.fmt) && (V.tab !== 'autres' || V.who === 'tous' || d.author_id === V.who)
      && (!q || norm(d.name + ' ' + (card(d.legend_id) ? fullName(card(d.legend_id)) + ' ' + legendTag(card(d.legend_id)) : '') + (off ? ' ' + d.official.setName + (d.official.produit === 'showdown' ? ' showdown ' + d.official.coffretNom : ' champion') : '')).includes(q)));
    const autres = C.S.profiles.filter(p => p.id !== me);
    return `<div class="col-tabs" role="tablist">
        <button role="tab" data-dktab="miens" aria-selected="${V.tab === 'miens'}">Mes decks <span class="n">${mine.length}</span></button>
        <button role="tab" data-dktab="autres" aria-selected="${V.tab === 'autres'}">Decks des autres <span class="n">${others.length}</span></button>
        <button role="tab" data-dktab="officiels" aria-selected="${off}">Decks officiels <span class="n">${precons().length}</span></button>
      </div>
      <div class="toolbar">
        <label class="search glass"><svg><use href="#ico-search"/></svg><input id="dkSearch" type="search" placeholder="Rechercher un deck ou une Légende…" aria-label="Rechercher un deck" autocomplete="off" value="${esc(V.q)}"></label>
        ${V.tab === 'autres' ? `<label class="pill glass"><svg><use href="#ico-profile"/></svg><select id="dkWho" aria-label="Joueur"><option value="tous">Tous les joueurs</option>${autres.map(p => `<option value="${esc(p.id)}"${V.who === p.id ? ' selected' : ''}>${esc(p.pseudo)}</option>`).join('')}</select></label>` : ''}
        ${V.tab === 'miens' ? `<button type="button" class="primary" data-dkact="new"><span aria-hidden="true">+</span> Nouveau deck</button><button type="button" class="pill glass" data-dkact="import">Importer</button>` : ''}
      </div>
      ${off ? '<p class="col-muted dk-off-intro">Decks de champions et decks des coffrets Showdown (deux decks par coffret) vendus par Riot, tels qu\'ils sortent de la boîte (56 cartes, jetons non repris). Copie-les dans tes decks pour les modifier, ou ajoute leurs cartes à ta collection si tu as acheté le produit.</p>'
        : `<div class="col-views" role="group" aria-label="Format">${[['tous', 'Tous les formats'], ...Object.entries(FORMATS)].map(([k, l]) => `<button type="button" data-dkfmt="${k}" aria-pressed="${V.fmt === k}">${l}</button>`).join('')}</div>`}
      <div class="dk-list">${list.map(deckTile).join('') || `<p class="empty">${off ? 'Aucun deck officiel pour cette recherche.' : V.tab === 'miens' ? (mine.length ? 'Aucun deck pour ces critères.' : 'Aucun deck pour l\'instant. Crée ton premier deck avec « Nouveau deck », ou copie celui d\'un ami depuis « Decks des autres ».') : (others.length ? 'Aucun deck pour ces critères.' : 'Tes amis n\'ont encore créé aucun deck.')}</p>`}</div>`;
  }
  function deckTile(d) {
    const L = card(d.legend_id), lg = legality(d), val = value(d), cp = compat(d, uid());
    const mine = d.author_id === uid(), off = d.official;
    return `<article class="glass dk-tile">
      <button type="button" class="dk-tile-art" data-dkopen="${esc(d.id)}" aria-label="Ouvrir ${esc(d.name)}">${art(L)}</button>
      <div class="dk-tile-body">
        <div class="dk-tile-head"><span class="dk-badge ${lg.status}">${STATUS[lg.status]}</span><span class="num">${off ? offLabel(off) : esc(FORMATS[d.format] || d.format)}</span></div>
        <h2><button type="button" class="dk-name" data-dkopen="${esc(d.id)}">${esc(d.name)}</button></h2>
        <p class="col-muted">${L ? `${domDots(L)} ${esc(fullName(L))}` : 'Sans Légende'}${mine || off ? '' : ` · ${who(profile(d.author_id))}`} · ${off ? 'sorti le ' : ''}${dateCourte(d.updated_at)}</p>
        ${off && d.unknown.length ? `<p class="col-muted dk-miss">${d.unknown.length} carte(s) introuvable(s) dans la base : ${esc(d.unknown.join(', '))}</p>` : ''}
        <div class="detail-row"><span>Cartes</span><b>${lg.nMain} + ${lg.nRunes} runes + ${lg.nBf} champs</b></div>
        <div class="detail-row"><span>Valeur</span><b>${euro(val.v)}${val.noPrice ? ` <small class="num">(${val.noPrice} sans prix)</small>` : ''}</b></div>
        <div class="col-bar"><div class="col-line"><span>Ma collection</span><span class="num">${cp.have} / ${cp.total} · ${pctTxt(cp.pct)}</span></div><div class="col-track"><i style="width:${cp.pct}%"></i></div></div>
        <div class="dk-actions">
          <button type="button" class="pill glass" data-dkopen="${esc(d.id)}">${mine ? 'Modifier' : 'Consulter'}</button>
          ${mine ? '' : `<button type="button" class="pill glass" data-dkcopy="${esc(d.id)}">Copier dans mes decks</button>`}
          ${off ? `<button type="button" class="pill glass" data-dkaddcol="${esc(d.id)}">Ajouter à ma collection</button>` : ''}
          <button type="button" class="pill glass" data-dkexport="${esc(d.id)}">Exporter</button>
        </div>
      </div></article>`;
  }

  // ---------- Constructeur ----------
  const ro = () => V.deck && V.deck.author_id !== uid();
  function poolList() {
    const d = V.deck, L = card(d.legend_id), P = V.pool;
    const allowed = L ? new Set([...L.domains, 'colorless']) : null;
    const words = norm(P.q).split(/\s+/).filter(Boolean);
    const type = P.type;
    const mineOwned = ownedByName(uid());
    return C.S.cards.filter(c => {
      if (isToken(c) || !c.card_types.length) return false;
      if (!P.all && !(c.variant === 'normale' && c.origine === 'riot')) return false;
      if (type && !is(c, type)) return false;
      if (P.compat && allowed && !is(c, 'legend') && c.domains.length && !c.domains.every(x => allowed.has(x))) return false;
      if (P.compat && L && c.super_types.includes('signature') && !tagsOf(c).includes(legendTag(L))) return false;
      if (P.owned && !mineOwned.get(nameKey(c))) return false;
      // Suggestion de Bastien (2026-12-06) : unités Champion portant l'étiquette de la Légende
      if (P.champ && !(L && is(c, 'unit') && c.super_types.includes('champion') && tagsOf(c).includes(legendTag(L)))) return false;
      for (const w of words) if (!c.hay.includes(w)) return false;
      return true;
    }).sort((a, b) => (a.energy ?? 99) - (b.energy ?? 99) || fullName(a).localeCompare(fullName(b)) || C.SORTS.ref(a, b));
  }
  function inDeck(c) {
    const d = V.deck; let n = d.legend_id === c.id ? 1 : 0;
    for (const z of ZONES) n += d.cards.get(z.id + '|' + c.id) || 0;
    return n;
  }
  function poolHtml() {
    const P = V.pool, list = poolList(), own = ownedByName(uid());
    const types = [['', 'Tous les types'], ...LIB.ordreTypes.map(t => [t, LIB.types[t]])];
    return `<div class="dk-pool-head">
        <label class="search glass"><svg><use href="#ico-search"/></svg><input id="dkPoolQ" type="search" placeholder="Nom, texte, étiquette…" aria-label="Rechercher une carte à ajouter" autocomplete="off" value="${esc(P.q)}"></label>
        <label class="pill glass"><select id="dkPoolType" aria-label="Type de carte">${types.map(([v, l]) => `<option value="${v}"${P.type === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="pill glass"><select id="dkTarget" aria-label="Zone d'ajout"><option value="auto"${P.target === 'auto' ? ' selected' : ''}>Ajout automatique</option><option value="reserve"${P.target === 'reserve' ? ' selected' : ''}>Ajout en réserve</option></select></label>
      </div>
      <div class="dk-pool-checks">
        <label class="check"><input type="checkbox" id="dkChamp"${P.champ ? ' checked' : ''}${card(V.deck.legend_id) ? '' : ' disabled'}>Champions de la Légende</label>
        <label class="check"><input type="checkbox" id="dkCompat"${P.compat ? ' checked' : ''}>Compatibles avec la Légende</label>
        <label class="check"><input type="checkbox" id="dkOwned"${P.owned ? ' checked' : ''}>Possédées</label>
        <label class="check"><input type="checkbox" id="dkAll"${P.all ? ' checked' : ''}>Toutes les versions</label>
        <span class="count">${nb(list.length)} carte${list.length > 1 ? 's' : ''}${card(V.deck.legend_id) ? '' : ' · commence par choisir la Légende'}</span>
      </div>
      <div class="grid dk-pool-grid">${list.slice(0, P.shown).map(c => {
        const n = inDeck(c), o = own.get(nameKey(c)) || 0;
        return `<div class="dk-card${n ? ' in' : ''}">
          <button type="button" class="card dk-card-art" data-card="${esc(c.id)}" aria-label="Fiche de ${esc(fullName(c))}">${art(c)}${n ? `<span class="dk-card-n">×${n}</span>` : ''}</button>
          <div class="dk-card-meta"><span class="card-name" title="${esc(fullName(c))}">${esc(fullName(c))}</span>
            <span class="card-desc">${domDots(c)}${c.energy != null ? `<b class="dk-cost">${c.energy}</b>` : ''}${esc(LIB.types[c.card_types[0]] || '')}${c.variant !== 'normale' ? ' · ' + esc(LIB.variantes[c.variant]) : ''}</span>
            <span class="card-desc ${o ? 'dk-have' : 'dk-miss'}">${o ? `${o} possédée${o > 1 ? 's' : ''}` : 'Non possédée'}</span></div>
          <div class="dk-card-btns">${n ? `<button type="button" class="step" data-dkrem="${esc(c.id)}" aria-label="Retirer ${esc(fullName(c))}">−</button>` : ''}<button type="button" class="step dk-add" data-dkadd="${esc(c.id)}" aria-label="Ajouter ${esc(fullName(c))}">+</button></div>
        </div>`;
      }).join('') || '<p class="empty">Aucune carte pour ces critères.</p>'}</div>
      ${list.length > P.shown ? '<div class="more-wrap"><button type="button" class="pill glass" data-dkact="poolmore">Afficher plus</button></div>' : ''}`;
  }

  // Récapitulatif compact du deck
  function entryRow(e) {
    const c = e.c, mine = !ro(), vers = c ? versionsOf(c) : [];
    const own = ownedByName(uid()).get(c ? nameKey(c) : '') || 0;
    const ver = vers.length > 1 && mine
      ? `<select class="dk-version" data-dkver="${esc(e.zone + '|' + e.id)}" aria-label="Version de ${esc(c ? fullName(c) : e.id)}">${vers.map(v => `<option value="${esc(v.id)}"${v.id === e.id ? ' selected' : ''}>${esc(LIB.variantes[v.variant])} · ${esc(v.public_code || v.id)} · ${euro(v.price)}</option>`).join('')}</select>`
      : (c && c.variant !== 'normale' ? `<small>${esc(LIB.variantes[c.variant])}</small>` : '');
    return `<div class="dk-row">
      <span class="dk-cost${c?.energy == null ? ' none' : ''}">${c?.energy ?? ''}</span>
      <span class="dk-row-main"><button type="button" class="dk-row-name" data-card="${esc(e.id)}" title="${esc(c ? fullName(c) : e.id)}">${domDots(c)}${esc(c ? fullName(c) : e.id)}</button>${ver}</span>
      <span class="dk-row-q${own >= e.n ? '' : ' dk-miss'}" title="${own >= e.n ? `Possédée (${own})` : `Il t'en manque ${e.n - own}`}">×${e.n}</span>
      ${mine ? `<span class="dk-mini"><button type="button" class="step" data-dkstep="-1" data-key="${esc(e.zone + '|' + e.id)}" aria-label="Retirer un exemplaire">−</button><button type="button" class="step" data-dkstep="1" data-key="${esc(e.zone + '|' + e.id)}" aria-label="Ajouter un exemplaire">+</button></span>` : ''}
    </div>`;
  }
  function compositionHtml() {
    const d = V.deck, L = card(d.legend_id), lg = legality(d), val = value(d), cp = compat(d, uid());
    const goal = { champion: '/ 1', principal: `${lg.nMain} / 40`, runes: '/ 12 · facultatif', champs_de_bataille: '/ 3', reserve: '/ 10' };
    const head = `<div class="dk-recap-head"><span><b>${euro(val.v)}</b><small>valeur</small></span><span><b>${pctTxt(cp.pct)}</b><small>ma collection</small></span><span class="dk-badge ${lg.status}">${STATUS[lg.status]}</span></div>`;
    const legend = `<section class="dk-zone"><h3>Légende <span class="num">${L ? 1 : 0} / 1</span></h3>${L
      ? `<div class="dk-row dk-legend">${art(L)}<span class="dk-row-main"><button type="button" class="dk-row-name" data-card="${esc(L.id)}">${domDots(L)}${esc(fullName(L))}</button><small>${esc(L.domains.map(x => LIB.domaines.find(y => y.id === x)?.nom || x).join(' + '))} · ${esc(legendTag(L) || '?')}</small></span>${ro() ? '' : `<span class="dk-mini"><button type="button" class="step" data-dkact="unlegend" aria-label="Retirer la Légende">−</button></span>`}</div>`
      : `<p class="col-muted">${ro() ? 'Aucune Légende.' : 'Choisis une Légende dans la liste : elle fixe les deux domaines du deck.'}</p>`}</section>`;
    return head + legend + ZONES.map(z => {
      const list = entries(d, z.id).sort((a, b) => (a.c?.energy ?? 99) - (b.c?.energy ?? 99) || (a.c ? fullName(a.c) : a.id).localeCompare(b.c ? fullName(b.c) : b.id));
      if ((z.id === 'reserve' || z.id === 'runes') && !list.length) return ro() ? '' : `<section class="dk-zone"><h3>${z.nom} <span class="num">0 ${goal[z.id]}</span></h3><p class="col-muted">${z.id === 'reserve' ? 'Facultative : choisis « Ajout en réserve ».' : 'Facultatives dans Rift+.'}</p></section>`;
      const n = sumZone(d, z.id);
      return `<section class="dk-zone"><h3>${z.nom} <span class="num">${z.id === 'principal' ? goal.principal : `${n} ${goal[z.id]}`}</span></h3>${list.map(entryRow).join('') || '<p class="col-muted">Vide.</p>'}</section>`;
    }).join('');
  }
  function bars(title, rows, total) {
    const max = Math.max(1, ...rows.map(r => r[1]));
    return `<section class="glass col-panel"><h2>${title}</h2>${rows.map(([l, n]) => `<div class="col-bar"><div class="col-line"><span>${l}</span><span class="num">${n}${total ? ' · ' + pctTxt(Math.round((n / total) * 1000) / 10) : ''}</span></div><div class="col-track"><i style="width:${(n / max) * 100}%"></i></div></div>`).join('')}</section>`;
  }
  function analyseHtml() {
    const d = V.deck, main = [...entries(d, 'principal'), ...entries(d, 'champion')].filter(e => e.c), total = main.reduce((a, e) => a + e.n, 0);
    const count = (fn, keys) => keys.map(([k, l]) => [l, main.filter(e => fn(e.c) === k).reduce((a, e) => a + e.n, 0)]);
    const energies = [0, 1, 2, 3, 4, 5, 6].map(v => [String(v), String(v)]).concat([['7+', '7 et plus']]);
    const eKey = c => c.energy == null ? '—' : c.energy >= 7 ? '7+' : String(c.energy);
    const avg = total ? (main.reduce((a, e) => a + (e.c.energy ?? 0) * e.n, 0) / total) : 0;
    const doms = LIB.domaines.map(x => [x.nom, main.filter(e => e.c.domains.includes(x.id)).reduce((a, e) => a + e.n, 0)]).filter(r => r[1]);
    const runes = LIB.domaines.map(x => [x.nom, entries(d, 'runes').filter(e => e.c?.domains.includes(x.id)).reduce((a, e) => a + e.n, 0)]).filter(r => r[1]);
    const val = value(d), need = needs(d);
    const players = C.S.profiles.map(p => ({ p, cp: compat(d, p.id, need) }));
    const meCp = players.find(x => x.p.id === uid())?.cp || compat(d, uid(), need);
    const miss = meCp.missing.sort((a, b) => (priceOf(b.c) ?? -1) - (priceOf(a.c) ?? -1));
    return `<div class="col-kpis dk-kpis">
        <div class="glass col-panel"><small>Valeur du deck</small><strong>${euro(val.v)}</strong><small>${val.noPrice ? `${val.noPrice} carte(s) sans prix` : 'Prix tendance du jour, version choisie'}</small></div>
        <div class="glass col-panel"><small>Coût moyen</small><strong>${avg.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}</strong><small>Énergie, deck principal</small></div>
        <div class="glass col-panel"><small>Ma collection</small><strong>${pctTxt(meCp.pct)}</strong><small>${meCp.have} / ${meCp.total} cartes, toutes versions</small></div>
        <div class="glass col-panel"><small>Coût manquant</small><strong>${euro(meCp.missCost)}</strong><small>${meCp.noPrice ? `${meCp.noPrice} carte(s) sans prix` : 'Pour compléter avec ta collection'}</small></div>
      </div>
      <div class="col-pair">${bars('Courbe d\'énergie', energies.map(([k, l]) => [l, main.filter(e => eKey(e.c) === k).reduce((a, e) => a + e.n, 0)]), total)}
        ${bars('Types de cartes', count(c => c.card_types.find(t => MAIN_TYPES.includes(t)), MAIN_TYPES.map(t => [t, LIB.types[t]])), total)}</div>
      <div class="col-pair">${bars('Coût en pouvoir', count(c => c.power == null ? 0 : c.power, [[0, 'Aucun'], [1, '1'], [2, '2'], [3, '3'], [4, '4']]), total)}
        ${bars('Domaines (deck principal)', doms.length ? doms : [['—', 0]], 0)}</div>
      <div class="col-pair">${runes.length ? bars('Runes par domaine', runes, 12) : '<section class="glass col-panel"><h2>Runes par domaine</h2><p class="col-muted">Runes non renseignées (facultatives).</p></section>'}
        <section class="glass col-panel"><h2>Compatibilité des collections</h2>${players.map(({ p, cp }) => `<div class="col-bar"><div class="col-line">${who(p)}<span class="num">${cp.have} / ${cp.total} · ${pctTxt(cp.pct)} · manque ${euro(cp.missCost)}</span></div><div class="col-track"><i style="width:${cp.pct}%;background:${esc(p.couleur)}"></i></div></div>`).join('')}
        <p class="col-muted">Toutes les versions d'une carte comptent (même nom complet), normales et foils.</p></section></div>
      <section class="glass col-panel"><h2>Cartes qui me manquent</h2>${miss.map(m => `<div class="col-entry"><button type="button" class="col-smallart" data-card="${esc(m.c.id)}" aria-label="Fiche de ${esc(fullName(m.c))}">${art(m.c)}</button><span class="col-entry-name"><b>${esc(fullName(m.c))}</b><small>×${m.n} · ${euro(priceOf(m.c))} l'unité</small></span><span class="num">${priceOf(m.c) == null ? '—' : euro(priceOf(m.c) * m.n)}</span></div>`).join('') || '<p class="col-muted">Aucune : tu as toutes les cartes du deck.</p>'}
        ${miss.length ? '<button type="button" class="pill glass dk-shop" data-dkact="shopping">Exporter la liste d\'achat</button>' : ''}</section>`;
  }
  function legaliteHtml() {
    const d = V.deck, lg = legality(d);
    const icon = { ok: '✓', err: '✕', warn: '!', info: 'i', wait: '…' };
    return `<section class="glass col-panel"><h2>Légalité · ${esc(FORMATS[d.format])} <span class="dk-badge ${lg.status}">${STATUS[lg.status]}</span></h2>
      ${lg.items.map(x => `<div class="dk-check ${x.level}"><span class="dk-ico" aria-hidden="true">${icon[x.level]}</span><span><b>${esc(x.label)}</b><small>${x.detail}</small></span></div>`).join('')}
      <p class="col-muted">Règles officielles : Core Rules du 9 octobre 2026 (103, 487-491), Tournament Rules (réserve), interdictions du ${BANS_DATE}. La légalité ne dépend pas de la collection ; un deck incomplet reste enregistré.</p></section>`;
  }
  function editorHtml() {
    const d = V.deck, p = profile(d.author_id), lg = legality(d), mine = !ro();
    const build = V.panel === 'cartes' || V.panel === 'deck';
    const tabs = [['construction', 'Construction', 'dk-tab-pc'], ['cartes', 'Cartes', 'dk-tab-mob'], ['deck', `Deck <span class="n">${lg.nMain}</span>`, 'dk-tab-mob'], ['analyse', 'Analyse', ''], ['legalite', 'Légalité', '']]
      .filter(([k]) => mine || k !== 'cartes');
    const sel = k => k === 'construction' ? build : V.panel === k;
    return `<div class="dk-top">
        <button type="button" class="pill glass" data-dkact="back" aria-label="Retour à la liste des decks">← Decks</button>
        ${mine ? `<label class="dk-title"><span class="sr">Nom du deck</span><input id="dkName" maxlength="80" value="${esc(d.name)}" autocomplete="off"></label>
          <label class="pill glass"><select id="dkFormat" aria-label="Format">${Object.entries(FORMATS).map(([k, l]) => `<option value="${k}"${d.format === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`
        : `<h1 class="dk-title-ro">${esc(d.name)}</h1><span class="num">${d.official ? (d.official.produit === 'showdown' ? `Coffret Showdown « ${esc(d.official.coffretNom)} » · ${esc(d.official.setName)}` : `Deck officiel · ${esc(d.official.setName)}`) : who(p)} · ${esc(FORMATS[d.format])}</span>`}
        <span class="dk-badge ${lg.status}" id="dkStatus">${STATUS[lg.status]}</span>
        <span class="count" id="dkSave" aria-live="polite">${mine ? 'Enregistré' : 'Consultation'}</span>
        <span class="dk-top-actions">
          ${mine ? '' : '<button type="button" class="primary" data-dkact="copy">Copier dans mes decks</button>'}
          ${d.official ? `<button type="button" class="pill glass" data-dkaddcol="${esc(d.id)}">Ajouter à ma collection</button>` : ''}
          <button type="button" class="pill glass" data-dkact="export">Exporter</button>
          ${mine ? `<button type="button" class="pill glass" data-dkact="duplicate">Dupliquer</button><button type="button" class="pill glass dk-del" data-dkact="delete">Supprimer</button>` : ''}
        </span>
      </div>
      <div class="tabs dk-tabs" role="tablist">${tabs.map(([k, l, cls]) => `<button role="tab" data-dkpanel="${k}" aria-selected="${sel(k)}" class="${cls}">${l}</button>`).join('')}</div>
      ${build ? `<div class="dk-editor${mine ? '' : ' ro'}" data-panel="${V.panel}">
          ${mine ? `<section class="dk-pool" id="dkPool">${poolHtml()}</section>` : ''}
          <aside class="glass dk-recap" id="dkSide">${compositionHtml()}</aside>
        </div>` : `<section id="dkSide">${sideHtml()}</section>`}
      ${mine ? `<label class="field dk-notes">Notes<textarea id="dkNotes" rows="3" maxlength="2000" placeholder="Plan de jeu, choix de cartes…">${esc(d.notes || '')}</textarea></label>` : (d.notes ? `<section class="glass col-panel dk-notes"><h2>Notes</h2><p class="dk-notes-ro">${esc(d.notes)}</p></section>` : '')}`;
  }
  function sideHtml() {
    return V.panel === 'analyse' ? analyseHtml() : V.panel === 'legalite' ? legaliteHtml() : compositionHtml();
  }
  function refreshEditor(what = 'all') {
    if (!V.deck || $('#page-decks').hidden) return;
    if (what === 'all') { const y = window.scrollY; $('#dkBody').innerHTML = editorHtml(); window.scrollTo(0, y); return; }
    const side = $('#dkSide'); if (side) { const st = side.scrollTop; side.innerHTML = sideHtml(); side.scrollTop = st; }
    if (what === 'both') { const pool = $('#dkPool'); if (pool) pool.innerHTML = poolHtml(); }
    const lg = legality(V.deck), s = $('#dkStatus');
    if (s) { s.className = 'dk-badge ' + lg.status; s.textContent = STATUS[lg.status]; }
    const n = document.querySelector('[data-dkpanel="deck"] .n'); if (n) n.textContent = lg.nMain;
  }
  // ---------- Modifications et enregistrement ----------
  function addCard(id) {
    const d = V.deck, c = card(id); if (!c || ro()) return;
    const L = card(d.legend_id);
    let zone;
    if (V.pool.target === 'reserve') {
      if (!c.card_types.some(t => MAIN_TYPES.includes(t))) { window.RIFT.toast('La réserve ne prend que des unités, sorts et équipements.'); return; }
      zone = 'reserve';
    } else if (is(c, 'legend')) {
      d.legend_id = c.id; V.pool.type = ''; V.pool.shown = 60;
      window.RIFT.toast(`Légende : ${fullName(c)}`); changed(true); return;
    } else if (is(c, 'battlefield')) zone = 'champs_de_bataille';
    else if (is(c, 'rune')) zone = 'runes';
    else if (is(c, 'unit') && c.super_types.includes('champion') && L && tagsOf(c).includes(legendTag(L)) && !sumZone(d, 'champion')) zone = 'champion';
    else if (c.card_types.some(t => MAIN_TYPES.includes(t))) zone = 'principal';
    else { window.RIFT.toast('Type de carte inconnu : ajout impossible.'); return; }
    const k = zone + '|' + c.id;
    d.cards.set(k, Math.min(99, (d.cards.get(k) || 0) + 1));
    const lg = legality(d);
    window.RIFT.toast(`Ajoutée : ${fullName(c)} → ${ZNOM[zone]}${zone === 'principal' || zone === 'champion' ? ` (${lg.nMain} / 40)` : zone === 'runes' ? ` (${lg.nRunes} / 12)` : zone === 'champs_de_bataille' ? ` (${lg.nBf} / 3)` : ''}`);
    changed(false);
  }
  function step(key, delta) {
    const d = V.deck, n = (d.cards.get(key) || 0) + delta;
    if (n <= 0) d.cards.delete(key); else d.cards.set(key, Math.min(key.startsWith('champion|') ? 1 : 99, n));
    changed(false);
  }
  // Retrait depuis la liste des cartes : réserve si l'ajout vise la réserve, sinon principal, champion, champs, runes
  function removeCard(id) {
    const d = V.deck;
    if (d.legend_id === id) { d.legend_id = null; V.pool.type = 'legend'; changed(true); return; }
    const order = V.pool.target === 'reserve' ? ['reserve', 'principal', 'champion', 'champs_de_bataille', 'runes'] : ['principal', 'champion', 'champs_de_bataille', 'runes', 'reserve'];
    const z = order.find(z => d.cards.has(z + '|' + id));
    if (z) step(z + '|' + id, -1);
  }
  function setVersion(key, newId) {
    const d = V.deck, [zone] = key.split('|'), n = d.cards.get(key) || 0, nk = zone + '|' + newId;
    if (!n || nk === key) return;
    d.cards.delete(key); d.cards.set(nk, (d.cards.get(nk) || 0) + n);
    changed(false);
  }
  function changed(full) {
    refreshEditor(full ? 'all' : 'both');
    scheduleSave();
  }
  let saveTimer = null, saving = null;
  function scheduleSave() {
    const s = $('#dkSave'); if (s) s.textContent = 'Modifications…';
    clearTimeout(saveTimer); saveTimer = setTimeout(save, 700);
  }
  async function flush() { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; await save(); } else if (saving) await saving; }
  async function save() {
    saveTimer = null;
    if (saving) { await saving; }
    const d = V.deck; if (!d || ro()) return;
    saving = (async () => {
      const s = () => $('#dkSave');
      if (s()) s().textContent = 'Enregistrement…';
      const snap = d.saved, now = new Date().toISOString();
      const ups = [], dels = [];
      for (const [k, n] of d.cards) if (snap.cards.get(k) !== n) { const [zone, card_id] = k.split('|'); ups.push({ deck_id: d.id, card_id, zone, quantity: n }); }
      for (const k of snap.cards.keys()) if (!d.cards.has(k)) dels.push(k);
      const meta = { name: d.name.trim() || 'Sans nom', format: d.format, legend_id: d.legend_id || null, notes: d.notes || null, updated_at: now };
      try {
        if (dels.length) for (const k of dels) { const [zone, card_id] = k.split('|'); const r = await sb.from('deck_cards').delete().eq('deck_id', d.id).eq('zone', zone).eq('card_id', card_id); if (r.error) throw r.error; }
        if (ups.length) { const r = await sb.from('deck_cards').upsert(ups, { onConflict: 'deck_id,card_id,zone' }); if (r.error) throw r.error; }
        const r = await sb.from('decks').update(meta).eq('id', d.id); if (r.error) throw r.error;
        d.saved = { cards: new Map(d.cards) }; d.updated_at = now;
        const lib = V.decks.find(x => x.id === d.id); if (lib) Object.assign(lib, meta, { cards: new Map(d.cards) });
        if (s() && !saveTimer) s().textContent = 'Enregistré';
      } catch (err) {
        console.error(err);
        if (s()) s().textContent = 'Non enregistré';
        window.RIFT.toast('Deck non enregistré : ' + (err.message || err));
      }
    })();
    try { await saving; } finally { saving = null; }
  }

  // Création, copie, suppression
  async function createDeck(meta, cards) {
    const { data, error } = await sb.from('decks').insert({ name: meta.name.slice(0, 80) || 'Sans nom', format: meta.format, legend_id: meta.legend_id || null, notes: meta.notes || null }).select('id,author_id,name,format,legend_id,notes,created_at,updated_at').single();
    if (error) throw error;
    const rows = [...cards.entries()].map(([k, n]) => { const [zone, card_id] = k.split('|'); return { deck_id: data.id, card_id, zone, quantity: n }; });
    if (rows.length) {
      const r = await sb.from('deck_cards').insert(rows);
      if (r.error) { await sb.from('decks').delete().eq('id', data.id); throw r.error; }
    }
    const d = { ...data, cards: new Map(cards) };
    V.decks.unshift(d);
    return d;
  }
  // Ajout des cartes d'un deck officiel à la collection (demande de Bastien, 2026-12-08) :
  // quantités ajoutées à celles déjà saisies, finition normale, version exacte du deck.
  // Correctif 2026-12-08 : une carte qui n'existe qu'en foil (colonne `finishes`) est ajoutée en foil.
  const finOf = id => { const f = card(id)?.finishes; return !f || !f.length || f.includes('normale') ? 'normale' : f[0]; };
  function showAddCol(d) {
    const n = nCards(d), pa = partnerOf(d);
    dialog(`Ajouter « ${d.name} » à ma collection`, `<p class="count">${n} cartes seront ajoutées à ta collection, en finition normale (en foil pour les cartes qui n'existent qu'en foil), dans la version exacte du deck. Elles s'ajoutent à celles que tu as déjà saisies.</p>
      ${pa ? `<label class="dk-partner"><input type="checkbox" id="dkAddPartner" checked> Ajouter aussi le deck ${esc(pa.official.nom)} du même coffret (${nCards(pa)} cartes)</label>` : ''}
      <p class="col-muted">À faire une fois par ${pa ? 'coffret' : 'deck'} acheté. Pour corriger ensuite une quantité (une carte foil, par exemple), ouvre la carte.${d.unknown.length ? ` ${d.unknown.length} carte(s) introuvable(s) dans la base ne seront pas ajoutées.` : ''}</p>
      <div class="dk-actions"><button type="button" class="primary" data-dkaddcolok="${esc(d.id)}">Ajouter les cartes</button><button type="button" class="pill glass" id="dkDlgCancel">Annuler</button></div>`);
  }
  let adding = false;
  async function addToCollection(d) {
    if (adding) return; adding = true;
    const pa = document.getElementById('dkAddPartner')?.checked ? partnerOf(d) : null, decks = pa ? [d, pa] : [d];
    const b = document.querySelector('[data-dkaddcolok]'); if (b) { b.disabled = true; b.textContent = 'Ajout en cours…'; }
    const me = uid(), add = new Map(), put = (id, n) => add.set(id, (add.get(id) || 0) + n);
    for (const x of decks) { if (x.legend_id) put(x.legend_id, 1); for (const [k, n] of x.cards) put(k.split('|')[1], n); }
    try {
      await C.refreshCollection();          // quantités à jour avant l'ajout
      const now = new Date().toISOString();
      const rows = [...add].map(([card_id, n]) => { const finish = finOf(card_id); return { user_id: me, card_id, finish, quantity: Math.min(999, C.qtyOf(me, card_id, finish) + n), updated_at: now }; });
      const { error } = await sb.from('collection').upsert(rows, { onConflict: 'user_id,card_id,finish' });
      if (error) throw error;
      await C.refreshCollection();
      closeDialog();
      window.RIFT.toast(`${decks.reduce((a, x) => a + nCards(x), 0)} cartes ajoutées à ta collection (${decks.map(x => x.name).join(' + ')}).`);
      window.RIFT.emit('collection');
    } catch (err) {
      console.error(err);
      window.RIFT.toast('Ajout impossible : ' + (err.message || err));
      try { await C.refreshCollection(); window.RIFT.emit('collection'); } catch (e) {}
      if (b) { b.disabled = false; b.textContent = 'Réessayer'; }
    } finally { adding = false; }
  }
  async function copyDeck(src, prefix = 'Copie de ') {
    try {
      const d = await createDeck({ name: prefix + src.name, format: src.format, legend_id: src.legend_id, notes: src.notes }, src.cards);
      window.RIFT.toast(`Deck copié dans tes decks : ${d.name}`);
      V.tab = 'miens'; location.hash = '#/decks?id=' + d.id;
    } catch (err) { window.RIFT.toast('Copie impossible : ' + (err.message || err)); }
  }
  let delArmed = null;
  async function deleteDeck() {
    const d = V.deck, b = document.querySelector('[data-dkact="delete"]');
    if (delArmed !== d.id) { delArmed = d.id; if (b) b.textContent = 'Confirmer la suppression'; setTimeout(() => { if (delArmed === d.id) { delArmed = null; const x = document.querySelector('[data-dkact="delete"]'); if (x) x.textContent = 'Supprimer'; } }, 4000); return; }
    delArmed = null; clearTimeout(saveTimer); saveTimer = null;
    const { error } = await sb.from('decks').delete().eq('id', d.id);
    if (error) { window.RIFT.toast('Suppression impossible : ' + error.message); return; }
    V.decks = V.decks.filter(x => x.id !== d.id); V.deck = null;
    window.RIFT.toast(`Deck supprimé : ${d.name}`);
    location.hash = '#/decks';
  }

  // ---------- Export / import texte ----------
  const SECTION = { legende: 'Légende', champion: 'Champion choisi', principal: 'Deck principal', runes: 'Runes', champs_de_bataille: 'Champs de bataille', reserve: 'Réserve' };
  function exportText(d) {
    const L = card(d.legend_id);
    const line = (n, c, id) => `${n} ${c ? fullName(c) : id} · ${c?.public_code || id}`;
    const out = [`Rift+ — ${d.name}`, `Format : ${FORMATS[d.format] || d.format}`, '', SECTION.legende, L ? line(1, L, L.id) : ''];
    for (const z of ZONES) {
      const list = entries(d, z.id).sort((a, b) => (a.c?.energy ?? 99) - (b.c?.energy ?? 99) || (a.c ? fullName(a.c) : a.id).localeCompare(b.c ? fullName(b.c) : b.id));
      if (!list.length && (z.id === 'reserve' || z.id === 'runes')) continue;
      out.push('', SECTION[z.id], ...list.map(e => line(e.n, e.c, e.id)));
    }
    return out.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n').trim() + '\n';
  }
  const HEADERS = [
    [/^(legende|legend|champion legend)$/, 'legende'], [/^(champion choisi|champion|chosen champion)$/, 'champion'],
    [/^(deck principal|principal|main deck|main|deck|maindeck)$/, 'principal'], [/^(runes?|rune deck)$/, 'runes'],
    [/^(champs? de bataille|battlefields?)$/, 'champs_de_bataille'], [/^(reserve|sideboard|side)$/, 'reserve'],
  ];
  function findCard(name, code) {
    if (code) {
      const k = norm(code).replace(/\s/g, '');
      const c = C.S.cards.find(x => norm(x.public_code || '') === k || x.id === k);
      if (c) return c;
    }
    const k = norm(name).replace(/\s*\([^)]*\)\s*$/, '');
    const pick = list => list.sort((a, b) => (b.variant === 'normale') - (a.variant === 'normale') || (b.origine === 'riot') - (a.origine === 'riot') || C.SORTS.ref(a, b))[0];
    let m = C.S.cards.filter(x => !isToken(x) && nameKey(x) === k);
    if (m.length) return pick(m);
    m = C.S.cards.filter(x => !isToken(x) && norm(shortName(x)) === k);
    if (m.length && new Set(m.map(nameKey)).size === 1) return pick(m);
    return null;
  }
  function parseText(txt) {
    const res = { name: '', format: '', legend: null, cards: new Map(), unknown: [], lines: 0 };
    let section = null; const loose = [];
    for (const raw of String(txt).split(/\r?\n/)) {
      const line = raw.trim(); if (!line) continue;
      let m;
      if ((m = line.match(/^rift\+\s*[—–-]\s*(.+)$/i))) { res.name = m[1].trim(); continue; }
      if ((m = line.match(/^format\s*:\s*(.+)$/i))) { const f = norm(m[1]); res.format = f.startsWith('2v2') ? '2v2' : f.startsWith('multi') || f.startsWith('free') || f.startsWith('ffa') ? 'multijoueur' : 'construit'; continue; }
      const h = norm(line.replace(/[:#*]/g, '').replace(/\(\d+\)\s*$/, '').trim());
      const hit = HEADERS.find(([re]) => re.test(h));
      if (hit) { section = hit[1]; continue; }
      if (/^\/\//.test(line)) continue;
      m = line.match(/^(\d+)\s*[x×]?\s+(.+)$/i);
      const n = m ? +m[1] : 1; let rest = (m ? m[2] : line).trim();
      let code = null, cm;
      if ((cm = rest.match(/^(.*?)\s+[·|]\s+(\S+)$/))) { rest = cm[1]; code = cm[2]; }
      else if ((cm = rest.match(/^(.*?)\s*\(([A-Za-z]{2,4}-[^)]+)\)$/))) { rest = cm[1]; code = cm[2]; }
      res.lines++;
      const c = findCard(rest, code);
      if (!c) { res.unknown.push(line); continue; }
      if (section === 'legende' || (!section && is(c, 'legend'))) { res.legend = c; continue; }
      if (section) { const k = section + '|' + c.id; res.cards.set(k, (res.cards.get(k) || 0) + n); }
      else loose.push({ c, n });
    }
    // Lignes sans section : rangement par type, comme l'ajout automatique
    const tag = legendTag(res.legend);
    for (const { c, n } of loose) {
      let zone = is(c, 'battlefield') ? 'champs_de_bataille' : is(c, 'rune') ? 'runes' : 'principal';
      let left = n;
      if (zone === 'principal' && is(c, 'unit') && c.super_types.includes('champion') && tag && tagsOf(c).includes(tag) && ![...res.cards.keys()].some(k => k.startsWith('champion|'))) {
        res.cards.set('champion|' + c.id, 1); left--;
      }
      if (left > 0) { const k = zone + '|' + c.id; res.cards.set(k, (res.cards.get(k) || 0) + left); }
    }
    return res;
  }

  // ---------- Boîte de dialogue (export, import, liste d'achat) ----------
  function dialog(title, html) {
    $('#dkDlgTitle').textContent = title; $('#dkDlgBody').innerHTML = html;
    $('#dkOverlay').classList.add('show'); $('#dkDialog').classList.add('show'); document.body.classList.add('modal-open');
    setTimeout(() => ($('#dkDialog textarea') || $('#dkDlgClose')).focus(), 50);
  }
  function closeDialog() {
    if (!$('#dkDialog').classList.contains('show')) return;
    $('#dkOverlay').classList.remove('show'); $('#dkDialog').classList.remove('show'); document.body.classList.remove('modal-open');
  }
  function showExport(d) {
    const lg = legality(d);
    dialog(`Exporter « ${d.name} »`, `<p class="count">${STATUS[lg.status]} · format texte lisible, réimportable dans Rift+ (le code entre « · » garde la version exacte).</p>
      <textarea class="dk-text" id="dkExportText" rows="16" readonly>${esc(exportText(d))}</textarea>
      <div class="dk-actions"><button type="button" class="primary" data-dkact="copytext">Copier le texte</button><button type="button" class="pill glass" data-dkact="download" data-name="${esc(d.name)}">Télécharger (.txt)</button></div>`);
  }
  function showImport() {
    dialog('Importer un deck', `<p class="count">Colle une liste : sections Légende, Champion choisi, Deck principal, Runes, Champs de bataille, Réserve (ou en anglais), une ligne « 3 Nom de la carte » par carte. Sans sections, les cartes sont rangées par type.</p>
      <label class="field">Nom du deck<input id="dkImpName" maxlength="80" placeholder="Nom repris de la liste, sinon « Deck importé »"></label>
      <label class="field">Format<select id="dkImpFormat">${Object.entries(FORMATS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <textarea class="dk-text" id="dkImpText" rows="12" placeholder="Légende&#10;1 Loose Cannon&#10;Champion choisi&#10;1 Jinx, Rebel&#10;Deck principal&#10;3 …"></textarea>
      <div id="dkImpReport" class="count" aria-live="polite"></div>
      <div class="dk-actions"><button type="button" class="pill glass" data-dkact="impcheck">Vérifier</button><button type="button" class="primary" data-dkact="impcreate">Créer le deck</button></div>`);
  }
  function importReport() {
    const r = parseText($('#dkImpText').value);
    const n = [...r.cards.values()].reduce((a, x) => a + x, 0) + (r.legend ? 1 : 0);
    $('#dkImpReport').innerHTML = `${n} carte${n > 1 ? 's' : ''} reconnue${n > 1 ? 's' : ''}${r.legend ? ` · Légende : ${esc(fullName(r.legend))}` : ' · aucune Légende'}${r.unknown.length ? `<br><b>${r.unknown.length} ligne(s) non reconnue(s), ignorée(s) :</b> ${r.unknown.map(esc).join(' ; ')}` : ''}`;
    if (r.name && !$('#dkImpName').value) $('#dkImpName').value = r.name;
    if (r.format) $('#dkImpFormat').value = r.format;
    return { r, n };
  }
  async function importCreate() {
    const { r, n } = importReport();
    if (!n) { window.RIFT.toast('Aucune carte reconnue : rien à importer.'); return; }
    try {
      const d = await createDeck({ name: $('#dkImpName').value.trim() || r.name || 'Deck importé', format: $('#dkImpFormat').value, legend_id: r.legend?.id, notes: null }, r.cards);
      closeDialog(); window.RIFT.toast(`Deck importé : ${d.name}${r.unknown.length ? ` (${r.unknown.length} ligne(s) ignorée(s))` : ''}`);
      location.hash = '#/decks?id=' + d.id;
    } catch (err) { window.RIFT.toast('Import impossible : ' + (err.message || err)); }
  }
  function showShopping() {
    const cp = compat(V.deck, uid());
    const txt = [`Liste d'achat — ${V.deck.name}`, ...cp.missing.map(m => `${m.n} ${fullName(m.c)} · ${m.c.public_code || m.c.id}${priceOf(m.c) == null ? '' : ` · ${euro(priceOf(m.c))} l'unité`}`), `Total estimé : ${euro(cp.missCost)}${cp.noPrice ? ` (+ ${cp.noPrice} carte(s) sans prix)` : ''}`].join('\n');
    dialog('Liste d\'achat', `<textarea class="dk-text" id="dkExportText" rows="14" readonly>${esc(txt)}</textarea>
      <div class="dk-actions"><button type="button" class="primary" data-dkact="copytext">Copier le texte</button></div>`);
  }

  // ---------- Rendu ----------
  function render() {
    const id = window.RIFT.params().get('id');
    $('#dkHead').hidden = !!id;
    if (!id) { V.deck = null; $('#dkBody').innerHTML = library(); return; }
    const src = findDeck(id);
    if (!src) { $('#dkBody').innerHTML = '<p class="empty">Deck introuvable : il a peut-être été supprimé. <a href="#/decks">Retour aux decks</a></p>'; return; }
    if (!V.deck || V.deck.id !== id) {
      V.deck = { ...src, cards: new Map(src.cards), saved: { cards: new Map(src.cards) } };
      V.panel = ro() ? 'deck' : (src.legend_id ? 'deck' : 'cartes');
      V.pool.q = ''; V.pool.champ = false; V.pool.type = src.legend_id ? '' : 'legend'; V.pool.shown = 60; V.pool.target = 'auto';
    }
    $('#dkBody').innerHTML = editorHtml();
  }

  // ---------- Événements ----------
  let qTimer;
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'dkSearch') { clearTimeout(qTimer); qTimer = setTimeout(() => { V.q = t.value; const y = window.scrollY; $('#dkBody').innerHTML = library(); const s = $('#dkSearch'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); window.scrollTo(0, y); }, 200); }
    else if (t.id === 'dkPoolQ') { clearTimeout(qTimer); qTimer = setTimeout(() => { V.pool.q = t.value; V.pool.shown = 60; const pool = $('#dkPool'); pool.innerHTML = poolHtml(); const s = $('#dkPoolQ'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }, 180); }
    else if (t.id === 'dkName') { V.deck.name = t.value; scheduleSave(); }
    else if (t.id === 'dkNotes') { V.deck.notes = t.value; scheduleSave(); }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'dkWho') { V.who = t.value; $('#dkBody').innerHTML = library(); }
    else if (t.id === 'dkFormat') { V.deck.format = t.value; changed(false); }
    else if (t.id === 'dkPoolType') { V.pool.type = t.value; V.pool.shown = 60; $('#dkPool').innerHTML = poolHtml(); }
    else if (t.id === 'dkTarget') { V.pool.target = t.value; }
    else if (t.id === 'dkCompat' || t.id === 'dkOwned' || t.id === 'dkAll' || t.id === 'dkChamp') { V.pool[{ dkCompat: 'compat', dkOwned: 'owned', dkAll: 'all', dkChamp: 'champ' }[t.id]] = t.checked; V.pool.shown = 60; $('#dkPool').innerHTML = poolHtml(); }
    else if (t.dataset.dkver) setVersion(t.dataset.dkver, t.value);
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('button, .overlay'); if (!b || $('#page-decks').hidden) return;
    const a = b.dataset;
    if (b.id === 'dkOverlay' || b.id === 'dkDlgClose' || b.id === 'dkDlgCancel') { if (!adding) closeDialog(); return; }
    if (a.dktab) { V.tab = a.dktab; $('#dkBody').innerHTML = library(); }
    else if (a.dkfmt) { V.fmt = a.dkfmt; $('#dkBody').innerHTML = library(); }
    else if (a.dkopen) { location.hash = '#/decks?id=' + a.dkopen; }
    else if (a.dkcopy) { const d = findDeck(a.dkcopy); if (d) copyDeck(d, d.official ? '' : undefined); }
    else if (a.dkexport) { const d = findDeck(a.dkexport); if (d) showExport(d); }
    else if (a.dkaddcol) { const d = findDeck(a.dkaddcol); if (d) showAddCol(d); }
    else if (a.dkaddcolok) { const d = findDeck(a.dkaddcolok); if (d) addToCollection(d); }
    else if (a.dkadd) addCard(a.dkadd);
    else if (a.dkstep) step(a.key, +a.dkstep);
    else if (a.dkpanel) { V.panel = a.dkpanel === 'construction' ? 'cartes' : a.dkpanel; refreshEditor('all'); }
    else if (a.dkrem) removeCard(a.dkrem);
    else if (a.dkact) {
      const act = a.dkact;
      if (act === 'new') {
        try { const d = await createDeck({ name: 'Nouveau deck', format: V.fmt === 'tous' ? 'construit' : V.fmt }, new Map()); location.hash = '#/decks?id=' + d.id; }
        catch (err) { window.RIFT.toast('Création impossible : ' + (err.message || err)); }
      }
      else if (act === 'import') showImport();
      else if (act === 'impcheck') importReport();
      else if (act === 'impcreate') importCreate();
      else if (act === 'back') { location.hash = '#/decks'; }
      else if (act === 'unlegend') { V.deck.legend_id = null; V.pool.type = 'legend'; changed(true); }
      else if (act === 'poolmore') { V.pool.shown += 60; $('#dkPool').innerHTML = poolHtml(); }
      else if (act === 'copy') { await flush(); copyDeck(V.deck, V.deck.official ? '' : undefined); }
      else if (act === 'duplicate') { await flush(); copyDeck(V.deck); }
      else if (act === 'export') showExport(V.deck);
      else if (act === 'delete') deleteDeck();
      else if (act === 'shopping') showShopping();
      else if (act === 'copytext') {
        const t = $('#dkExportText');
        try { await navigator.clipboard.writeText(t.value); window.RIFT.toast('Texte copié.'); }
        catch (err) { t.select(); window.RIFT.toast('Copie automatique refusée : texte sélectionné, utilise Ctrl+C.'); }
      }
      else if (act === 'download') {
        const blob = new Blob([$('#dkExportText').value], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob), link = document.createElement('a');
        link.href = url; link.download = (a.name || 'deck').replace(/[^\p{L}\p{N} _.-]/gu, '').trim() + '.txt';
        document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDialog(); });
  window.addEventListener('hashchange', () => { closeDialog(); flush(); });
  window.addEventListener('beforeunload', e => { if (saveTimer) { save(); e.preventDefault(); } });
  // Saisie de collection depuis une fiche ouverte sur cette page
  window.RIFT.on('collection', () => { if (!$('#page-decks').hidden) { if (V.deck) refreshEditor('both'); else $('#dkBody').innerHTML = library(); } });

  window.RIFT.pages.decks = {
    async show() {
      await C.ensure();
      if (!C.S.loaded) { $('#dkBody').innerHTML = '<p class="count">Données indisponibles : lecture de la base impossible.</p>'; return; }
      const id = window.RIFT.params().get('id');
      const keep = V.deck && V.deck.id === id && V.loaded;
      if (!keep) {
        if (!V.loaded) $('#dkBody').innerHTML = '<p class="count">Chargement des decks…</p>';
        try {
          await flush();
          await Promise.all([loadDecks(), C.refreshCollection()]);
        } catch (err) { console.error(err); window.RIFT.toast('Decks illisibles : ' + (err.message || err)); if (!V.loaded) { $('#dkBody').innerHTML = '<p class="count">Données indisponibles : lecture des decks impossible.</p>'; return; } }
      }
      render();
    },
    reset() { V.loaded = false; V.decks = []; V.deck = null; CHAMP_TAGS = null; PRECONS = null; $('#dkBody').innerHTML = ''; },
  };
  // Outils exposés pour les contrôles (console)
  // Formats où une carte est interdite (export de collection pour Claude)
  function bannedIn(c) {
    if (BAN.has(banKey(fullName(c)))) return ['construit', '2v2', 'multijoueur'];
    if (is(c, 'legend') && (BAN2V2.has(banKey(fullName(c))) || BAN2V2.has(banKey(shortName(c))))) return ['2v2'];
    return [];
  }
  window.RIFT.decks = { V, load: loadDecks, legality, precons, findDeck, parseText, exportText, fullName, nameKey, isToken, bannedIn, legendTag, compat, value, entries, createDeck, STATUS, FORMATS, ZNOM, BANS_DATE };
})();
