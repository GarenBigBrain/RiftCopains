// Rift+ — page Accueil : tableau de bord partagé (prototype V8).
// Valeur des collections des 4 joueurs (prix tendance du jour, même calcul que la page Collection)
// et fil d'activité (table `activity`, remplie par la base : supabase/migration_accueil.sql).
(() => {
  const { sb, $ } = window.RIFT;
  const C = window.RIFT.cartes;
  const MAX_ACTIVITY = 8;

  const nb = n => n.toLocaleString('fr-FR');
  const plural = (n, one, many) => `${nb(n)} ${n > 1 ? many : one}`;
  const initials = p => (String(p || '?').trim().match(/[\p{L}\p{N}]/gu) || ['?']).slice(0, 2).join('').toUpperCase();
  const avatar = (p, system) => system
    ? '<span class="avatar system" aria-hidden="true">R+</span>'
    : `<span class="avatar" style="--player:${C.esc(p?.couleur || 'var(--line)')}" aria-hidden="true">${C.esc(initials(p?.pseudo))}</span>`;

  // « Il y a 12 min », « Il y a 2 h », « Hier », puis la date
  function ago(iso) {
    const t = new Date(iso), now = new Date(), min = Math.round((now - t) / 60000);
    if (min < 1) return 'À l\'instant';
    if (min < 60) return `Il y a ${min} min`;
    const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((day(now) - day(t)) / 86400000);
    if (days === 0) return `Il y a ${Math.round(min / 60)} h`;
    if (days === 1) return 'Hier';
    return t.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }

  // ---------- Valeur des collections ----------
  function renderValues() {
    const S = C.S, stats = window.RIFT.collectionStats;
    const rows = S.profiles.map(p => ({ p, v: stats(p.id).value }));
    $('#homeCount').textContent = plural(S.profiles.length, 'joueur', 'joueurs');
    $('#homeTotal').textContent = C.euro(rows.reduce((a, r) => a + r.v, 0));
    $('#homePlayers').innerHTML = rows.map(({ p, v }) => `<a class="player-value" href="#/collection?joueur=${encodeURIComponent(p.id)}" aria-label="Collection de ${C.esc(p.pseudo)} : ${C.euro(v)}">
      ${avatar(p)}<div><span class="name">${C.esc(p.pseudo)}${p.id === C.uid() ? ' (toi)' : ''}</span><b>${C.euro(v)}</b></div></a>`).join('');
    $('#homeNote').textContent = S.priceDate ? `Prix tendance Cardmarket du ${C.dateFr(S.priceDate)}` : 'Prix indisponibles';
  }

  // ---------- Fil d'activité ----------
  function line(a) {
    const S = C.S, setName = S.sets[a.set_code]?.name_fr || a.set_code;
    if (a.kind === 'collection') {
      const p = S.profiles.find(x => x.id === a.user_id);
      return { who: p, title: C.esc(p?.pseudo || 'Un joueur'), text: `a ajouté ${plural(a.quantity, 'carte', 'cartes')} à sa collection` };
    }
    if (a.kind === 'extension') {
      return { system: true, title: 'Rift+', text: `Nouvelle extension : ${C.esc(setName)}${a.quantity ? ` (${plural(a.quantity, 'carte', 'cartes')})` : ''}` };
    }
    return { system: true, title: 'Rift+', text: `${plural(a.quantity, 'nouvelle carte', 'nouvelles cartes')} dans ${C.esc(setName)}` };
  }
  async function renderActivity() {
    const el = $('#homeActivity');
    const { data, error } = await sb.from('activity').select('kind,user_id,set_code,quantity,updated_at').order('updated_at', { ascending: false }).limit(MAX_ACTIVITY);
    if (error) {
      const missing = /activity/.test(error.message || '') && /(does not exist|schema cache|not find)/i.test(error.message || '');
      el.innerHTML = `<p class="activity-empty">Données indisponibles${missing ? ' : la migration de l\'accueil n\'est pas encore exécutée dans Supabase.' : ' : ' + C.esc(error.message)}</p>`;
      return;
    }
    if (!data.length) {
      el.innerHTML = '<p class="activity-empty">Rien pour l\'instant. Les ajouts à vos collections et les nouvelles cartes apparaîtront ici.</p>';
      return;
    }
    el.innerHTML = data.map(a => {
      const l = line(a);
      return `<div class="activity-row">${avatar(l.who, l.system)}<div class="activity-text"><b>${l.title}</b><span>${l.text}</span></div><span class="activity-time">${ago(a.updated_at)}</span></div>`;
    }).join('');
  }

  window.RIFT.pages.accueil = {
    async show() {
      await C.ensure();
      if (!C.S.loaded) {
        $('#homePlayers').innerHTML = '<p class="count">Données indisponibles : lecture de la base impossible.</p>';
        $('#homeActivity').innerHTML = '';
        return;
      }
      try { await C.refreshCollection(); } catch (err) { window.RIFT.toast('Collections non actualisées : ' + (err.message || err)); }
      renderValues();
      await renderActivity();
    },
    reset() { $('#homePlayers').innerHTML = ''; $('#homeActivity').innerHTML = ''; $('#homeTotal').textContent = '—'; },
  };
})();
