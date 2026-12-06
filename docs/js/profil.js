// Rift+ — page Profil : pseudo, couleur personnelle, thème (enregistrés dans le profil), déconnexion.
(() => {
  const RIFT = window.RIFT, { sb, $ } = RIFT;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Couleurs proposées : teintes des domaines du thème sombre (rift-tokens.css), plus l'accent et le gris par défaut
  const SWATCHES = ['#f17d82', '#f4ac77', '#eed787', '#81d4a0', '#8ebcfb', '#c6a5ff', '#ffb1d1', '#8a8f98'];
  let draft = null;

  function view() {
    const p = RIFT.profile;
    if (!p) return '<p class="count">Profil illisible. Reconnecte-toi.</p>';
    draft ||= { pseudo: p.pseudo, couleur: p.couleur.toLowerCase() };
    const custom = !SWATCHES.includes(draft.couleur);
    const theme = document.documentElement.dataset.theme;
    return `<div class="profile-grid">
      <section class="glass col-panel">
        <h2>Profil</h2>
        <div class="profile-hero"><span class="profile-avatar" style="--player:${esc(draft.couleur)}"><svg><use href="#ico-profile"/></svg></span>
          <div><b id="pfName">${esc(draft.pseudo)}</b><small class="col-muted">${esc(RIFT.session.user.email)}</small></div></div>
        <form id="pfForm" class="profile-form" novalidate>
          <label class="field">Pseudo<input id="pfPseudo" maxlength="32" required autocomplete="nickname" value="${esc(draft.pseudo)}"></label>
          <fieldset class="swatches"><legend>Couleur personnelle</legend>
            ${SWATCHES.map(c => `<label class="swatch" style="--sw:${c}"><input type="radio" name="pfColor" value="${c}"${draft.couleur === c ? ' checked' : ''}><span class="sr">${c}</span></label>`).join('')}
            <label class="swatch custom" style="--sw:${esc(custom ? draft.couleur : '#ffffff')}" title="Autre couleur"><input type="radio" name="pfColor" value="custom"${custom ? ' checked' : ''}><input type="color" id="pfCustom" value="${esc(custom ? draft.couleur : '#ffffff')}" aria-label="Autre couleur"></label>
          </fieldset>
          <p class="form-error" id="pfError" role="alert"></p>
          <button class="primary" type="submit" id="pfSave">Enregistrer</button>
        </form>
      </section>
      <section class="glass col-panel">
        <h2>Apparence</h2>
        <div class="profile-row"><div><b>Thème</b><small>Enregistré dans ton profil : il te suit sur tous tes appareils.</small></div>
          <div class="seg" role="group" aria-label="Thème"><button type="button" data-pftheme="dark" aria-pressed="${theme === 'dark'}">Sombre</button><button type="button" data-pftheme="light" aria-pressed="${theme === 'light'}">Clair</button></div></div>
        <h2 class="mt">Compte</h2>
        <div class="profile-row"><div><b>Déconnexion</b><small>Ferme la session sur cet appareil.</small></div>
          <button type="button" class="pill glass" id="pfLogout"><svg><use href="#ico-logout"/></svg>Se déconnecter</button></div>
      </section>
    </div>`;
  }
  const render = () => { $('#profilBody').innerHTML = view(); };
  function setDraftColor(c) {
    draft.couleur = c.toLowerCase();
    $('.profile-hero .profile-avatar').style.setProperty('--player', draft.couleur);
  }

  document.addEventListener('input', e => {
    if (!draft || !e.target.closest('#pfForm')) return;
    if (e.target.id === 'pfPseudo') { draft.pseudo = e.target.value; $('#pfName').textContent = e.target.value.trim() || '—'; }
    else if (e.target.id === 'pfCustom') { const r = $('#pfForm input[value="custom"]'); r.checked = true; r.closest('.swatch').style.setProperty('--sw', e.target.value); setDraftColor(e.target.value); }
    else if (e.target.name === 'pfColor') setDraftColor(e.target.value === 'custom' ? $('#pfCustom').value : e.target.value);
  });
  document.addEventListener('submit', async e => {
    if (e.target.id !== 'pfForm') return;
    e.preventDefault();
    const pseudo = draft.pseudo.trim(), err = $('#pfError'), btn = $('#pfSave');
    err.textContent = '';
    if (!pseudo || pseudo.length > 32) { err.textContent = 'Le pseudo doit faire de 1 à 32 caractères.'; return; }
    if (!/^#[0-9a-f]{6}$/.test(draft.couleur)) { err.textContent = 'Couleur invalide.'; return; }
    btn.disabled = true; btn.textContent = 'Enregistrement…';
    const { data, error } = await sb.from('profiles').update({ pseudo, couleur: draft.couleur }).eq('id', RIFT.profile.id).select('id,pseudo,couleur,theme').single();
    btn.disabled = false; btn.textContent = 'Enregistrer';
    if (error) { err.textContent = 'Enregistrement impossible : ' + error.message; return; }
    RIFT.profile = data; draft = null;
    RIFT.cartes?.setProfile(data);
    RIFT.showProfileButton(); render();
    RIFT.toast('Profil enregistré.');
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pftheme) RIFT.setTheme(b.dataset.pftheme);
    else if (b.id === 'pfLogout') RIFT.logout();
  });
  RIFT.on('theme', t => document.querySelectorAll('[data-pftheme]').forEach(b => b.setAttribute('aria-pressed', b.dataset.pftheme === t)));

  RIFT.pages.profil = {
    show() { draft = null; render(); },
    reset() { draft = null; $('#profilBody').innerHTML = ''; },
  };
})();
