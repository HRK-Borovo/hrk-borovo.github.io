/* HRK Borovo – service worker
   Stranica i HRS podaci: uvijek prvo mreža, spremljena kopija samo kad nema veze (ili je prespora).
   Grbovi i fontovi: prvo spremljena kopija. Facebook i ostalo se ne dira. */
const V = 'v5';
const SHELL = `borovo-shell-${V}`, DATA = `borovo-data-${V}`, STATIC = `borovo-static-${V}`;
const HRS = 'https://www.sportinfocentar2.com';
const SHELL_FILES = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
const MAX_DATA = 150, WAIT_MS = 10000;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('borovo-') && ![SHELL, DATA, STATIC].includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  const own = u.origin === self.location.origin;
  if (own && r.mode === 'navigate' && u.pathname === new URL('./', self.location).pathname) return e.respondWith(page(e));
  if (own || u.origin === HRS){
    if (/\/(natjecanje|utakmice\/)\d+\.js$/.test(u.pathname)) return e.respondWith(hrsData(e, u));
    if (/\/logo\/\d+\.png$/.test(u.pathname)) return e.respondWith(cacheFirst(e, u.href));
  }
  if (u.origin === 'https://fonts.googleapis.com' || u.origin === 'https://fonts.gstatic.com') return e.respondWith(cacheFirst(e, u.href));
  if (own && SHELL_FILES.some(f => f !== './' && u.pathname.endsWith('/' + f))) return e.respondWith(caches.match(r, {cacheName: SHELL}).then(c => c || fetch(r)));
});

async function page(e){
  const c = await caches.open(SHELL);
  try {
    const res = await fetch(e.request.url, {cache: 'no-cache'});
    if (res.ok && !res.redirected) e.waitUntil(c.put('./', res.clone()));
    return res;
  } catch(err){
    const old = await c.match('./');
    if (old) return old;
    throw err;
  }
}

// Ključ bez "?t=…", jer ga stranica mijenja pri svakom dohvatu. Vrijeme spremanja ide u zaglavlje x-cached-at.
async function hrsData(e, u){
  const key = u.origin + u.pathname, c = await caches.open(DATA);
  const old = await c.match(key);
  const net = (async () => {
    let res;
    try { res = await fetch(u.href, {mode: 'cors', cache: 'no-store', credentials: 'omit'}); }
    catch(_){ return fetch(e.request); }          // bez CORS-a: proslijedi, ali ne spremaj
    if (res.ok) await store(c, key, res.clone());
    return res;
  })();
  if (!old) return net;
  e.waitUntil(net.catch(() => {}));
  const slow = new Promise(r => setTimeout(r, WAIT_MS, null));
  const res = await Promise.race([net.catch(() => null), slow]);
  if (res && (res.ok || res.type === 'opaque')) return res;
  const cl = e.clientId && await self.clients.get(e.clientId);
  if (cl) cl.postMessage({type: 'cached', path: u.pathname, at: Number(old.headers.get('x-cached-at'))});
  return old;
}
async function store(c, key, res){
  try {
    const body = await res.blob();
    await c.delete(key);                          // ponovno dodan ide na kraj, pa se brišu najdulje nekorišteni
    await c.put(key, new Response(body, {headers: {'content-type': 'text/javascript; charset=utf-8', 'x-cached-at': String(Date.now())}}));
    const keys = await c.keys();
    for (const k of keys.filter(k => k.url.includes('/utakmice/')).slice(0, Math.max(0, keys.length - MAX_DATA))) await c.delete(k);
  } catch(_){}                                    // pun prostor ne smije srušiti prikaz
}

async function cacheFirst(e, key){
  const c = await caches.open(STATIC), old = await c.match(key);
  if (old) return old;
  let res;
  try { res = await fetch(key, {mode: 'cors', credentials: 'omit'}); }
  catch(_){ return fetch(e.request); }
  if (res.ok) e.waitUntil(c.put(key, res.clone()).catch(() => {}));
  return res;
}
