// Shares the labels and the print list between phones, through the family's Supabase project.
// Everything keeps working without it: the labels on this phone come first, and are sent when there is a connection.
// c: { state(), clean(label), save(), redraw(), busy(id), said(status) }
window.LabelSync = function (c) {
  'use strict';
  const KEY = 'home-labels-shared', BASE = '/family-recipes/', NEED = 'The database needs its update first: run shared-labels.sql in Supabase.';
  let sb = null, m = { at: '', rows: {} }, chain = Promise.resolve(), t = null, on = false, live = false;
  try { m = { ...m, ...JSON.parse(localStorage.getItem(KEY)) }; } catch (e) { /* nothing shared yet */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch (e) { /* no storage */ } };
  const say = (is, text) => c.said({ is, text });
  const net = e => navigator.onLine === false || /failed to fetch|load failed|network|timed out/i.test(e && e.message || '');
  const ok = ({ data, error }) => { if (error) throw new Error(/schema cache|does not exist/i.test(error.message) ? NEED : /row-level security|permission denied/i.test(error.message) ? 'This account may not use Our Labels.' : error.message); return data; };
  const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Failed to fetch')); document.head.append(s); });
  const inUse = l => !l.demo && (l.a || l.b || l.c || l.qr); // examples and empty new labels stay here
  const pack = (l, queue) => JSON.stringify([c.clean(l), queue.includes(l.id)]);
  function mine() { const S = c.state(), q = S.queue || [], o = {}; for (const l of S.labels) if (inUse(l)) o[l.id] = pack(l, q); return o; }

  async function pull() {
    const S = c.state(), since = m.at ? new Date(new Date(m.at) - 15000).toISOString() : '1970-01-01T00:00:00Z', rows = []; // a little overlap: rows can arrive out of order
    for (let i = 0; ; i += 1000) { const x = ok(await sb.from('labels').select('id,data,queued,removed,changed').gt('changed', since).order('changed').order('id').range(i, i + 999)); rows.push(...x); if (x.length < 1000) break; }
    let news = 0, held = false; const here = mine();
    for (const r of rows) {
      const base = m.rows[r.id], now = here[r.id];
      if (now !== base && !(now === undefined && base === undefined)) { // changed on this phone too, and not sent yet: this phone wins
        if (now !== undefined && !r.removed && pack({ ...r.data, id: r.id }, r.queued ? [r.id] : []) === now) m.rows[r.id] = now; continue; }
      if (c.busy(r.id)) { held = true; continue; } // open in the editor
      if (r.removed) { if (base !== undefined) { S.labels = S.labels.filter(l => l.id !== r.id); S.queue = (S.queue || []).filter(x => x !== r.id); delete m.rows[r.id]; news++; } continue; }
      const l = c.clean({ ...r.data, id: r.id }), text = pack(l, r.queued ? [r.id] : []); if (text === base) continue;
      if (S.ex) { S.labels = S.labels.filter(x => !x.demo); S.ex = false; }
      const at = S.labels.findIndex(x => x.id === r.id), pair = l.pair ? S.labels.findIndex(x => x.pair === l.pair) : -1;
      if (at >= 0) S.labels[at] = l; else if (pair >= 0) S.labels.splice(pair + (l.part === 'lid' ? 0 : 1), 0, l); else S.labels.push(l);
      S.queue = (S.queue || []).filter(x => x !== r.id); if (r.queued) S.queue.push(r.id); m.rows[r.id] = text; news++;
    }
    if (rows.length && !held) m.at = rows[rows.length - 1].changed;
    keep(); if (news) { c.save(); c.redraw(); }
  }
  async function push() {
    const now = mine(), all = new Set(c.state().labels.map(l => l.id)), up = Object.keys(now).filter(i => now[i] !== m.rows[i]), gone = Object.keys(m.rows).filter(i => !all.has(i));
    for (let i = 0; i < up.length; i += 200) { const part = up.slice(i, i + 200); ok(await sb.from('labels').upsert(part.map(id => { const [data, queued] = JSON.parse(now[id]); return { id, data, queued, removed: false }; }))); for (const id of part) m.rows[id] = now[id]; keep(); }
    for (let i = 0; i < gone.length; i += 100) { const part = gone.slice(i, i + 100); ok(await sb.from('labels').update({ removed: true, queued: false }).in('id', part)); for (const id of part) delete m.rows[id]; keep(); }
  }
  const run = () => chain = chain.catch(() => {}).then(async () => {
    if (!on) return;
    try { const { data } = await sb.auth.getSession(); if (!data.session) { if (!net()) { on = false; say('out'); } else say('off', 'No internet. Changes are sent later.'); return; } await pull(); await push(); say('on', `Shared. ${Object.keys(m.rows).length} labels are on all your phones.`); }
    catch (e) { console.warn(e); net(e) ? say('off', 'No internet. Changes are sent later.') : say('bad', e.message); }
  });
  function watch() {
    if (live) return; live = true;
    try { sb.channel('labels').on('postgres_changes', { event: '*', schema: 'public', table: 'labels' }, () => { clearTimeout(t); t = setTimeout(run, 500); }).subscribe(); } catch (e) { console.warn(e); }
    addEventListener('online', run); document.addEventListener('visibilitychange', () => { if (!document.hidden) run(); }); setInterval(() => { if (!document.hidden) run(); }, 60000);
  }
  async function start() {
    if (!/^https?:$/.test(location.protocol)) return say('none');
    try { if (!window.APP_CONFIG) await script(BASE + 'config.js'); if (!window.supabase) await script(BASE + 'vendor/supabase.js'); } catch (e) { say('off', 'No internet. Changes are sent later.'); addEventListener('online', start, { once: true }); return; }
    if (!window.APP_CONFIG || !window.APP_CONFIG.supabaseUrl) return say('none');
    sb = sb || window.supabase.createClient(window.APP_CONFIG.supabaseUrl, window.APP_CONFIG.supabaseKey);
    const { data, error } = await sb.auth.getSession(); if (!data.session) return error ? say('off', 'No internet. Changes are sent later.') : say('out');
    on = true; say('on', 'Sharing…'); watch(); return run();
  }
  return {
    start, run, touch() { if (!on) return; clearTimeout(t); t = setTimeout(run, 1200); },
    async signIn(email, password) { const r = await sb.auth.signInWithPassword({ email, password }); if (r.error) throw new Error(/invalid login/i.test(r.error.message) ? 'The email or password is not right.' : net(r.error) ? 'No internet connection.' : r.error.message); return start(); },
    async signOut() { await run(); on = false; await sb.auth.signOut({ scope: 'local' }); say('out'); }
  };
};
