// Offline support. App shell: stale-while-revalidate. Index: network first. Articles: cache first.
const SHELL = 'vesti-shell-v31';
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
// Sends an encrypted message to the push-sub workflow with the context the app saved (Push.saveContext).
async function pushCtx() {
  const res = await (await caches.open('vesti-push')).match('ctx');
  return res ? res.json() : null;
}
async function dispatchSub(ctx, body, workflow = 'push-sub.yml') {
  const b64 = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(ctx.k), (c) => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(body))));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return fetch(`https://api.github.com/repos/${ctx.repo}/actions/workflows/${workflow}/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ctx.dispatch}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main', inputs: { data: JSON.stringify({ s: ctx.s, i: ctx.i, d: b64(out) }) } }),
  });
}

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
    (async () => {
      let shown = 'ok';
      try {
        await self.registration.showNotification(d.title || 'Vesti', {
          body: d.body || '',
          icon: 'icon-192.png',
          tag: d.tag || undefined,
          data: { url: url.href },
        });
      } catch (err) {
        shown = String(err && err.message || err).slice(0, 80);
      }
      // 2.9.3: receipt for the server log (when it arrived, whether it showed), to find where delivery fails.
      try {
        const ctx = await pushCtx();
        if (ctx) await dispatchSub(ctx, { id: ctx.id, ack: true, kind: d.kind || 'test', tag: d.tag || '', sent: d.sent || 0, got: Date.now(), shown, perm: self.Notification ? Notification.permission : '?' }, 'push-ack.yml');
      } catch {}
    })(),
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

// The browser replaced the push subscription: register the new one with the server right away, using the
// context the app saved (see Push.saveContext in app.js). Otherwise the app does it on its next start.
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil(
    (async () => {
      const ctx = await pushCtx();
      if (!ctx) return;
      const fromUrl = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
      const sub = e.newSubscription || (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromUrl(ctx.vapid) }));
      const j = sub.toJSON();
      await dispatchSub(ctx, { id: ctx.id, endpoint: j.endpoint, keys: j.keys, morning: ctx.morning, breaking: ctx.breaking, since: ctx.since, reason: 'sw' });
    })(),
  );
});
