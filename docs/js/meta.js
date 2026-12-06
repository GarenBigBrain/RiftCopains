// Rift+ — page Meta (phase 8) : tendances, decks compétitifs, tournois.
// Données : TopDeck.gg (crédit visible obligatoire), copiées chaque nuit dans Supabase par
// scripts/import_meta.py. Choix de Bastien (2026-12-06) : 90 jours glissants, tournois de
// 8 joueurs et plus, filtre Région quand TopDeck.gg donne le pays.
// Hors V1 (décision du 2026-12-03) : matchups et taux de victoire par archétype.
(() => {
  const { sb, $ } = window.RIFT;
  const C = window.RIFT.cartes;
  const esc = C.esc, euro = C.euro;
  const D = () => window.RIFT.decks;
  const nb = n => n.toLocaleString('fr-FR');
  const pctTxt = v => v.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %';
  const PAGE = 24;

  const FORMATS = { Constructed: 'Construit', '2v2': '2v2', 'Free-for-All': 'Multijoueur' };
  const VERS_DECK = { Constructed: 'construit', '2v2': '2v2', 'Free-for-All': 'multijoueur' };
  const REGIONS = { toutes: 'Toutes', europe: 'Europe', amerique: 'Amérique', asie_oceanie: 'Asie-Océanie', afrique: 'Afrique', inconnue: 'Non précisée' };
  const PERIODES = { 7: '7 jours', 30: '30 jours', 90: '90 jours' };

  const M = { loaded: false, loading: null, tournois: [], tById: {}, decks: [], tab: 'meta', periode: '30', format: 'Constructed', region: 'toutes', legende: '', shown: PAGE };

  async function all(query) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await query().range(from, from + 999);
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) return out;
    }
  }
  async function load() {
    const [t, d] = await Promise.all([
      all(() => sb.from('meta_tournaments').select('id,name,format,start_date,players,url,swiss_rounds,top_cut,city,country,region,decklists').order('start_date', { ascending: false }).order('id')),
      all(() => sb.from('meta_decks').select('tournament_id,standing,player,wins,draws,losses,legend_id,legend_name,cards,unmatched').order('tournament_id').order('standing')),
    ]);
    M.tournois = t; M.tById = Object.fromEntries(t.map(x => [x.id, x]));
    M.decks = d.filter(x => M.tById[x.tournament_id]).map(x => ({ ...x, key: x.tournament_id + '~' + x.standing }));
    M.loaded = true;
  }
  const ensure = () => M.loading ||= load().catch(err => { M.loading = null; throw err; });

  // ---------- Filtres ----------
  const since = () => { const d = new Date(); d.setDate(d.getDate() - +M.periode); return d.toISOString().slice(0, 10); };
  const keepT = t => t.format === M.format && (t.start_date || '') >= since() && (M.region === 'toutes' || t.region === M.region);
  const tournois = () => M.tournois.filter(keepT);
  const listes = () => M.decks.filter(d => d.cards && keepT(M.tById[d.tournament_id]));
  const card = id => C.S.byId[id];
  const dateFr = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  const lieu = t => [t.city, t.country].filter(Boolean).join(', ') || 'Lieu non précisé';
  const bilan = d => `${d.wins ?? 0}-${d.draws ?? 0}-${d.losses ?? 0}`;
  const art = c => `<span class="art${c?.image_url ? '' : ' noimg'}">${c?.image_url ? `<img src="${esc(C.thumb(c.image_url))}" data-full="${esc(c.image_url)}" alt="" loading="lazy" onerror="riftImgFallback(this)" onload="riftImgLoaded(this)">` : ''}</span>`;
  // Légende affichée « Champion, Titre » (ex. « Rengar, Pridestalker ») : la carte Riot porte le titre seul et le champion en étiquette
  const legendeNom = d => { const L = card(d.legend_id), t = L && D().legendTag(L);
    return L ? (t && !D().fullName(L).startsWith(t) ? `${t}, ${D().fullName(L)}` : D().fullName(L)) : (d.legend_name || 'Légende inconnue'); };
  const panel = (title, body) => `<section class="glass col-panel"><h2>${title}</h2>${body}</section>`;
  const place = n => n === 1 ? '1er' : n + 'e';

  // Deck Rift+ (structure de la page Decks) à partir d'une liste de tournoi
  const asDeck = d => ({ legend_id: d.legend_id, format: VERS_DECK[M.tById[d.tournament_id]?.format] || 'construit', cards: new Map((d.cards || []).map(e => [e.zone + '|' + e.id, e.n])) });

  function controls() {
    const sel = (id, label, opts, v) => `<label class="meta-sel">${label}<select id="${id}">${Object.entries(opts).map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
    return `<div class="meta-controls">${sel('metaPeriode', 'Période', PERIODES, M.periode)}${sel('metaFormat', 'Format', FORMATS, M.format)}${sel('metaRegion', 'Région', REGIONS, M.region)}</div>`;
  }
  const tabs = () => `<div class="col-tabs" role="tablist">${[['meta', 'Meta'], ['decks', 'Decks compétitifs'], ['tournois', 'Tournois']].map(([k, l]) => `<button role="tab" data-mtab="${k}" aria-selected="${M.tab === k}">${l}</button>`).join('')}</div>`;

  // ---------- Onglet Meta ----------
  function meta() {
    const ts = tournois(), ls = listes();
    const joueurs = ts.reduce((a, t) => a + (t.players || 0), 0);
    const leg = new Map();
    for (const d of ls) {
      const k = d.legend_id || d.legend_name || '?';
      const x = leg.get(k) || { d, n: 0, top8: 0, win: 0 }; x.n++; if (d.standing <= 8) x.top8++; if (d.standing === 1) x.win++; leg.set(k, x);
    }
    const legs = [...leg.values()].sort((a, b) => b.n - a.n || b.top8 - a.top8);
    const kp = [['Tournois', nb(ts.length), `${nb(ts.filter(t => t.decklists).length)} avec decklists publiées`], ['Joueurs', nb(joueurs), 'Participations cumulées'],
      ['Decklists', nb(ls.length), 'Publiées par les organisateurs'], ['Légendes jouées', nb(legs.length), 'Parmi les decklists']];
    const kpis = `<div class="col-kpis">${kp.map(([l, v, s]) => `<div class="glass col-panel"><small>${l}</small><strong>${v}</strong><small>${s}</small></div>`).join('')}</div>`;
    if (!ls.length) return kpis + panel('Aucune decklist', '<p class="col-muted">Aucune decklist publiée pour cette sélection. Élargis la période ou la région.</p>');
    const legRows = legs.slice(0, 15).map(x => {
      const p = x.n / ls.length * 100, c = card(x.d.legend_id);
      return `<div class="col-entry"><button type="button" class="col-smallart" ${c ? `data-card="${esc(c.id)}"` : 'disabled'} aria-label="Fiche de ${esc(legendeNom(x.d))}">${art(c)}</button>
        <span class="col-entry-name"><b>${esc(legendeNom(x.d))}</b><small>${nb(x.n)} decklist${x.n > 1 ? 's' : ''} · ${nb(x.top8)} top 8 · ${nb(x.win)} victoire${x.win > 1 ? 's' : ''}</small>
        <span class="col-track"><i style="width:${Math.min(100, p)}%"></i></span></span><span class="num">${pctTxt(p)}</span>
        <button type="button" class="deck-mini pill glass" data-mlegende="${esc(x.d.legend_id || '')}" ${x.d.legend_id ? '' : 'disabled'}>Decks</button></div>`;
    }).join('');
    // Cartes les plus jouées : part des decklists qui contiennent la carte, et nombre moyen d'exemplaires parmi elles
    const zonesDe = { principal: 'Deck principal (champion choisi compris)', champs_de_bataille: 'Champs de bataille' };
    const top = zone => {
      const m = new Map();
      for (const d of ls) {
        const seen = new Map();
        for (const e of d.cards) if (e.zone === zone || (zone === 'principal' && e.zone === 'champion')) seen.set(e.id, (seen.get(e.id) || 0) + e.n);
        for (const [id, n] of seen) { const x = m.get(id) || { id, decks: 0, copies: 0 }; x.decks++; x.copies += n; m.set(id, x); }
      }
      return [...m.values()].sort((a, b) => b.decks - a.decks || b.copies - a.copies).slice(0, zone === 'principal' ? 15 : 8).map(x => {
        const c = card(x.id), p = x.decks / ls.length * 100;
        return `<div class="col-entry"><button type="button" class="col-smallart" data-card="${esc(x.id)}" aria-label="Fiche de ${esc(c ? D().fullName(c) : x.id)}">${art(c)}</button>
          <span class="col-entry-name"><b>${esc(c ? D().fullName(c) : x.id)}</b><small>${zone === 'principal' ? `${(x.copies / x.decks).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ex. en moyenne · ` : ''}${euro(c?.price)}</small>
          <span class="col-track"><i style="width:${Math.min(100, p)}%"></i></span></span><span class="num">${pctTxt(p)}</span></div>`;
      }).join('');
    };
    return kpis
      + `<div class="col-pair">${panel('Légendes les plus jouées', legRows + '<p class="col-muted">Part des decklists publiées. Top 8 = classement final 8e ou mieux.</p>')}${panel('Cartes les plus jouées', `<h3 class="section-title">${zonesDe.principal}</h3>${top('principal')}<h3 class="section-title">${zonesDe.champs_de_bataille}</h3>${top('champs_de_bataille')}<p class="col-muted">Part des decklists contenant la carte ; moyenne calculée parmi ces decklists.</p>`)}</div>`;
  }

  // ---------- Onglet Decks compétitifs ----------
  function decksList() {
    const ls = listes().filter(d => d.standing <= 8 && (!M.legende || d.legend_id === M.legende))
      .sort((a, b) => (M.tById[b.tournament_id].start_date || '').localeCompare(M.tById[a.tournament_id].start_date || '') || a.standing - b.standing);
    const legs = [...new Map(listes().filter(d => d.standing <= 8 && d.legend_id).map(d => [d.legend_id, d])).values()].sort((a, b) => legendeNom(a).localeCompare(legendeNom(b)));
    const filtre = `<div class="meta-controls"><label class="meta-sel">Légende<select id="metaLegende"><option value="">Toutes</option>${legs.map(d => `<option value="${esc(d.legend_id)}"${d.legend_id === M.legende ? ' selected' : ''}>${esc(legendeNom(d))}</option>`).join('')}</select></label><p class="col-muted">${nb(ls.length)} decklists classées dans le top 8.</p></div>`;
    const me = C.uid();
    const tile = d => {
      const t = M.tById[d.tournament_id], L = card(d.legend_id), dk = asDeck(d), v = D().value(dk), cp = D().compat(dk, me);
      return `<article class="glass dk-tile"><button type="button" class="dk-tile-art" data-mdeck="${esc(d.key)}" aria-label="Voir le deck">${art(L)}</button>
        <div class="dk-tile-body"><div class="dk-tile-head"><span class="dk-badge legal">${place(d.standing)} / ${nb(t.players)}</span><span class="num">${dateFr(t.start_date)}</span></div>
        <h2><button type="button" class="dk-name" data-mdeck="${esc(d.key)}">${esc(legendeNom(d))}</button></h2>
        <p class="col-muted">${esc(d.player || '?')} · ${bilan(d)} · ${esc(t.name)}</p>
        <div class="detail-row"><span>Valeur</span><b>${euro(v.v)}${v.noPrice ? ` <small class="num">(${v.noPrice} sans prix)</small>` : ''}</b></div>
        <div class="col-bar"><div class="col-line"><span>Ma collection</span><span class="num">${cp.have} / ${cp.total} · ${pctTxt(cp.pct)}</span></div><div class="col-track"><i style="width:${cp.pct}%"></i></div></div>
        <div class="dk-actions"><button type="button" class="pill glass" data-mdeck="${esc(d.key)}">Voir le deck</button><button type="button" class="pill glass" data-mimport="${esc(d.key)}">Copier dans mes decks</button></div></div></article>`;
    };
    const shown = ls.slice(0, M.shown);
    return filtre + `<div class="dk-list">${shown.map(tile).join('') || '<p class="empty">Aucune decklist classée dans le top 8 pour cette sélection.</p>'}</div>`
      + (ls.length > M.shown ? `<button type="button" class="pill glass more" data-mmore="1">Afficher plus (${nb(ls.length - M.shown)} restantes)</button>` : '');
  }

  function deckDetail(key) {
    const d = M.decks.find(x => x.key === key);
    if (!d) return '<p class="empty">Decklist introuvable (sortie de la fenêtre de 90 jours ?). <a href="#/meta">Retour à la meta</a></p>';
    const t = M.tById[d.tournament_id], dk = asDeck(d), v = D().value(dk), cp = D().compat(dk, C.uid()), lg = D().legality(dk);
    const L = card(d.legend_id);
    const zones = ['champion', 'principal', 'runes', 'champs_de_bataille', 'reserve'].map(z => {
      const es = (d.cards || []).filter(e => e.zone === z); if (!es.length) return '';
      return `<h3 class="section-title">${D().ZNOM[z]} · ${es.reduce((a, e) => a + e.n, 0)}</h3>` + es.map(e => { const c = card(e.id);
        return `<div class="col-entry"><button type="button" class="col-smallart" data-card="${esc(e.id)}" aria-label="Fiche">${art(c)}</button><span class="col-entry-name"><b>${esc(c ? D().fullName(c) : e.id)}</b><small>${esc(c?.public_code || e.id)} · ${euro(c?.price)}</small></span><span class="num">×${e.n}</span></div>`; }).join('');
    }).join('');
    const miss = cp.missing.map(m => `<div class="col-entry"><span class="col-entry-name"><b>${esc(D().fullName(m.c))}</b><small>×${m.n} · ${euro(m.c.price)} l'unité</small></span></div>`).join('');
    return `<button type="button" class="link-btn" data-mback="1">← Retour</button>
      <div class="page-head"><div><div class="eyebrow">${esc(t.name)} · ${dateFr(t.start_date)}</div><h1>${esc(legendeNom(d))}</h1>
        <p class="sub">${esc(d.player || '?')} · ${place(d.standing)} sur ${nb(t.players)} · ${bilan(d)} (victoires-nuls-défaites) · ${esc(FORMATS[t.format] || t.format)}</p></div>
        <div class="dk-actions"><button type="button" class="pill glass" data-mimport="${esc(d.key)}">Copier dans mes decks</button><a class="pill glass" href="${esc(t.url)}" target="_blank" rel="noopener">Voir sur TopDeck.gg</a></div></div>
      <div class="col-kpis"><div class="glass col-panel"><small>Valeur</small><strong>${euro(v.v)}</strong><small>${v.noPrice ? `${v.noPrice} carte(s) sans prix` : 'Prix tendance du jour, version normale'}</small></div>
        <div class="glass col-panel"><small>Ma collection</small><strong>${pctTxt(cp.pct)}</strong><small>${cp.have} / ${cp.total} cartes</small></div>
        <div class="glass col-panel"><small>Coût manquant</small><strong>${euro(cp.missCost)}</strong><small>${cp.noPrice ? `${cp.noPrice} carte(s) sans prix` : 'Pour compléter avec ta collection'}</small></div>
        <div class="glass col-panel"><small>Légalité dans Rift+</small><strong><span class="dk-badge ${lg.status}">${D().STATUS[lg.status]}</span></strong><small>Règles et interdictions actuelles</small></div></div>
      <div class="col-pair">${panel('Composition', (L ? `<h3 class="section-title">Légende</h3><div class="col-entry"><button type="button" class="col-smallart" data-card="${esc(L.id)}" aria-label="Fiche">${art(L)}</button><span class="col-entry-name"><b>${esc(legendeNom(d))}</b><small>${esc(L.public_code || L.id)}</small></span></div>` : '') + zones
        + (d.unmatched ? `<p class="col-muted">${d.unmatched} carte(s) de la liste non reconnue(s) dans la base Rift+.</p>` : ''))}
        ${panel('Cartes qui me manquent', miss || '<p class="col-muted">Aucune : tu as toutes les cartes de ce deck.</p>')}</div>`;
  }

  // ---------- Onglet Tournois ----------
  function tournoisList() {
    const ts = tournois();
    return panel(`Tournois terminés · ${nb(ts.length)}`, ts.map(t => `<div class="meta-event"><div class="meta-date">${dateFr(t.start_date)}</div>
      <div class="col-entry-name"><b>${esc(t.name)}</b><small>${esc(lieu(t))} · ${nb(t.players)} joueurs · ${t.swiss_rounds ?? '?'} rondes${t.top_cut ? ` + top ${t.top_cut}` : ''} · ${t.decklists ? `${nb(t.decklists)} decklists` : 'decklists non publiées'}</small></div>
      <button type="button" class="pill glass deck-mini" data-mtournoi="${esc(t.id)}">Classement</button></div>`).join('') || '<p class="col-muted">Aucun tournoi pour cette sélection.</p>');
  }
  function tournoiDetail(id) {
    const t = M.tById[id];
    if (!t) return '<p class="empty">Tournoi introuvable (sorti de la fenêtre de 90 jours ?). <a href="#/meta">Retour à la meta</a></p>';
    const rows = M.decks.filter(d => d.tournament_id === id).sort((a, b) => a.standing - b.standing);
    return `<button type="button" class="link-btn" data-mback="1">← Retour</button>
      <div class="page-head"><div><div class="eyebrow">${dateFr(t.start_date)} · ${esc(FORMATS[t.format] || t.format)}</div><h1>${esc(t.name)}</h1><p class="sub">${esc(lieu(t))} · ${nb(t.players)} joueurs · ${t.swiss_rounds ?? '?'} rondes suisses${t.top_cut ? ` + top ${t.top_cut}` : ''}</p></div>
      <a class="pill glass" href="${esc(t.url)}" target="_blank" rel="noopener">Voir sur TopDeck.gg</a></div>
      <section class="glass col-panel"><div class="meta-scroll"><table class="price-table"><thead><tr><th scope="col">Place</th><th scope="col">Joueur</th><th scope="col">Légende</th><th scope="col">V-N-D</th><th scope="col">Deck</th></tr></thead>
      <tbody>${rows.map(d => `<tr><td>${d.standing}</td><td>${esc(d.player || '?')}</td><td>${d.cards || d.legend_name ? esc(legendeNom(d)) : '—'}</td><td>${bilan(d)}</td><td>${d.cards ? `<button type="button" class="link-btn" data-mdeck="${esc(d.key)}">Voir</button>` : '—'}</td></tr>`).join('')}</tbody></table></div>
      ${t.decklists ? '' : '<p class="col-muted">L\'organisateur n\'a pas publié les decklists de ce tournoi.</p>'}</section>`;
  }

  // ---------- Rendu ----------
  function render() {
    const p = window.RIFT.params(), dk = p.get('deck'), tr = p.get('tournoi');
    $('#metaHead').hidden = !!(dk || tr);
    const info = M.tournois.length ? `Tournois du ${dateFr(M.tournois[M.tournois.length - 1].start_date)} au ${dateFr(M.tournois[0].start_date)} · mise à jour chaque nuit` : '';
    $('#metaInfo').textContent = info;
    if (dk) { $('#metaBody').innerHTML = deckDetail(dk); return; }
    if (tr) { $('#metaBody').innerHTML = tournoiDetail(tr); return; }
    $('#metaBody').innerHTML = tabs() + controls() + (M.tab === 'meta' ? meta() : M.tab === 'decks' ? decksList() : tournoisList());
  }
  const rerender = () => { const y = window.scrollY; render(); window.scrollTo(0, y); };

  async function importDeck(key) {
    const d = M.decks.find(x => x.key === key); if (!d) return;
    const t = M.tById[d.tournament_id], dk = asDeck(d);
    try {
      const nd = await D().createDeck({ name: `${legendeNom(d).split(',')[0]} · ${place(d.standing)} ${t.name}`.slice(0, 80), format: dk.format, legend_id: d.legend_id,
        notes: `Copié depuis TopDeck.gg : ${t.name} (${dateFr(t.start_date)}), ${d.player || '?'}, ${place(d.standing)} sur ${t.players}. ${t.url}` }, dk.cards);
      window.RIFT.toast(`Deck copié dans tes decks : ${nd.name}`);
      location.hash = '#/decks?id=' + nd.id;
    } catch (err) { window.RIFT.toast('Copie impossible : ' + (err.message || err)); }
  }

  document.addEventListener('change', e => {
    const t = e.target, k = { metaPeriode: 'periode', metaFormat: 'format', metaRegion: 'region', metaLegende: 'legende' }[t.id];
    if (!k) return;
    M[k] = t.value; M.shown = PAGE; if (k !== 'legende' && M.legende && !listes().some(d => d.legend_id === M.legende)) M.legende = '';
    rerender();
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || $('#page-meta').hidden) return;
    const a = b.dataset;
    if (a.mtab) { M.tab = a.mtab; M.shown = PAGE; rerender(); }
    else if (a.mdeck) location.hash = '#/meta?deck=' + encodeURIComponent(a.mdeck);
    else if (a.mtournoi) location.hash = '#/meta?tournoi=' + encodeURIComponent(a.mtournoi);
    else if (a.mback) history.length > 1 ? history.back() : (location.hash = '#/meta');
    else if (a.mimport) importDeck(a.mimport);
    else if (a.mmore) { M.shown += PAGE; rerender(); }
    else if ('mlegende' in a && a.mlegende) { M.legende = a.mlegende; M.tab = 'decks'; M.shown = PAGE; render(); window.scrollTo({ top: 0 }); }
  });

  window.RIFT.pages.meta = {
    async show() {
      if (!M.loaded) $('#metaBody').innerHTML = '<p class="count">Chargement des tournois…</p>';
      try { await Promise.all([C.ensure(), ensure()]); await C.refreshCollection(); }
      catch (err) { console.error(err); $('#metaBody').innerHTML = '<p class="count">Données indisponibles : lecture de la base impossible.</p>'; return; }
      if (!M.tournois.length) { $('#metaBody').innerHTML = '<p class="count">Données indisponibles : aucun tournoi importé pour l\'instant (import chaque nuit).</p>'; return; }
      render();
    },
    reset() { M.loaded = false; M.loading = null; M.tournois = []; M.decks = []; $('#metaBody').innerHTML = ''; },
  };
  window.RIFT.meta = { M, listes, tournois };
})();
