// Rift+ — plateau de jeu en ligne : salon (étape 1, 2026-12-12) et page d'une partie.
// Création d'une partie 1v1, invitation d'un des 3 autres joueurs, choix d'un deck complet et légal,
// choix secret du champ de bataille (révélé au lancement, demande de Bastien du 2026-12-12, 17 h 56) et tirage du premier joueur
// (fait par la base, supabase/migration_plateau.sql puis migration_plateau_choix.sql).
// Choix de Bastien : PC seulement, icône « Jouer » dans la barre du haut, decks du joueur seulement,
// spectateurs autorisés (zones visibles seulement), pastille sur l'icône pour une invitation reçue.
// Partie lancée : plateau de l'étape 2 (plateau.js, migration_plateau_jeu.sql).
(() => {
  const { sb, $ } = window.RIFT;
  const C = window.RIFT.cartes;
  const D = () => window.RIFT.decks;
  const esc = C.esc;
  const uid = () => C.uid();
  const MOBILE = window.matchMedia('(max-width:760px)');

  const J = { games: [], players: [], choices: {}, pick: null, loaded: false, loading: null, confirm: null, busy: false, channel: null };
  const STATUT = { invitation: 'Invitation', preparation: 'Choix des decks', en_cours: 'En cours', terminee: 'Terminée', annulee: 'Annulée' };
  const FIN = { refus: 'invitation refusée', annulation: 'partie annulée', abandon: 'abandon', victoire: 'victoire' };

  const profile = id => C.S.profiles.find(p => p.id === id);
  const card = id => C.S.byId[id];
  const who = id => { const p = profile(id); return `<span class="who"><i class="dot" style="--d:${esc(p?.couleur || 'var(--line)')}"></i>${esc(p?.pseudo || '?')}</span>`; };
  const pseudo = id => esc(profile(id)?.pseudo || '?');
  const art = (c, cls = '') => `<span class="art ${cls}${c?.image_url ? '' : ' noimg'}">${c?.image_url ? `<img src="${esc(C.thumb(c.image_url))}" data-full="${esc(c.image_url)}" alt="" loading="lazy" onerror="riftImgFallback(this)" onload="riftImgLoaded(this)">` : ''}</span>`;
  const seats = g => J.players.filter(p => p.game_id === g.id).sort((a, b) => a.seat - b.seat);
  const mySeat = g => seats(g).find(p => p.user_id === uid());
  const other = g => seats(g).find(p => p.user_id !== uid());
  const isOpen = g => ['invitation', 'preparation', 'en_cours'].includes(g.status);
  const quand = s => new Date(s).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  // ---------- Données ----------
  async function load() {
    const [g, p, ch] = await Promise.all([
      sb.from('games').select('*').order('updated_at', { ascending: false }).limit(200),
      sb.from('game_players').select('game_id,user_id,seat,accepted,deck_id,deck_name,legend_id,battlefield_id,points,deck_count,rune_deck_count,hand_count'),
      sb.from('game_choices').select('game_id,battlefield_id'),   // ses propres choix seulement (RLS)
    ]);
    if (ch.error) throw ch.error;
    J.choices = Object.fromEntries(ch.data.map(x => [x.game_id, x.battlefield_id]));
    if (g.error) throw g.error;
    if (p.error) throw p.error;
    J.games = g.data; J.players = p.data; J.loaded = true;
    badge();
  }
  function refresh() {
    if (J.loading) return J.loading;
    J.loading = load().then(() => {
      if ($('#page-jouer').hidden) return;
      // Plateau affiché et statut inchangé : pas de nouveau rendu (il se met à jour seul).
      const g = J.games.find(x => x.id === window.RIFT.params().get('partie'));
      if (g && window.RIFT.plateau.owns(g.id, g.status)) { window.RIFT.plateau.P.g = g; return; }
      render();
    })
      .catch(err => { console.error(err); }).finally(() => { J.loading = null; });
    return J.loading;
  }

  // Pastille : invitations reçues en attente
  function badge() {
    const me = uid();
    const n = J.games.filter(g => g.status === 'invitation' && J.players.some(p => p.game_id === g.id && p.user_id === me && p.seat === 2)).length;
    document.querySelectorAll('.nav-play').forEach(a => {
      a.classList.toggle('has-badge', n > 0);
      a.dataset.badge = n || '';
      const label = n ? `Jouer — ${n} invitation${n > 1 ? 's' : ''}` : 'Jouer';
      a.setAttribute('aria-label', label); a.dataset.tip = label;
    });
  }

  // ---------- Temps réel ----------
  let timer;
  const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 250); };
  function subscribe() {
    if (J.channel) return;
    J.channel = sb.channel('rift-parties')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'games' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_players' }, soon)
      .subscribe();
  }
  function unsubscribe() { if (J.channel) { sb.removeChannel(J.channel); J.channel = null; } }
  sb.auth.onAuthStateChange((event, session) => {
    setTimeout(() => {
      if (session) { subscribe(); if (!J.loaded) refresh(); }
      else { unsubscribe(); window.RIFT.plateau.unmount(); J.games = []; J.players = []; J.loaded = false; badge(); }
    }, 0);
  });

  // ---------- Appels à la base ----------
  async function call(fn, args, okMsg) {
    if (J.busy) return null;
    J.busy = true; render();
    const { data, error } = await sb.rpc(fn, args);
    J.busy = false;
    if (error) { window.RIFT.toast(error.message); render(); return null; }
    if (okMsg) window.RIFT.toast(okMsg);
    await load(); render();
    return data ?? true;
  }

  // ---------- Decks jouables ----------
  function eligibility(d) {
    if (d.format !== 'construit') return { ok: false, why: 'Format ' + (D().FORMATS[d.format] || d.format) + ' : seul le Construit se joue en 1v1.' };
    const lg = D().legality(d);
    const err = lg.items.find(x => x.level === 'err');
    if (err) return { ok: false, why: `${err.label} : ${err.detail.replace(/<[^>]+>/g, '')}`, lg };
    if (lg.nRunes !== 12) return { ok: false, why: `Runes : ${lg.nRunes} / 12 (obligatoires pour jouer).`, lg };
    return { ok: true, lg };
  }

  // ---------- Rendu ----------
  function render() {
    const body = $('#jrBody');
    if (MOBILE.matches) { body.innerHTML = '<section class="glass col-panel"><h2>Sur PC seulement</h2><p class="col-muted">Le jeu en ligne se joue sur un ordinateur. Ouvre Rift+ sur ton PC pour créer ou rejoindre une partie.</p></section>'; return; }
    if (!J.loaded) { body.innerHTML = '<p class="count">Chargement des parties…</p>'; return; }
    const id = window.RIFT.params().get('partie');
    const g = id && J.games.find(x => x.id === id);
    body.innerHTML = g ? gameView(g) : (id ? '<p class="empty">Partie introuvable.</p><p><a class="link-btn" href="#/jouer">← Toutes les parties</a></p>' : lobby());
    const place = $('#jrBoard');
    if (place && g) window.RIFT.plateau.mount(place, g); else window.RIFT.plateau.unmount();
  }

  function lobby() {
    const me = uid();
    const mine = J.games.filter(g => mySeat(g));
    const recues = mine.filter(g => g.status === 'invitation' && mySeat(g).seat === 2);
    const ouvertes = mine.filter(g => isOpen(g) && !recues.includes(g));
    const autres = J.games.filter(g => g.status === 'en_cours' && !mySeat(g));
    const histo = J.games.filter(g => !isOpen(g)).slice(0, 10);
    const busyWith = new Set(mine.filter(isOpen).map(g => other(g)?.user_id));
    const amis = C.S.profiles.filter(p => p.id !== me);
    const row = (g, action) => `<div class="jr-row">
        <div class="jr-row-main"><b>${seats(g).map(p => who(p.user_id)).join('<span class="jr-vs">contre</span>')}</b>
        <span class="col-muted">${STATUT[g.status]}${g.status === 'terminee' && g.winner ? ` · victoire de ${pseudo(g.winner)}` : ''}${g.end_reason && g.end_reason !== 'victoire' ? ` · ${FIN[g.end_reason]}` : ''} · ${quand(g.updated_at)}</span></div>
        ${action}</div>`;
    const open = g => `<a class="pill glass" href="#/jouer?partie=${esc(g.id)}">${g.status === 'en_cours' && !mySeat(g) ? 'Regarder' : 'Ouvrir'}</a>`;
    return `
      <section class="glass col-panel jr-new">
        <h2>Nouvelle partie <span class="num">1v1 · Construit</span></h2>
        <p class="col-muted">Invite un joueur ; vous choisirez chacun un de vos decks complets (12 runes, 3 champs de bataille). Chacun choisit aussi en secret le champ de bataille qu'il joue parmi les 3 de son deck ; les deux sont révélés au lancement, et le premier joueur est tiré au sort.</p>
        <div class="jr-friends">${amis.map(p => busyWith.has(p.id)
          ? `<button type="button" class="pill glass" disabled title="Une partie est déjà ouverte avec ce joueur">${who(p.id)}<span class="col-muted">partie ouverte</span></button>`
          : `<button type="button" class="pill glass" data-jract="inviter" data-id="${esc(p.id)}"${J.busy ? ' disabled' : ''}>${who(p.id)}<span>Inviter</span></button>`).join('') || '<p class="col-muted">Aucun autre joueur.</p>'}</div>
      </section>
      ${recues.length ? `<section class="glass col-panel"><h2>Invitations reçues <span class="jr-count">${recues.length}</span></h2>${recues.map(g => row(g, `<div class="jr-actions"><button type="button" class="primary" data-jract="accepter" data-id="${esc(g.id)}"${J.busy ? ' disabled' : ''}>Accepter</button><button type="button" class="pill glass" data-jract="refuser" data-id="${esc(g.id)}"${J.busy ? ' disabled' : ''}>Refuser</button></div>`)).join('')}</section>` : ''}
      <section class="glass col-panel"><h2>Mes parties</h2>${ouvertes.map(g => row(g, open(g))).join('') || '<p class="col-muted">Aucune partie ouverte.</p>'}</section>
      ${autres.length ? `<section class="glass col-panel"><h2>Parties des autres</h2>${autres.map(g => row(g, open(g))).join('')}</section>` : ''}
      ${histo.length ? `<section class="glass col-panel"><h2>Dernières parties</h2>${histo.map(g => row(g, '')).join('')}</section>` : ''}`;
  }

  function seatPanel(g, p) {
    const me = p.user_id === uid();
    let state;
    if (g.status === 'invitation') state = p.accepted ? 'A créé la partie' : 'Invitation en attente de réponse';
    else if (g.status === 'preparation') state = p.deck_id ? (me ? `Deck choisi : ${esc(p.deck_name)} · champ de bataille : ${esc(card(J.choices[g.id])?.name_en || '?')}` : 'Deck et champ de bataille choisis') : 'Choisit son deck et son champ de bataille…';
    else state = p.deck_name ? `Deck : ${esc(p.deck_name)}` : '';
    const started = !!g.started_at;
    const L = started && card(p.legend_id), B = started && card(p.battlefield_id);
    return `<section class="glass col-panel jr-seat${g.first_player === p.user_id ? ' first' : ''}">
        <h2>${who(p.user_id)}${me ? '<span class="num">toi</span>' : ''}${g.first_player === p.user_id ? '<span class="dk-badge legal">Commence</span>' : ''}</h2>
        <p class="col-muted">${state}</p>
        ${started ? `<div class="jr-draw">
            <figure><button type="button" class="card jr-art" data-card="${esc(p.legend_id || '')}" aria-label="Fiche de la Légende">${art(L)}</button><figcaption>Légende<br><b>${esc(L?.name_en || '?')}</b></figcaption></figure>
            <figure class="bf"><button type="button" class="card jr-art" data-card="${esc(p.battlefield_id || '')}" aria-label="Fiche du champ de bataille">${art(B, 'big')}</button><figcaption>Champ de bataille choisi<br><b>${esc(B?.name_en || '?')}</b></figcaption></figure>
          </div>
          <div class="detail-row"><span>Deck principal</span><b>${p.deck_count} cartes</b></div>
          <div class="detail-row"><span>Deck de runes</span><b>${p.rune_deck_count} runes</b></div>` : ''}
      </section>`;
  }

  function deckPicker(g) {
    const me = mySeat(g);
    const decks = D().V.decks.filter(d => d.author_id === uid());
    if (!decks.length) return `<section class="glass col-panel"><h2>Choisis ton deck</h2><p class="col-muted">Tu n'as encore aucun deck. Crée-en un dans <a href="#/decks">Decks</a>, ou copie un deck officiel ou celui d'un ami.</p></section>`;
    const list = decks.map(d => ({ d, e: eligibility(d) })).sort((a, b) => b.e.ok - a.e.ok);
    const bfs = d => D().entries(d, 'champs_de_bataille').filter(e => e.c);
    return `<section class="glass col-panel"><h2>Choisis ton deck <span class="num">${list.filter(x => x.e.ok).length} jouable${list.filter(x => x.e.ok).length > 1 ? 's' : ''} sur ${list.length}</span></h2>
      <p class="col-muted">Seuls les decks Construit complets et légaux (12 runes, 3 champs de bataille) peuvent lancer une partie. Choisis ensuite le champ de bataille que tu joues : ton adversaire ne le verra qu'au lancement. Tu peux changer tant qu'il n'a pas fait son choix ; la partie démarre dès que les deux joueurs ont choisi.</p>
      <div class="jr-decks">${list.map(({ d, e }) => {
        const L = card(d.legend_id), chosen = me.deck_id === d.id, open = J.pick === d.id;
        return `<div class="jr-deck${e.ok ? '' : ' off'}${chosen ? ' chosen' : ''}${open ? ' open' : ''}">
          <span class="jr-deck-art">${art(L)}</span>
          <div class="jr-deck-body"><b>${esc(d.name)}</b><span class="col-muted">${esc(L?.name_en || 'Sans Légende')}</span>
          ${e.ok ? '' : `<span class="jr-why">${esc(e.why)}</span>`}</div>
          ${chosen && !open ? '<span class="dk-badge legal">Choisi</span>' : ''}${e.ok && !open ? `<button type="button" class="pill glass" data-jract="deck" data-deck="${esc(d.id)}"${J.busy ? ' disabled' : ''}>${chosen ? 'Changer de champ' : 'Choisir'}</button>` : ''}
          ${open ? `<div class="jr-bf-pick"><p class="col-muted">Quel champ de bataille joues-tu ?</p><div class="jr-bfs">${bfs(d).map(x => `<button type="button" class="jr-bf${chosen && J.choices[g.id] === x.id ? ' on' : ''}" data-jract="champ" data-id="${esc(g.id)}" data-deck="${esc(d.id)}" data-champ="${esc(x.id)}"${J.busy ? ' disabled' : ''}>${art(x.c, 'big')}<span>${esc(x.c.name_en)}</span></button>`).join('')}</div><button type="button" class="link-btn" data-jract="nopick">Annuler</button></div>` : ''}
        </div>`;
      }).join('')}</div></section>`;
  }

  function gameView(g) {
    const me = mySeat(g), op = me && other(g), ss = seats(g);
    const head = `<div class="jr-head"><a class="link-btn" href="#/jouer">← Toutes les parties</a>
        <span class="dk-badge ${g.status === 'en_cours' ? 'legal' : g.status === 'annulee' ? 'illegal' : 'incomplet'}">${STATUT[g.status]}</span>
        ${me ? '' : '<span class="num">Tu regardes cette partie</span>'}</div>`;
    let main = '', actions = '';
    const confirmBtn = (label, confirmLabel) => J.confirm === g.id
      ? `<button type="button" class="primary jr-danger" data-jract="quitter" data-id="${esc(g.id)}"${J.busy ? ' disabled' : ''}>${confirmLabel}</button><button type="button" class="pill glass" data-jract="non">Annuler</button>`
      : `<button type="button" class="pill glass" data-jract="confirmer" data-id="${esc(g.id)}">${label}</button>`;
    if (g.status === 'invitation') {
      if (me?.seat === 2) {
        main = `<section class="glass col-panel"><h2>${pseudo(g.created_by)} t'invite à jouer</h2><p class="col-muted">Partie 1v1 au format Construit.</p>
          <div class="jr-actions"><button type="button" class="primary" data-jract="accepter" data-id="${esc(g.id)}"${J.busy ? ' disabled' : ''}>Accepter</button><button type="button" class="pill glass" data-jract="refuser" data-id="${esc(g.id)}"${J.busy ? ' disabled' : ''}>Refuser</button></div></section>`;
      } else if (me) {
        main = `<section class="glass col-panel"><h2>Invitation envoyée</h2><p class="col-muted">En attente de la réponse de ${pseudo(op?.user_id)}. Préviens-le sur Discord : l'invitation s'affiche chez lui dès qu'il ouvre Rift+ sur son PC.</p></section>`;
        actions = confirmBtn('Annuler l\'invitation', 'Confirmer l\'annulation');
      }
    } else if (g.status === 'preparation') {
      if (me) { main = deckPicker(g); actions = confirmBtn('Annuler la partie', 'Confirmer l\'annulation'); }
    } else if (g.status === 'en_cours') {
      if (me) actions = confirmBtn('Abandonner', 'Confirmer l\'abandon');
    } else {
      main = `<section class="glass col-panel"><h2>${g.status === 'terminee' ? (g.winner ? `Victoire de ${pseudo(g.winner)}` : 'Partie terminée') : 'Partie annulée'}</h2>
        <p class="col-muted">${g.end_reason ? FIN[g.end_reason][0].toUpperCase() + FIN[g.end_reason].slice(1) : ''} · ${quand(g.ended_at || g.updated_at)}</p></section>`;
    }
    // Partie lancée (en cours ou terminée) : le plateau remplace les fiches des joueurs.
    if (g.started_at) return `${head}${main}<div id="jrBoard"></div>${actions ? `<div class="jr-actions jr-foot">${actions}</div>` : ''}`;
    return `${head}
      <div class="jr-seats">${ss.map(p => seatPanel(g, p)).join('<div class="jr-vs big">contre</div>')}</div>
      ${main}
      ${actions ? `<div class="jr-actions jr-foot">${actions}</div>` : ''}`;
  }

  // ---------- Actions ----------
  document.addEventListener('click', async e => {
    const b = e.target.closest('#page-jouer [data-jract]');
    if (b) {
      const id = b.dataset.id, a = b.dataset.jract;
      if (a === 'inviter') {
        const g = await call('partie_creer', { p_adversaire: id }, `Invitation envoyée à ${profile(id)?.pseudo || '?'}.`);
        if (g && typeof g === 'string') location.hash = '#/jouer?partie=' + g;
      } else if (a === 'accepter') {
        if (await call('partie_repondre', { p_game: id, p_accepte: true }, 'Invitation acceptée : choisis ton deck.')) location.hash = '#/jouer?partie=' + id;
      } else if (a === 'refuser') await call('partie_repondre', { p_game: id, p_accepte: false }, 'Invitation refusée.');
      else if (a === 'deck') { J.pick = b.dataset.deck; render(); }
      else if (a === 'nopick') { J.pick = null; render(); }
      else if (a === 'champ') {
        const r = await call('partie_choisir_deck', { p_game: id, p_deck: b.dataset.deck, p_champ: b.dataset.champ });
        if (r) { J.pick = null; render(); window.RIFT.toast(r === 'en_cours' ? 'Les deux joueurs ont choisi : la partie est lancée.' : 'Deck et champ de bataille choisis. En attente de ton adversaire.'); }
      } else if (a === 'confirmer') { J.confirm = id; render(); }
      else if (a === 'non') { J.confirm = null; render(); }
      else if (a === 'quitter') { J.confirm = null; await call('partie_quitter', { p_game: id }); }
      return;
    }
    const c = e.target.closest('#page-jouer [data-card]');
    if (c && c.dataset.card && card(c.dataset.card)) C.openCard(c.dataset.card);
  });
  window.addEventListener('hashchange', () => { J.confirm = null; J.pick = null; if (!location.hash.startsWith('#/jouer')) window.RIFT.plateau.unmount(); });
  MOBILE.addEventListener('change', () => { if (!$('#page-jouer').hidden) render(); });

  window.RIFT.pages.jouer = {
    async show() {
      render();
      if (MOBILE.matches) return;
      await C.ensure();
      if (!C.S.loaded) { $('#jrBody').innerHTML = '<p class="count">Données indisponibles : lecture de la base impossible.</p>'; return; }
      try {
        await Promise.all([load(), D().load(), C.refreshCollection()]);
      } catch (err) { console.error(err); window.RIFT.toast('Parties illisibles : ' + (err.message || err)); if (!J.loaded) { $('#jrBody').innerHTML = '<p class="count">Données indisponibles : lecture des parties impossible.</p>'; return; } }
      render();
    },
    reset() { J.confirm = null; window.RIFT.plateau.unmount(); $('#jrBody').innerHTML = ''; },
  };
  window.RIFT.jouer = { J, refresh, eligibility };
})();
