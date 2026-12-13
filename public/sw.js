// Offline support. App shell: stale-while-revalidate. Index: network first. Articles: cache first.
const SHELL = 'vesti-shell-v29';
const DATA = 'vesti-data-v1';
const SHELL_FILES = ['./', 'index.html', 'app.js', 'styles.css', 'manifest.webmanifest', 'icon.svg', 'logo.svg', 'changelog.json', 'icon-192.png', 'fonts/inter-400.woff', 'fonts/inter-500.woff', 'fonts/inter-600.woff', 'fonts/inter-display-700.woff'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The app sends the ids still in the index; cached articles for anything else are dropped.
self.addEventListener('message', async (e) => {
  if (e.data?.type !== 'keep') return;
  const keep = new Set(e.data.ids);
  const cache = await caches.open(DATA);
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    const m = /\/data\/a\/([0-9a-f]+)\.bin$/.exec(path);
    if (m && !keep.has(m[1])) await cache.delete(req);
    const b = /\/data\/bulletin\/([\w-]+?)(\.audio)?\.bin$/.exec(path);
    if (b && e.data.bulletin !== undefined && b[1] !== e.data.bulletin) await cache.delete(req);
  }
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const p = url.pathname;

  if (/\/data\/(index\.bin|meta\.json)$/.test(p)) {
    e.respondWith(
      (async () => {
        const cache = await caches.open(DATA);
        try {
          const res = await fetch(e.request, { cache: 'no-cache' });
          if (res.ok) await cache.put(url.pathname, res.clone());
          return res;
        } catch {
          return (await cache.match(url.pathname)) || Response.error();
        }
      })(),
    );
    return;
  }

  // Articles and radio bulletins never change once published: cache first.
  if (/\/data\/a\/[0-9a-f]+\.bin$/.test(p) || /\/data\/bulletin\/[\w-]+\.bin$/.test(p)) {
    e.respondWith(
      (async () => {
        const cache = await caches.open(DATA);
        const hit = await cache.match(url.pathname);
        if (hit) return hit;
        const res = await fetch(e.request);
        if (res.ok) await cache.put(url.pathname, res.clone());
        return res;
      })(),
    );
    return;
  }

  // App shell: network first so a new deploy shows up on the next open; cache when offline.
  e.respondWith(
    (async () => {
      const cache = await caches.open(SHELL);
      const key = p.endsWith('/') ? './' : e.request;
      try {
        const res = await fetch(e.request, { cache: 'no-cache' });
        if (res.ok) cache.put(key, res.clone());
        return res;
      } catch {
        return (await cache.match(key, { ignoreSearch: true })) || Response.error();
      }
    })(),
  );
});

// ---------- push notifications (2.9) ----------
// Payload from scripts/notify.mjs: { title, body, url, tag, kind }.
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: 'Vesti', body: e.data?.text() || '' };
  }
  const url = new URL(d.url || './#/', self.registration.scope);
  if (d.kind) url.searchParams.set('n', d.kind);
  e.waitUntil(
    self.registration.showNotification(d.title || 'Vesti', {
      body: d.body || '',
      icon: 'icon-192.png',
      tag: d.tag || undefined,
      data: { url: url.href },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || self.registration.scope;
  e.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const w = wins.find((c) => c.url.startsWith(self.registration.scope));
      if (w) {
        await w.focus();
        return w.navigate(url).catch(() => self.clients.openWindow(url));
      }
      return self.clients.openWindow(url);
    })(),
  );
});
