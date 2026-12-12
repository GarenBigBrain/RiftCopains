// Banc d'essai Rift+ : sert docs/ et remplace le client Supabase par un faux client relié au Postgres local.
const http = require('http'), fs = require('fs'), path = require('path');
const { Pool } = require('pg');
const ROOT = '/home/claude/riftcopains/docs';
const pool = new Pool({ host: '/tmp/pg', port: 5433, user: 'postgres', database: process.env.DB || 'rift' });
const id = s => '"' + String(s).replace(/"/g, '') + '"';

async function asUser(uid, fn) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid || '']);
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}

function where(f, vals) {
  const w = f.map(([op, col, v]) => {
    if (op === 'eq') { vals.push(v); return `${id(col)} = $${vals.length}`; }
    if (op === 'in') { vals.push(v); return `${id(col)} = any($${vals.length})`; }
    throw new Error('filtre ' + op);
  });
  return w.length ? ' where ' + w.join(' and ') : '';
}

async function table(b) {
  const vals = [];
  return asUser(b.uid, async c => {
    if (b.op === 'select') {
      const cols = (b.cols || '*').replace(/\w+\([^)]*\)/g, '').split(',').map(s => s.trim()).filter(Boolean).map(s => s === '*' ? '*' : id(s)).join(',') || '*';
      let sql = `select ${cols} from public.${id(b.t)}${where(b.f, vals)}`;
      if (b.o?.length) sql += ' order by ' + b.o.map(([col, asc]) => `${id(col)} ${asc ? 'asc' : 'desc'}`).join(',');
      if (b.rg) sql += ` limit ${b.rg[1] - b.rg[0] + 1} offset ${b.rg[0]}`;
      else if (b.lim) sql += ` limit ${b.lim}`;
      const r = await c.query(sql, vals);
      return b.single ? r.rows[0] || null : r.rows;
    }
    if (b.op === 'update') {
      const ks = Object.keys(b.val);
      ks.forEach(k => vals.push(b.val[k]));
      const r = await c.query(`update public.${id(b.t)} set ${ks.map((k, i) => `${id(k)} = $${i + 1}`).join(',')}${where(b.f, vals)} returning *`, vals);
      return r.rows;
    }
    throw new Error('opération non simulée : ' + b.op);
  });
}

async function rpc(b) {
  const args = b.args || {}, ks = Object.keys(args);
  const vals = ks.map(k => args[k]);
  return asUser(b.uid, async c => {
    const r = await c.query(`select public.${id(b.fn)}(${ks.map((k, i) => `${k} => $${i + 1}`).join(',')}) as r`, vals);
    return r.rows[0]?.r ?? null;
  });
}

async function watch(q) {
  if (q.table === 'game_sync') {
    const r = await pool.query('select seq from public.game_sync where game_id = $1', [q.game]);
    return { sig: String(r.rows[0]?.seq ?? 0), row: { game_id: q.game, seq: r.rows[0]?.seq ?? 0 } };
  }
  const r = await pool.query(`select count(*)::text || max(updated_at)::text s from public.${id(q.table)}`);
  return { sig: r.rows[0].s, row: {} };
}

function svg(cardId, res) {
  pool.query('select name_en, card_types, domains from public.cards where id = $1', [cardId]).then(r => {
    const c = r.rows[0] || { name_en: '?', card_types: [], domains: [] };
    const bf = c.card_types.includes('battlefield');
    const [w, h] = bf ? [880, 630] : [630, 880];
    const col = { fury: '#d9473f', calm: '#3fae7a', mind: '#3f7bd9', body: '#e08a2f', chaos: '#9b4fd9', order: '#d9c33f' }[c.domains[0]] || '#7a7f8c';
    res.writeHead(200, { 'content-type': 'image/svg+xml' });
    res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${col}"/><stop offset="1" stop-color="#14112a"/></linearGradient></defs><rect width="${w}" height="${h}" rx="30" fill="url(#g)"/><rect x="24" y="24" width="${w - 48}" height="${h - 48}" rx="20" fill="none" stroke="#fff8" stroke-width="6"/><text x="50%" y="46%" fill="#fff" font-family="sans-serif" font-size="64" font-weight="700" text-anchor="middle">${c.name_en}</text><text x="50%" y="58%" fill="#fffc" font-family="sans-serif" font-size="40" text-anchor="middle">${c.card_types.join(' ')}</text></svg>`);
  });
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/fake/sql') {
      let body = ''; for await (const ch of req) body += ch;
      const b = JSON.parse(body);
      let data = null, error = null;
      try { data = b.kind === 'rpc' ? await rpc(b) : await table(b); } catch (e) { error = { message: e.message }; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data, error })); return;
    }
    if (u.pathname === '/fake/watch') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(await watch(Object.fromEntries(u.searchParams)))); return; }
    if (u.pathname.startsWith('/img/')) return svg(decodeURIComponent(u.pathname.slice(5, -4)), res);
    let p = u.pathname === '/' ? '/index.html' : u.pathname;
    let file = path.join(ROOT, p);
    if (p === '/js/vendor/supabase.js') file = '/home/claude/banc/fake-supabase.js';
    const data = fs.readFileSync(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  } catch (e) { res.writeHead(404); res.end('introuvable'); }
}).listen(8090, () => console.log('banc sur http://localhost:8090'));
