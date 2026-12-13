// Vape — service worker: działanie jak aplikacja + powiadomienia push
const CACHE = 'vape-8.1';
const IMG_CACHE = 'vape-img-1';   // zdjęcia epetów – trzymane między wersjami aplikacji
const IMG_HOSTS = ['hifancyvape.com', 'media.vapenlabs.com'];
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './supabase.js?v=2.120.0'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    const upgraded = keys.some(k => k !== CACHE && k !== IMG_CACHE);          // była starsza wersja aplikacji
    await Promise.all(keys.filter(k => k !== CACHE && k !== IMG_CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
    if (upgraded) {                                          // przeładuj otwarte okna, żeby od razu była nowa wersja
      const wins = await self.clients.matchAll({ type: 'window' });
      for (const w of wins) { try { await w.navigate(w.url); } catch (_) {} }
    }
  })());
});
// Najpierw sieć (zawsze świeża wersja), z pamięci tylko bez internetu. Zapytania do bazy idą bez zmian.
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method === 'GET' && IMG_HOSTS.includes(new URL(r.url).hostname)) {   // zdjęcia: najpierw z pamięci telefonu → od razu
    e.respondWith(caches.open(IMG_CACHE).then(c => c.match(r).then(m => m || fetch(r).then(res => {
      if (res.ok || res.type === 'opaque') c.put(r, res.clone());
      return res;
    }))));
    return;
  }
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  // Strona (nawigacja): dopisujemy znacznik czasu, żeby ominąć ~10-min. pamięć serwerów GitHuba → nowa wersja od razu
  let req = r;
  if (r.mode === 'navigate') { const u = new URL(r.url); u.searchParams.set('_', Date.now()); req = new Request(u.href, { credentials: 'same-origin' }); }
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {   // zawsze pytaj serwer o najnowszą wersję
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); }
    return res;
  }).catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match('./index.html'))));
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Vape', {
    body: d.body || '', tag: d.tag || 'vape', renotify: true,
    icon: 'icon-192.png', badge: 'icon-192.png', data: { url: d.url || './#admin' }
  }).then(() => self.clients.matchAll({ type: 'window' })).then(list => list.forEach(c => c.postMessage({ type: 'vape-push' }))));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data && e.notification.data.url || './#admin', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.postMessage({ type: 'vape-push' }); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
