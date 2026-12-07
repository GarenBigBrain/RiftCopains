// Rift+ — socle : connexion, navigation, thème, profil du joueur connecté.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const cfg = window.RIFT_CONFIG;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });

  const RIFT = (window.RIFT = { sb, session: null, profile: null, pages: {}, $ });

  // ---------- Événements internes (ex. « collection » après une saisie) ----------
  const listeners = {};
  RIFT.on = (name, fn) => (listeners[name] ||= []).push(fn);
  RIFT.emit = (name, data) => (listeners[name] || []).forEach(fn => fn(data));

  // ---------- Thème (enregistré dans le profil, copie locale pour l'affichage immédiat) ----------
  const theme = () => document.documentElement.dataset.theme;
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('rift-theme', t); } catch (e) {}
    document.querySelectorAll('.theme-toggle use').forEach(u => u.setAttribute('href', t === 'dark' ? '#ico-moon' : '#ico-sun'));
  }
  const toDb = t => (t === 'light' ? 'clair' : 'sombre');
  const fromDb = t => (t === 'clair' ? 'light' : 'dark');
  RIFT.setTheme = async (t) => {
    applyTheme(t);
    RIFT.emit('theme', t);
    if (!RIFT.profile || RIFT.profile.theme === toDb(t)) return;
    const { error } = await sb.from('profiles').update({ theme: toDb(t) }).eq('id', RIFT.profile.id);
    if (error) { RIFT.toast('Thème non enregistré dans ton profil : ' + error.message); return; }
    RIFT.profile.theme = toDb(t);
  };
  applyTheme(theme() === 'light' ? 'light' : 'dark');
  document.addEventListener('click', e => { if (e.target.closest('.theme-toggle')) RIFT.setTheme(theme() === 'dark' ? 'light' : 'dark'); });

  // ---------- Message bref ----------
  let toastTimer;
  RIFT.toast = (msg) => {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
  };

  // ---------- Profil du joueur connecté ----------
  RIFT.showProfileButton = () => {
    const p = RIFT.profile;
    document.querySelectorAll('.profile-btn').forEach(b => {
      b.style.setProperty('--player', p?.couleur || 'var(--line)');
      const label = p ? `Profil de ${p.pseudo}` : 'Profil';
      b.setAttribute('aria-label', label); if (b.dataset.tip) b.dataset.tip = label;
    });
  };
  async function loadProfile() {
    const { data, error } = await sb.from('profiles').select('id,pseudo,couleur,theme').eq('id', RIFT.session.user.id).maybeSingle();
    if (error || !data) { RIFT.toast('Profil illisible' + (error ? ' : ' + error.message : '')); return; }
    RIFT.profile = data;
    applyTheme(fromDb(data.theme));
    RIFT.showProfileButton();
  }

  // ---------- Navigation (#/accueil, #/cartes, #/collection, #/profil, #/connexion) ----------
  const routeName = () => (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'accueil';
  RIFT.params = () => new URLSearchParams(location.hash.split('?')[1] || '');
  function route() {
    const r = routeName();
    return RIFT.session ? (r === 'connexion' ? 'accueil' : r) : 'connexion';
  }
  function render() {
    const r = route();
    const known = r === 'connexion' || RIFT.pages[r];
    const page = known ? r : 'accueil';
    document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== 'page-' + page; });
    const logged = !!RIFT.session;
    $('#nav').hidden = !logged; $('#mobileHead').hidden = !logged;
    document.body.classList.toggle('login', page === 'connexion');
    document.body.classList.toggle('home', page === 'accueil');
    document.querySelectorAll('[data-route]').forEach(a => {
      const on = a.dataset.route === page;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (logged && RIFT.pages[page]) RIFT.pages[page].show();
    if (page === 'connexion') setTimeout(() => $('#loginEmail').focus(), 50);
  }
  window.addEventListener('hashchange', render);

  // ---------- Connexion ----------
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#loginEmail').value.trim(), password = $('#loginPass').value;
    const err = $('#loginError'), btn = $('#loginBtn');
    err.textContent = '';
    if (!email || !password) { err.textContent = 'Saisis ton e-mail et ton mot de passe.'; return; }
    btn.disabled = true; btn.textContent = 'Connexion…';
    const { error } = await sb.auth.signInWithPassword({ email, password });
    btn.disabled = false; btn.textContent = 'Se connecter';
    if (error) {
      err.textContent = /invalid/i.test(error.message) ? 'E-mail ou mot de passe incorrect.' : 'Connexion impossible : ' + error.message;
      return;
    }
    $('#loginPass').value = '';
  });

  RIFT.logout = async () => { await sb.auth.signOut(); location.hash = '#/connexion'; };

  sb.auth.onAuthStateChange((event, session) => {
    const before = !!RIFT.session;
    RIFT.session = session;
    if (!session) {
      RIFT.profile = null; RIFT.showProfileButton();
      Object.values(RIFT.pages).forEach(p => p.reset?.());
    }
    if (before !== !!session || event === 'INITIAL_SESSION') {
      // Différé : pas d'appel Supabase à l'intérieur du rappel d'authentification
      setTimeout(async () => {
        if (session) await loadProfile();
        if (session && location.hash.startsWith('#/connexion')) location.hash = '#/accueil';
        else render();
      }, 0);
    }
  });
})();
