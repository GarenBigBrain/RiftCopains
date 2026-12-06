// Rift+ — socle : connexion, navigation, thème.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const cfg = window.RIFT_CONFIG;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });

  const RIFT = (window.RIFT = { sb, session: null, pages: {}, $ });

  // ---------- Thème ----------
  const theme = () => document.documentElement.dataset.theme;
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('rift-theme', t); } catch (e) {}
    document.querySelectorAll('.theme-toggle use').forEach(u => u.setAttribute('href', t === 'dark' ? '#ico-moon' : '#ico-sun'));
  }
  setTheme(theme() === 'light' ? 'light' : 'dark');
  document.addEventListener('click', e => { if (e.target.closest('.theme-toggle')) setTheme(theme() === 'dark' ? 'light' : 'dark'); });

  // ---------- Message bref ----------
  let toastTimer;
  RIFT.toast = (msg) => {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
  };

  // ---------- Navigation (#/cartes, #/connexion) ----------
  function route() {
    const r = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'cartes';
    return RIFT.session ? (r === 'connexion' ? 'cartes' : r) : 'connexion';
  }
  function render() {
    const r = route();
    const known = r === 'connexion' || RIFT.pages[r];
    const page = known ? r : 'cartes';
    document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== 'page-' + page; });
    const logged = !!RIFT.session;
    $('#nav').hidden = !logged; $('#mobileHead').hidden = !logged;
    document.body.classList.toggle('login', page === 'connexion');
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

  async function logout() { await sb.auth.signOut(); location.hash = '#/connexion'; }
  $('#logout').addEventListener('click', logout);
  $('#logoutMobile').addEventListener('click', logout);

  sb.auth.onAuthStateChange((event, session) => {
    const before = !!RIFT.session;
    RIFT.session = session;
    if (!session && RIFT.pages.cartes) RIFT.pages.cartes.reset();
    if (before !== !!session || event === 'INITIAL_SESSION') {
      // Différé : pas d'appel Supabase à l'intérieur du rappel d'authentification
      setTimeout(() => {
        if (session && location.hash.startsWith('#/connexion')) location.hash = '#/cartes';
        else render();
      }, 0);
    }
  });
})();
