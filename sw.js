// Keeps the app on the device, so it opens without internet (not in Bluefy, which has no room for this). Same file as in family-recipes, other PAGES.
const PAGES = ['./'];
const APP = 'family-app', PICS = 'family-pics', FONTS = 'family-fonts', MOST = 900, HOME = self.registration.scope;
const bare = u => { const x = new URL(u); return x.origin + x.pathname; };
const files = (html, page) => [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map(m => new URL(m[1], page)).filter(u => u.href.startsWith(new URL(HOME).origin) && /\.(js|css|png|jpg|webmanifest)$/.test(u.pathname)).map(u => u.href);

// A page is only replaced when every file it needs is here too, so an old page never meets new files.
async function keep(page, res) {
  const c = await caches.open(APP), html = await res.clone().text(), need = files(html, page);
  await Promise.all(need.map(async u => { if (/\?v=/.test(u) && await c.match(u)) return; const r = await fetch(u); if (!r.ok) throw new Error(u); await c.put(u, r); }));
  await c.put(bare(page), res);
  const used = new Set(); // drop files that no kept page uses any more
  for (const k of await c.keys()) if (/\/$|\.html$/.test(new URL(k.url).pathname)) { used.add(k.url); for (const f of files(await (await c.match(k)).text(), k.url)) used.add(f); }
  for (const k of await c.keys()) if (!used.has(k.url)) await c.delete(k);
}
let line = Promise.resolve(); const queue = (page, res) => line = line.then(() => keep(page, res)).catch(e => console.warn('Not kept', e.message));
async function page(e) {
  const c = await caches.open(APP), old = await c.match(bare(e.request.url));
  const net = fetch(e.request).then(r => { if (r.ok && r.type === 'basic' && /html/.test(r.headers.get('content-type') || '')) e.waitUntil(queue(bare(e.request.url), r.clone())); return r; });
  if (!old) return net;
  e.waitUntil(net.catch(() => {}));
  return Promise.race([net.then(r => r.ok ? r : old, () => old), new Promise(ok => setTimeout(ok, 3500, old))]);
}
async function file(e) {
  const c = await caches.open(APP), old = await c.match(e.request.url); if (old) return old;
  try { return await fetch(e.request); } catch (x) { const near = await c.match(e.request.url, { ignoreSearch: true }); if (near) return near; throw x; }
}
let puts = 0;
async function picture(e, key, box) {
  const c = await caches.open(box), old = await c.match(key); if (old) return old;
  try { const r = await fetch(e.request.url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' }); if (r.ok) { const copy = r.clone(); e.waitUntil(c.put(key, copy).then(async () => { if (++puts % 25 === 0) { const ks = await c.keys(); for (const k of ks.slice(0, Math.max(0, ks.length - MOST))) await c.delete(k); } }).catch(() => {})); return r; } } catch (x) { /* this site does not share pictures with scripts: load it the normal way */ }
  return fetch(e.request);
}
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil((async () => { for (const p of PAGES) { const u = new URL(p, HOME).href; try { const r = await fetch(u); if (r.ok) await queue(u, r); } catch (x) { /* next time */ } } })()); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return; const u = new URL(r.url), here = u.origin === new URL(HOME).origin;
  if (here) { if (/\/(version\.txt|sw\.js)$/.test(u.pathname)) return; if (r.mode === 'navigate') return e.respondWith(page(e)); if (/\.(js|css|png|jpg|webmanifest)$/.test(u.pathname)) return e.respondWith(file(e)); return; }
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) return e.respondWith(picture(e, r.url, FONTS));
  if (r.destination !== 'image') return;
  // A private photo gets a new signed address every day; the photo itself stays the same.
  if (/\.supabase\.co$/.test(u.hostname) && u.pathname.includes('/object/sign/')) return e.respondWith(picture(e, bare(r.url), PICS));
  if (/(^|\.)(themealdb\.com|wikimedia\.org|openlibrary\.org|archive\.org|books\.google\.com)$/.test(u.hostname)) e.respondWith(picture(e, r.url, PICS));
});
