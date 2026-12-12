// Faux client Supabase du banc d'essai : compte choisi par ?as=<uid>, présence simulée par ?online=<uid>,<uid>,
// temps réel par sondage. Lectures et fonctions exécutées en rôle authenticated sur le Postgres local.
(() => {
  const qs = new URLSearchParams(location.search);
  const uid = qs.get('as');
  const online = (qs.get('online') || '').split(',').filter(Boolean);
  const session = uid ? { user: { id: uid, email: uid + '@essai' }, access_token: 'essai' } : null;
  const post = body => fetch('/fake/sql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ uid, ...body }) }).then(r => r.json());

  class Q {
    constructor(t) { this.b = { kind: 'table', t, op: 'select', f: [], o: [] }; }
    select(c) { if (this.b.op === 'select') this.b.cols = c || '*'; return this; }
    eq(c, v) { this.b.f.push(['eq', c, v]); return this; }
    in(c, v) { this.b.f.push(['in', c, v]); return this; }
    order(c, o = {}) { this.b.o.push([c, o.ascending !== false]); return this; }
    range(a, z) { this.b.rg = [a, z]; return this; }
    limit(n) { this.b.lim = n; return this; }
    maybeSingle() { this.b.single = 'maybe'; return this; }
    single() { this.b.single = 'one'; return this; }
    update(v) { this.b.op = 'update'; this.b.val = v; return this; }
    insert(v) { this.b.op = 'insert'; this.b.val = v; return this; }
    upsert(v) { this.b.op = 'upsert'; this.b.val = v; return this; }
    delete() { this.b.op = 'delete'; return this; }
    then(ok, ko) { return post(this.b).then(ok, ko); }
  }

  function channel() {
    const subs = [], pres = [];
    let timers = [], stopped = false;
    const ch = {
      on(type, cfg, h) { (type === 'presence' ? pres : subs).push({ cfg, h }); return ch; },
      subscribe(cb) {
        subs.forEach(s => {
          const game = (s.cfg.filter || '').split('eq.')[1] || '';
          let sig = null;
          const tick = async () => {
            if (stopped) return;
            try {
              const r = await fetch(`/fake/watch?table=${s.cfg.table}&game=${game}`).then(x => x.json());
              if (sig !== null && r.sig !== sig) s.h({ new: r.row });
              sig = r.sig;
            } catch (e) {}
          };
          tick(); timers.push(setInterval(tick, 500));
        });
        setTimeout(() => { cb?.('SUBSCRIBED'); pres.forEach(p => p.h()); }, 30);
        return ch;
      },
      track() { return Promise.resolve('ok'); },
      presenceState() { return Object.fromEntries([uid, ...online].map(k => [k, [{}]])); },
      _stop() { stopped = true; timers.forEach(clearInterval); },
    };
    return ch;
  }

  window.supabase = {
    createClient: () => ({
      auth: {
        getSession: async () => ({ data: { session } }),
        onAuthStateChange(cb) { setTimeout(() => cb('INITIAL_SESSION', session), 0); return { data: { subscription: { unsubscribe() {} } } }; },
        signInWithPassword: async () => ({ error: null }),
        signOut: async () => ({ error: null }),
      },
      from: t => new Q(t),
      rpc: (fn, args) => post({ kind: 'rpc', fn, args }),
      channel,
      removeChannel: ch => ch?._stop?.(),
    }),
  };
})();
