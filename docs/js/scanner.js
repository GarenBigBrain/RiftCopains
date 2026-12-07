// Rift+ — scanner de cartes (page Collection, téléphone).
// Caméra en direct + lecture du texte (Tesseract.js, embarqué dans js/vendor/tesseract/, aucun service externe).
// 1. Numéro de collection en bas à gauche (ex. « OGN • 027a/298 ») : identifie la version exacte.
// 2. À défaut, nom de la carte (plus grande ligne de texte) : liste des versions de ce nom.
// La fiche s'ouvre ; à sa fermeture, le scan reprend (choix de Bastien du 2026-12-07).
(() => {
  const R = window.RIFT;
  const { $ } = R;
  const CARD_RATIO = 744 / 1039;          // largeur / hauteur d'une carte (images officielles)
  const VENDOR = 'js/vendor/tesseract/';
  const CONFIRM = 2;                      // lectures identiques consécutives avant d'ouvrir

  // ============ Fonctions pures (testées hors ligne) ============
  const letters = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
  const baseName = n => String(n ?? '').replace(/\s*\([^)]*\)\s*$/, '').split(',')[0].trim();
  const ID_RE = /^([a-z0-9]+)-([a-z]*?)(\d+)([a-z]?)(-star)?(?:-(\d+))?$/;

  // Identifiant « ogn-027a-298 » -> { set, pre, n, suf, star, t }
  function parseId(id) {
    const x = ID_RE.exec(id); if (!x) return null;
    return { set: x[1].toUpperCase(), pre: x[2].toUpperCase(), n: +x[3], suf: x[4].toLowerCase(), star: !!x[5], t: x[6] ? +x[6] : null };
  }

  function buildIndex(cards) {
    const byNum = new Map(), byName = new Map();
    for (const c of cards) {
      const p = parseId(c.id);
      if (p) { const k = p.pre + p.n; (byNum.get(k) || byNum.set(k, []).get(k)).push({ c, p }); }
      const key = letters(baseName(c.name_en));
      if (key.length >= 4) (byName.get(key) || byName.set(key, []).get(key)).push(c);
    }
    return { byNum, byName, names: [...byName.keys()], sets: new Set(cards.map(c => c.set_code)) };
  }

  // Confusions courantes de l'OCR dans une zone de chiffres
  const DIG = { O: '0', o: '0', Q: '0', D: '0', I: '1', l: '1', i: '1', '|': '1', Z: '2', S: '5', s: '5', B: '8', G: '6', g: '9' };
  const toDigits = s => s.replace(/[OoQDIli|ZSsBGg]/g, ch => DIG[ch]);
  const SET_FIX = { '0': 'O', '1': 'I', '5': 'S', '8': 'B', '6': 'G' };

  // Texte lu en bas de carte -> numéro de collection, ou null
  function readCode(text, knownSets) {
    const t = String(text ?? '').replace(/[•·•]/g, ' ');
    // Numéro imprimé sur 3 chiffres (« 004 », « 027a », « 299* ») ; 1 ou 2 chiffres seulement après SP, R ou T
    const re = /(?:([A-Za-z0-9]{2,3})[^A-Za-z0-9\/]{1,4})?(SP|sp|Sp|R|T)?([0-9OoQDIl|SB]{1,3})([a-zA-Z0-9]?)\s*(\*?)\s*[\/]\s*([0-9OoQDIl|SB]{2,3})(?![0-9])/g;
    let m;
    while ((m = re.exec(t)) && !(m[2] || m[3].length === 3)) re.lastIndex = m.index + 1;
    if (!m) return null;
    const n = parseInt(toDigits(m[3]), 10), tot = parseInt(toDigits(m[6]), 10);
    if (!Number.isFinite(n) || !Number.isFinite(tot) || n < 1 || tot < 1) return null;
    let set = m[1] ? m[1].toUpperCase().replace(/[0-9]/g, d => SET_FIX[d] || d) : null;
    if (set && knownSets && !knownSets.has(set)) set = null;
    let suf = (m[4] || '').toLowerCase();
    if (/[0-9]/.test(suf)) suf = '?';          // lettre de version lue comme un chiffre : version alternative, lettre inconnue
    return { set, pre: (m[2] || '').toUpperCase(), n, suf, star: !!m[5], t: tot };
  }

  const riotFirst = (a, b) => (a.origine === 'riot' ? 0 : 1) - (b.origine === 'riot' ? 0 : 1) || (a.variant === 'normale' ? 0 : 1) - (b.variant === 'normale' ? 0 : 1) || a.id.localeCompare(b.id);

  // Numéro lu -> { open: carte } si une seule version convient, sinon { pick: [versions] }
  function findByCode(idx, code) {
    let pool = (idx.byNum.get(code.pre + code.n) || []).filter(x => x.p.t === code.t || x.p.t == null && code.t == null);
    if (!pool.length) return null;
    if (code.set) { const s = pool.filter(x => x.p.set === code.set); if (s.length) pool = s; }
    const exact = pool.filter(x => (code.suf === '?' ? x.p.suf !== '' : x.p.suf === code.suf) && x.p.star === code.star);
    const riot = exact.filter(x => x.c.origine === 'riot');
    if (riot.length === 1) return { open: riot[0].c };
    if (exact.length === 1) return { open: exact[0].c };
    return { pick: (exact.length ? exact : pool).map(x => x.c).sort(riotFirst) };
  }

  // Distance d'édition de « needle » au meilleur passage de « hay » (alignement semi-global)
  function fuzzyIn(needle, hay) {
    const n = needle.length, m = hay.length;
    if (!n) return 0;
    let prev = new Array(m + 1).fill(0), cur = new Array(m + 1);
    for (let i = 1; i <= n; i++) {
      cur[0] = i;
      for (let j = 1; j <= m; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (needle[i - 1] === hay[j - 1] ? 0 : 1));
      }
      [prev, cur] = [cur, prev];
    }
    return Math.min(...prev);
  }

  // Lignes lues -> { pick: [versions] } ou { open }. Le nom est seul sur sa ligne :
  // une ligne bien plus longue que le nom (texte de règles) ne compte pas.
  function findByName(idx, lines) {
    const big = lines.map(l => letters(l.text)).filter(t => t.length >= 3);
    if (!big.length) return null;
    const all = letters(lines.map(l => l.text).join(' '));
    let best = null, second = Infinity;
    for (const key of idx.names) {
      const tol = key.length >= 10 ? 2 : key.length >= 6 ? 1 : 0;
      for (const hay of big) {
        if (hay.length < key.length - tol || hay.length > key.length * 2 + 8) continue;
        const d = fuzzyIn(key, hay);
        if (d > tol) continue;
        const score = d / key.length - key.length / 1000;          // à égalité, le nom le plus long l'emporte
        if (!best || score < best.score) { if (best && best.key !== key) second = best.score; best = { key, score }; }
        else if (key !== best.key && score < second) second = score;
      }
    }
    if (!best) return null;
    let list = idx.byName.get(best.key).slice();
    const withSub = list.filter(c => c.subtitle && letters(c.subtitle).length >= 4 && fuzzyIn(letters(c.subtitle), all) <= 1);
    if (withSub.length) list = withSub;
    list.sort(riotFirst);
    return list.length === 1 ? { open: list[0] } : { pick: list };
  }

  // ============ Interface ============
  const S = { open: false, stream: null, worker: null, workerP: null, idx: null, running: false, paused: false,
    lastKey: '', streak: 0, blocked: '', badCode: '', tick: 0, ficheFromScan: false, track: null, torch: false };

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const status = (msg) => { const el = $('#scanStatus'); if (el) el.textContent = msg; };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function loadScript(src) {
    return new Promise((ok, ko) => {
      if (window.Tesseract) return ok();
      const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ko(new Error('Lecteur de texte introuvable'));
      document.head.appendChild(s);
    });
  }
  function getWorker() {
    if (S.workerP) return S.workerP;
    const abs = p => new URL(VENDOR + p, location.href).href;
    S.workerP = loadScript(abs('tesseract.min.js?v=7.0.0'))
      .then(() => window.Tesseract.createWorker('eng', 1, {
        workerPath: abs('worker.min.js'), corePath: abs('core'), langPath: abs('lang'), gzip: true,
        logger: m => { if (S.open && m.status === 'loading language traineddata' && m.progress < 1) status('Préparation du lecteur (premier usage)…'); },
      }))
      .then(w => (S.worker = w))
      .catch(e => { S.workerP = null; throw e; });
    return S.workerP;
  }

  // Zone du cadre dans l'image de la caméra (la vidéo est affichée en « cover »)
  function guideInVideo() {
    const v = $('#scanVideo'), g = $('#scanGuide');
    const vw = v.videoWidth, vh = v.videoHeight; if (!vw || !vh) return null;
    const vr = v.getBoundingClientRect(), gr = g.getBoundingClientRect();
    const k = Math.max(vr.width / vw, vr.height / vh);
    const ox = vr.left + (vr.width - vw * k) / 2, oy = vr.top + (vr.height - vh * k) / 2;
    return { x: (gr.left - ox) / k, y: (gr.top - oy) / k, w: gr.width / k, h: gr.height / k, vw, vh };
  }

  // Découpe d'une partie de la carte (fractions du cadre), niveaux de gris, contraste étiré, inversion éventuelle
  function crop(g, fx, fy, fw, fh, outW, invert) {
    const v = $('#scanVideo');
    let sx = g.x + fx * g.w, sy = g.y + fy * g.h, sw = fw * g.w, sh = fh * g.h;
    sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(sw, g.vw - sx); sh = Math.min(sh, g.vh - sy);
    if (sw < 8 || sh < 8) return null;
    const outH = Math.round(outW * sh / sw);
    const cv = document.createElement('canvas'); cv.width = outW; cv.height = outH;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(v, sx, sy, sw, sh, 0, 0, outW, outH);
    const im = ctx.getImageData(0, 0, outW, outH), d = im.data;
    let lo = 255, hi = 0, sum = 0;
    for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000; d[i] = y; if (y < lo) lo = y; if (y > hi) hi = y; sum += y; }
    const inv = invert === 'auto' ? sum / (d.length / 4) < 110 : !!invert;
    const span = Math.max(1, hi - lo);
    for (let i = 0; i < d.length; i += 4) { let y = (d[i] - lo) * 255 / span; if (inv) y = 255 - y; d[i] = d[i + 1] = d[i + 2] = y; }
    ctx.putImageData(im, 0, 0);
    return cv;
  }

  async function ocrCode(g) {
    const cv = crop(g, 0, 0.9, 0.56, 0.12, 900, 'auto'); if (!cv) return null;
    await S.worker.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/*. ' });
    const r = await S.worker.recognize(cv);
    if (R.scanner.debug) R.scanner.debug.code = { text: r.data.text, img: cv.toDataURL() };
    return r.data.text;
  }
  async function ocrName(g, invert) {
    const cv = crop(g, 0.02, 0.38, 0.96, 0.45, 1000, invert); if (!cv) return [];
    await S.worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
    const r = await S.worker.recognize(cv, {}, { blocks: true, text: true });
    const lines = [];
    if (R.scanner.debug) R.scanner.debug.name = { text: r.data.text, img: cv.toDataURL() };
    for (const b of r.data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
      lines.push({ text: l.text });
    }
    return lines;
  }

  async function tick() {
    const g = guideInVideo(); if (!g) return;
    S.tick++;
    const codeTxt = await ocrCode(g);
    if (!S.running || S.paused) return;
    const code = readCode(codeTxt, S.idx.sets);
    const keyOf = r => r.open ? r.open.id : r.pick.map(c => c.id).join(',');
    let res = code ? findByCode(S.idx, code) : null, how = 'numéro';
    if (res && keyOf(res) === S.badCode) res = null;            // numéro déjà contredit par le nom : on lit le nom
    if (!res) {
      const lines = await ocrName(g, S.tick % 2 ? 'auto' : false);
      if (!S.running || S.paused) return;
      res = findByName(S.idx, lines); how = 'nom';
    }
    if (!res) {
      S.lastKey = ''; S.streak = 0; S.blocked = ''; S.badCode = '';
      status(code ? `Numéro ${code.n}/${code.t} lu, carte inconnue. Rapproche la carte.` : 'Cadre la carte : le numéro en bas à gauche doit être net.');
      return;
    }
    let key = keyOf(res);
    if (key === S.blocked) { status('Carte suivante : place une autre carte dans le cadre.'); return; }
    S.blocked = '';
    // Contrôle du numéro par le nom avant d'ouvrir : un chiffre mal lu donnerait une autre carte
    if (how === 'numéro' && key === S.lastKey && S.streak + 1 >= CONFIRM) {
      const byName = findByName(S.idx, await ocrName(g, 'auto'));
      if (!S.running || S.paused) return;
      const found = res.open ? [res.open] : res.pick;
      if (byName) {
        const names = new Set((byName.open ? [byName.open] : byName.pick).map(c => letters(baseName(c.name_en))));
        if (!found.some(c => names.has(letters(baseName(c.name_en))))) {
          S.badCode = key;
          res = byName; how = 'nom'; key = keyOf(res);
        }
      }
    }
    S.streak = key === S.lastKey ? S.streak + 1 : 1; S.lastKey = key;
    const label = res.open ? `${res.open.name_en} · ${res.open.public_code || res.open.id}` : `${res.pick[0].name_en} (${res.pick.length} versions)`;
    if (S.streak < CONFIRM) { status(`Lecture par ${how} : ${label}…`); return; }
    S.lastKey = ''; S.streak = 0; S.blocked = key;
    try { navigator.vibrate?.(40); } catch (e) {}
    if (res.open) openFiche(res.open.id); else showPick(res.pick);
  }

  async function loop() {
    while (S.running) {
      if (!S.paused && $('#scanVideo').readyState >= 2) {
        try { await tick(); } catch (e) { console.error(e); status('Erreur de lecture : ' + (e.message || e)); await sleep(800); }
      }
      await sleep(150);
    }
  }

  function openFiche(id) {
    S.paused = true; S.ficheFromScan = true;
    $('#scanPick').hidden = true;
    status('Fiche ouverte. Ferme-la pour scanner la carte suivante.');
    R.cartes.openCard(id);
  }
  function showPick(list) {
    S.paused = true;
    const C = R.cartes, LIB = window.LIB;
    $('#scanPick').innerHTML = `<div class="scan-pick-head"><b>Quelle version ?</b><button type="button" class="link-btn" id="scanResume">Reprendre le scan</button></div>
      <div class="scan-pick-list">${list.slice(0, 24).map(c => `<button type="button" class="scan-pick-item" data-scanpick="${esc(c.id)}">
        <span class="art">${c.image_url ? `<img src="${esc(C.thumb(c.image_url))}" alt="" loading="lazy">` : ''}</span>
        <span><b>${esc(c.name_en)}</b><small>${esc(c.public_code || c.id)} · ${esc(LIB.variantes[c.variant] || c.variant)}${c.origine === 'rifthunt' ? ' · promo' : ''}</small></span></button>`).join('')}</div>`;
    $('#scanPick').hidden = false;
    status(`${list.length} versions possibles : touche la bonne.`);
  }
  function resume(msg) {
    $('#scanPick').hidden = true;
    S.paused = false; S.lastKey = ''; S.streak = 0;
    status(msg || 'Cadre la carte suivante.');
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Caméra non disponible dans ce navigateur.');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    S.stream = stream; S.track = stream.getVideoTracks()[0];
    const v = $('#scanVideo'); v.srcObject = stream;
    await v.play().catch(() => {});
    try { await S.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) {}
    const caps = S.track.getCapabilities?.() || {};
    $('#scanTorch').hidden = !caps.torch;
  }
  function stopCamera() {
    S.stream?.getTracks().forEach(t => t.stop());
    S.stream = null; S.track = null; S.torch = false;
    const v = $('#scanVideo'); if (v) v.srcObject = null;
  }

  async function openScanner() {
    if (S.open) return;
    S.open = true; S.paused = false; S.blocked = ''; S.badCode = ''; S.lastKey = ''; S.streak = 0;
    $('#scanner').hidden = false; document.body.classList.add('scanning');
    $('#scanPick').hidden = true;
    status('Ouverture de la caméra…');
    try {
      await R.cartes.ensure();
      if (!R.cartes.S.loaded) throw new Error('cartes non chargées');
      S.idx = buildIndex(R.cartes.S.cards);
      await startCamera();
      if (!S.open) { stopCamera(); return; }
      status('Préparation du lecteur…');
      await getWorker();
      if (!S.open) return;
      status('Cadre la carte : le numéro en bas à gauche doit être net.');
      S.running = true; loop();
    } catch (e) {
      console.error(e);
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      status(denied ? 'Accès à la caméra refusé. Autorise la caméra pour ce site dans les réglages du téléphone, puis réessaie.'
        : 'Scanner indisponible : ' + (e.message || e));
      stopCamera();
    }
  }
  function closeScanner() {
    if (!S.open) return;
    S.open = false; S.running = false; S.paused = false; S.ficheFromScan = false;
    stopCamera();
    $('#scanner').hidden = true; document.body.classList.remove('scanning');
  }

  // ---------- Événements ----------
  document.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'scanOpen') openScanner();
    else if (b.id === 'scanClose') closeScanner();
    else if (b.id === 'scanResume') resume();
    else if (b.dataset.scanpick) openFiche(b.dataset.scanpick);
    else if (b.id === 'scanTorch' && S.track) {
      S.torch = !S.torch;
      try { await S.track.applyConstraints({ advanced: [{ torch: S.torch }] }); b.setAttribute('aria-pressed', S.torch); } catch (x) { S.torch = false; }
    }
  });
  R.on('fiche-fermee', () => {
    if (!S.open || !S.ficheFromScan) return;
    S.ficheFromScan = false;
    setTimeout(() => resume('Cadre la carte suivante.'), 250);
  });
  window.addEventListener('hashchange', closeScanner);
  document.addEventListener('visibilitychange', () => {
    if (!S.open) return;
    if (document.hidden) { S.running = false; stopCamera(); }
    else if (!S.stream) startCamera().then(() => { if (S.open && S.worker && !S.running) { S.running = true; loop(); } }).catch(e => status('Caméra indisponible : ' + (e.message || e)));
  });

  R.scanner = { open: openScanner, close: closeScanner, _test: { parseId, buildIndex, readCode, findByCode, findByName, fuzzyIn, letters } };
})();
