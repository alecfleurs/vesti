'use strict';

/* ---------- storage ---------- */
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('vesti:' + k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('vesti:' + k, JSON.stringify(v));
    } catch {}
  },
  del(k) {
    try {
      localStorage.removeItem('vesti:' + k);
    } catch {}
  },
};

const S = {
  meta: null,
  index: null,
  key: null,
  tab: 'top', // the app always opens on Najvažnije, all categories
  cat: '',
  hidden: new Set(store.get('hidden', [])),
  read: store.get('read', {}),
  prefs: Object.assign({ theme: 'auto', size: 18, latin: !store.get('prefs') }, store.get('prefs', {})), // new installs: Latin
  limit: 60,
  listScroll: 0,
  loading: false,
  lastLoad: 0,
};

const APP_VERSION = '2.9.3';
const APP_BUILD = '__BUILD__'; // replaced at build time with commit + date

const app = document.getElementById('app');

// Splash: stays at least 2 s (animation plus a moment to read the name), then fades once the first screen is drawn.
const splashStart = performance.now();
function hideSplash() {
  const el = document.getElementById('splash');
  if (!el || el.classList.contains('gone')) return;
  const wait = Math.max(0, 2000 - (performance.now() - splashStart));
  setTimeout(() => {
    el.classList.add('gone');
    setTimeout(() => el.remove(), 400);
  }, wait);
}
setTimeout(hideSplash, 8000); // never block the app if something goes wrong

/* ---------- usage stats (GoatCounter) ---------- */
// Pageviews count devices (GoatCounter dedupes visitors per day); events count actions.
// Paths are fixed names: no titles, URLs or anything from the link fragment leave the device.
const trackQueue = [];
function track(name, isEvent = true) {
  const send = () => window.goatcounter.count({ path: name, title: name, event: isEvent });
  if (window.goatcounter?.count) send();
  else if (trackQueue.length < 20) trackQueue.push(send);
}
(function flushWhenReady(tries = 0) {
  if (window.goatcounter?.count) return trackQueue.splice(0).forEach((f) => f());
  if (tries < 40) setTimeout(() => flushWhenReady(tries + 1), 500);
})();
const $ = (s, r = document) => r.querySelector(s);

/* ---------- text ---------- */
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const CYR = {
  'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'ђ': 'đ', 'е': 'e', 'ж': 'ž', 'з': 'z', 'и': 'i', 'ј': 'j', 'к': 'k',
  'л': 'l', 'љ': 'lj', 'м': 'm', 'н': 'n', 'њ': 'nj', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'ћ': 'ć', 'у': 'u',
  'ф': 'f', 'х': 'h', 'ц': 'c', 'ч': 'č', 'џ': 'dž', 'ш': 'š', 'А': 'A', 'Б': 'B', 'В': 'V', 'Г': 'G', 'Д': 'D', 'Ђ': 'Đ',
  'Е': 'E', 'Ж': 'Ž', 'З': 'Z', 'И': 'I', 'Ј': 'J', 'К': 'K', 'Л': 'L', 'Љ': 'Lj', 'М': 'M', 'Н': 'N', 'Њ': 'Nj', 'О': 'O',
  'П': 'P', 'Р': 'R', 'С': 'S', 'Т': 'T', 'Ћ': 'Ć', 'У': 'U', 'Ф': 'F', 'Х': 'H', 'Ц': 'C', 'Ч': 'Č', 'Џ': 'Dž', 'Ш': 'Š',
};
const lat = (s) => (S.prefs.latin && s ? String(s).replace(/[Ѐ-ӿ]/g, (c) => CYR[c] ?? c) : s);
function latinizeNode(root) {
  if (!S.prefs.latin) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) if (/[Ѐ-ӿ]/.test(n.nodeValue)) n.nodeValue = lat(n.nodeValue);
}

function ago(t) {
  const d = Date.now() - t;
  if (d < 60e3) return 'upravo';
  if (d < 3600e3) return `pre ${Math.floor(d / 60e3)} min`;
  const date = new Date(t);
  const hm = date.toLocaleTimeString('sr-Latn-RS', { hour: '2-digit', minute: '2-digit' });
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return d < 6 * 3600e3 ? `pre ${Math.floor(d / 3600e3)} h` : `danas ${hm}`;
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (date.toDateString() === y.toDateString()) return `juče ${hm}`;
  return `${date.getDate()}.${date.getMonth() + 1}. ${hm}`;
}

/* ---------- icons ---------- */
const I = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4.5" height="14" rx="1.2"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.2"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 6h2v12H7zM20 6.8v10.4a.8.8 0 0 1-1.2.7L10.6 12.7a.8.8 0 0 1 0-1.4l8.2-5.2a.8.8 0 0 1 1.2.7z"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M15 6h2v12h-2zM4 6.8v10.4a.8.8 0 0 0 1.2.7l8.2-5.2a.8.8 0 0 0 0-1.4L5.2 6.1A.8.8 0 0 0 4 6.8z"/></svg>',
  headphones: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4.5" height="7" rx="1.5"/><rect x="16.5" y="14" width="4.5" height="7" rx="1.5"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5h12a1 1 0 0 1 1 1v16l-7-4.5-7 4.5v-16a1 1 0 0 1 1-1z"/></svg>',
  bookmarkOn: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M6 3.5h12a1 1 0 0 1 1 1v16l-7-4.5-7 4.5v-16a1 1 0 0 1 1-1z"/></svg>',
  thread: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="12" r="2.2"/><path d="M6 8.2v7.6M8 6.8c5 .4 8 2.4 8.4 3.6M8 17.2c5-.4 8-2.4 8.4-3.6"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>',
  install: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M12 7v7"/><path d="M9 11l3 3 3-3"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  ext: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><text x="4" y="17" font-size="13" font-family="serif" fill="currentColor" stroke="none">A</text><path d="M15 12h6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><text x="2" y="18" font-size="17" font-family="serif" fill="currentColor" stroke="none">A</text><path d="M15 12h6M18 9v6"/></svg>',
};

/* ---------- prefs ---------- */
function applyPrefs() {
  const dark = S.prefs.theme === 'dark' || (S.prefs.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.setProperty('--size', S.prefs.size + 'px');
  document.documentElement.dataset.readfont = S.prefs.readfont === 'serif' ? 'serif' : 'sans';
  const tc = $('meta[name="theme-color"]');
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.removeAttribute('media'));
  if (tc) tc.content = dark ? '#0d0d0f' : '#f4f4f2';
}
function savePrefs() {
  store.set('prefs', S.prefs);
  applyPrefs();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyPrefs);

// Optional action button (e.g. "Vrati" to undo); the toast then stays a little longer.
function toast(msg, label, fn) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  if (label) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => (t.remove(), fn());
    t.appendChild(b);
  }
  document.body.appendChild(t);
  setTimeout(() => t.remove(), label ? 5000 : Math.max(2600, msg.length * 55)); // longer messages stay longer
}

/* ---------- crypto ---------- */
const b64 = {
  dec: (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
  enc: (u8) => btoa(String.fromCharCode(...new Uint8Array(u8))),
};

async function keyFor(meta, pass) {
  const cached = store.get('key');
  if (!pass && cached && cached.salt === meta.salt && cached.iter === meta.iter) {
    return crypto.subtle.importKey('raw', b64.dec(cached.k), 'AES-GCM', false, ['decrypt']);
  }
  pass = pass || store.get('pass');
  if (!pass) return null;
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: b64.dec(meta.salt), iterations: meta.iter },
    base,
    { name: 'AES-GCM', length: 256 },
    true,
    ['decrypt'],
  );
  store.set('key', { salt: meta.salt, iter: meta.iter, k: b64.enc(await crypto.subtle.exportKey('raw', key)) });
  store.set('pass', pass);
  return key;
}

async function decrypt(buf) {
  const u8 = new Uint8Array(buf);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.slice(0, 12) }, S.key, u8.slice(12));
  const stream = new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text());
}

// Audio: [IV][ciphertext], no gzip.
async function decryptRaw(buf) {
  const u8 = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.slice(0, 12) }, S.key, u8.slice(12));
}

async function getBin(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.arrayBuffer();
}

/* ---------- data ---------- */
async function load(pass) {
  if (S.loading) return;
  S.loading = true;
  document.querySelector('[data-act="refresh"]')?.classList.add('spin');
  try {
    const meta = await (await fetch('data/meta.json', { cache: 'no-cache' })).json();
    S.meta = meta;
    S.key = await keyFor(meta, pass);
    if (!S.key) return renderUnlock();
    let index;
    try {
      index = await decrypt(await getBin('data/index.bin', { cache: 'no-cache' }));
    } catch (e) {
      if (e.name === 'OperationError') {
        store.del('key');
        store.del('pass');
        S.key = null;
        return renderUnlock(pass ? 'Pogrešna lozinka.' : 'Lozinka je promenjena. Unesi novu.');
      }
      throw e;
    }
    S.index = index;
    S.lastLoad = Date.now();
    if (!S.counted) {
      S.counted = true;
      track(isStandalone() ? 'open-app' : 'open-browser', false);
      const from = new URLSearchParams(location.search).get('n');
      if (from) {
        track(`push-open-${from}`);
        history.replaceState(history.state, '', location.pathname + location.hash);
      }
      Push.resync();
    }
    if (pass) track(S.fromLink ? 'unlock-link' : 'unlock-password');
    document.title = index.title || 'Vesti';
    pruneRead();
    route();
    prefetch();
    Radio.prefetch();
    navigator.serviceWorker?.controller?.postMessage({ type: 'keep', ids: Object.keys(index.items), bulletin: S.meta?.bulletin?.id || '' });
  } catch (e) {
    console.error(e);
    if (S.index) toast('Nema veze. Prikazujem sačuvane vesti.');
    else app.innerHTML = `<div class="wrap"><p class="empty">Vesti trenutno nisu dostupne.<br><small>${esc(e.message)}</small></p>
      <button class="more" onclick="location.reload()">Pokušaj ponovo</button></div>`;
    hideSplash();
  } finally {
    S.loading = false;
    document.querySelector('[data-act="refresh"]')?.classList.remove('spin');
  }
}

function pruneRead() {
  const live = new Set(S.index.clusters.map((c) => c.id));
  for (const id of Object.keys(S.read)) if (!live.has(id)) delete S.read[id];
  store.set('read', S.read);
}

const srcById = (id) => S.index.sources.find((s) => s.id === id) || { id, name: id };
const visible = (itemId) => !S.hidden.has(S.index.items[itemId]?.s);

// Entertainment/health ("fun") and sponsored ("promo") categories are off unless switched on in Settings.
function catAllowed(cat) {
  const g = S.index.groups?.[cat];
  if (!g) return true;
  return g === 'fun' ? !!S.prefs.fun : g === 'promo' ? !!S.prefs.promo : true;
}

function viewClusters() {
  const out = [];
  for (const c of S.index.clusters) {
    const items = c.it.filter(visible);
    if (!items.length) continue;
    let rep = items.includes(c.r) ? c.r : items[0];
    // A card that says "pre 1 h" must open today's article, not the one from three days ago.
    if ((S.index.items[rep].p || 0) < c.l - 12 * 3600e3) rep = items.reduce((a, b) => ((S.index.items[b].p || 0) > (S.index.items[a].p || 0) ? b : a));
    const srcs = [...new Set(items.map((id) => S.index.items[id].s))];
    const votes = {};
    for (const id of items) {
      const k = S.index.items[id].c || 'Ostalo';
      if (k !== 'Ostalo') votes[k] = (votes[k] || 0) + (id === rep ? 1.5 : 1);
    }
    const cat = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Ostalo';
    if (!catAllowed(cat)) continue;
    out.push({ ...c, items, rep, srcs, cat });
  }
  if (S.prefs.threads === false) return out;
  // Developing stories: the newest step stands in for the whole thread.
  const byThread = new Map();
  for (const c of out) if (c.th) byThread.set(c.th, [...(byThread.get(c.th) || []), c]);
  const hide = new Set();
  for (const steps of byThread.values()) {
    if (steps.length < 2) continue;
    steps.sort((a, b) => a.l - b.l);
    const newest = steps[steps.length - 1];
    newest.steps = steps.map((x) => x.id);
    newest.allItems = steps.flatMap((x) => x.items); // the whole thread counts for heat(), each article by its own age
    newest.first = Math.min(...steps.map((x) => x.f || x.l)); // when the whole story broke
    for (const x of steps.slice(0, -1)) hide.add(x.id);
  }
  return out.filter((c) => !hide.has(c.id));
}

// All visible steps of a thread, oldest first (for the reader timeline).
function threadSteps(th) {
  if (!th || S.prefs.threads === false) return [];
  return S.index.clusters.filter((c) => c.th === th && c.it.some(visible)).sort((a, b) => a.l - b.l);
}

// Najvažnije only holds stories updated in the last 30 h (14 days inside a category); Najnovije holds everything.
// Chip counts use the same rule, so a chip's number is what the list shows after tapping it.
const inTab = (c, cat, now = Date.now()) => S.tab === 'new' || now - c.l < (cat ? 14 * 24 : 30) * 3600e3;

// How hot a story is right now. Each outlet counts by how recently it last wrote about it (fading with a 16 h
// time constant); extra articles from the same outlet add a quarter each. A story that 15 outlets covered three
// days ago and one outlet touched today scores about 1, while breaking news from 6 outlets this morning scores about 5.
const HEAT_TAU_H = 16;
function heat(itemIds, now = Date.now()) {
  const best = new Map();
  let extra = 0;
  for (const id of itemIds) {
    const it = S.index.items[id];
    if (!it) continue;
    const w = Math.exp(-Math.max(0, now - Math.min(it.p || 0, now)) / 3600e3 / HEAT_TAU_H);
    const prev = best.get(it.s);
    if (prev === undefined) best.set(it.s, w);
    else {
      extra += 0.25 * Math.min(prev, w);
      best.set(it.s, Math.max(prev, w));
    }
  }
  let score = extra;
  for (const w of best.values()) score += w;
  return score;
}
// Older stories give way to new ones: after a day, a story's score halves roughly every 33 h, however busy it still is.
const novelty = (first, now = Date.now()) => Math.exp(-Math.max(0, (now - first) / 3600e3 - 24) / 48);
const storyScore = (c, now = Date.now()) => heat(c.allItems || c.items, now) * novelty(c.first || c.f || c.l, now);

function ranked() {
  const list = viewClusters().filter((c) => !S.cat || c.cat === S.cat);
  // Najnovije is a timeline: a story stays where it first broke, later reports don't lift it back up.
  if (S.tab === 'new') return list.sort((a, b) => (b.f || b.l) - (a.f || a.l));
  const now = Date.now();
  return list
    .filter((c) => inTab(c, S.cat, now))
    .map((c) => ({ c, score: storyScore(c, now) }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.c);
}

// Big image for heroes and lead cards; the feed image is often a small thumbnail.
const bigImg = (it) => it.h || it.i || '';

// First sentence or two of a lead, about 220 characters at most.
function summarize(text, max = 220) {
  if (!text) return '';
  const t = String(text).replace(/\s+/g, ' ').trim();
  const parts = t.split(/(?<=[.!?…])\s+(?=[„"«A-ZČĆŠŽĐА-ЯЂЈЉЊЋЏ0-9])/);
  let out = '';
  for (const p of parts) {
    if (out && (out + ' ' + p).length > max) break;
    out = out ? out + ' ' + p : p;
    if (out.length > max * 0.6) break;
  }
  if (out.length > max + 40) out = out.slice(0, max).replace(/\s+\S*$/, '') + '…';
  return out;
}
const bestLead = (c) => {
  const leads = c.items.map((id) => S.index.items[id].l || '').filter(Boolean);
  const rep = S.index.items[c.rep].l;
  return rep && rep.length > 60 ? rep : leads.sort((a, b) => b.length - a.length)[0] || '';
};

// "Pregled dana" (was Ukratko): the server's list (same as the future voice briefing), minus stories from hidden sources.
function briefing() {
  if (!S.index.brief) return briefingLocal();
  const byId = new Map(S.index.clusters.map((c) => [c.id, c]));
  const out = [];
  for (const b of S.index.brief) {
    const c = byId.get(b.c);
    if (!c) continue;
    const items = c.it.filter(visible);
    if (!items.length) continue;
    const rep = items.includes(c.r) ? c.r : items[0];
    out.push({ ...c, items, rep, srcs: [...new Set(items.map((id) => S.index.items[id].s))], summary: b.s });
  }
  return out;
}
function briefingLocal() {
  const now = Date.now();
  return viewClusters()
    .filter((c) => now - c.l < 24 * 3600e3)
    .map((c) => ({ c, score: storyScore(c, now) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 20)
    .map((x) => x.c);
}
// Swipe / next-previous follow the screen the story was opened from.
const storyOrder = () =>
  S.ctx === 'brief' ? briefing() : S.ctx === 'search' ? S.results || [] : S.ctx === 'saved' ? savedOrder() : listOrder();

/* ---------- search ---------- */
// Fold for matching: Cyrillic -> Latin, no diacritics, lowercase. Keeps a map back to original positions
// so matches can be highlighted in the original text.
const FOLD1 = { 'đ': 'dj', 'č': 'c', 'ć': 'c', 'š': 's', 'ž': 'z' };
function foldMap(str) {
  let f = '';
  const idx = [];
  for (let i = 0; i < str.length; i++) {
    let ch = str[i];
    if (/[\u0400-\u04FF]/.test(ch)) ch = CYR[ch] ?? ch;
    ch = ch.toLowerCase();
    let out = '';
    for (const c of ch) out += FOLD1[c] ?? c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    for (let k = 0; k < out.length; k++) {
      f += out[k];
      idx.push(i);
    }
  }
  return { f, idx };
}
const foldStr = (s) => foldMap(s || '').f;

function searchIndex() {
  if (S.hay && S.hayFor === S.index.generated) return S.hay;
  const clusterOf = new Map();
  for (const c of S.index.clusters) for (const id of c.it) clusterOf.set(id, c.id);
  S.hay = Object.entries(S.index.items).map(([id, it]) => ({ id, cid: clusterOf.get(id), t: foldStr(it.t), l: foldStr(it.l) }));
  S.hayFor = S.index.generated;
  return S.hay;
}

function runSearch(q) {
  const words = foldStr(q).split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
  if (!words.length) return [];
  const now = Date.now();
  const best = new Map(); // cluster id -> { score, itemId }
  for (const h of searchIndex()) {
    const it = S.index.items[h.id];
    if (!visible(h.id) || !catAllowed(it.c || 'Ostalo')) continue;
    let score = 0;
    let all = true;
    for (const w of words) {
      const re = new RegExp('(^|[^a-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const inT = h.t.includes(w);
      const inL = h.l.includes(w);
      if (!inT && !inL) {
        all = false;
        break;
      }
      score += (inT ? 3 : 0) + (inL ? 1 : 0) + (re.test(h.t) ? 2 : re.test(h.l) ? 0.5 : 0);
    }
    if (!all) continue;
    score += 2 * Math.exp(-(now - it.p) / 3600e3 / 24); // newer first among equals
    const prev = best.get(h.cid);
    if (!prev || score > prev.score) best.set(h.cid, { score, itemId: h.id });
  }
  const clusters = new Map(S.index.clusters.map((c) => [c.id, c]));
  return [...best.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 100)
    .map(([cid, b]) => {
      const c = clusters.get(cid);
      const items = c.it.filter(visible);
      return { ...c, items, rep: b.itemId, srcs: [...new Set(items.map((id) => S.index.items[id].s))], hit: b.itemId };
    });
}

// Wraps matches of the query words in <mark>, working on the original (unfolded) text.
function highlight(text, q, max) {
  text = lat(text || '');
  const words = foldStr(q).split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
  const { f, idx } = foldMap(text);
  const ranges = [];
  for (const w of words) {
    let from = 0;
    let at;
    while ((at = f.indexOf(w, from)) !== -1) {
      ranges.push([idx[at], idx[at + w.length - 1] + 1]);
      from = at + w.length;
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  let start = 0;
  if (max && text.length > max && ranges.length) start = Math.max(0, ranges[0][0] - 60);
  let end = max ? Math.min(text.length, start + max) : text.length;
  let out = start > 0 ? '…' : '';
  let pos = start;
  for (const [a, b] of ranges) {
    if (a < pos || a >= end) continue;
    out += esc(text.slice(pos, a)) + '<mark>' + esc(text.slice(a, b)) + '</mark>';
    pos = b;
  }
  out += esc(text.slice(pos, end)) + (end < text.length ? '…' : '');
  return out;
}

function renderSearch() {
  app.innerHTML =
    bar(`<a class="icon-btn" href="#/" aria-label="Nazad">${I.back}</a>
      <form class="search-box" role="search"><span class="sb-icon">${I.search}</span>
        <input id="q" type="search" placeholder="Pretraži vesti" value="${esc(S.query || '')}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
        <button type="button" class="sb-clear" aria-label="Obriši"${S.query ? '' : ' hidden'}>×</button></form>`) +
    `<main class="wrap"><div id="results"></div></main>`;
  const input = $('#q');
  let timer;
  const update = () => {
    S.query = input.value;
    $('.sb-clear').hidden = !S.query;
    renderResults();
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(update, 120);
  });
  $('.search-box').addEventListener('submit', (e) => {
    e.preventDefault();
    input.blur();
    rememberSearch(input.value);
  });
  $('.sb-clear').addEventListener('click', () => {
    input.value = '';
    update();
    input.focus();
  });
  renderResults();
  hideSplash();
  if (!S.query) input.focus();
  else requestAnimationFrame(() => {
    const li = S.lastStory && document.querySelector(`#results .card[data-id="${S.lastStory}"]`);
    if (li) li.scrollIntoView({ block: 'center' });
  });
}

// Names that run through today's top stories (Ukratko), for one-tap searches.
// A capitalized word counts mid-headline; a headline's first word counts only if it also appears in another headline.
const TOPIC_STOP = new Set(['foto', 'video', 'uzivo', 'live', 'srbija', 'srbiji', 'srbije', 'beograd', 'beogradu', 'danas', 'sutra', 'juce']);
function todayTopics() {
  const titles = briefing().map((c) => lat(S.index.items[c.rep].t));
  const all = foldStr(titles.join(' | '));
  // Some oblique endings (Bihaliju, Vučićem) cut off, so the chip finds every form of the name.
  const base = (w) => {
    const b = w.replace(/(ju|om|em)$/u, '');
    return b.length >= 4 ? b : w;
  };
  const score = new Map();
  titles.forEach((t, rank) => {
    t.split(/[:;,!?–—|()„“”"«»]+/).forEach((seg, si) => {
      const words = seg.trim().split(/\s+/).filter(Boolean);
      for (let i = 0; i < words.length; i++) {
        let w = words[i].replace(/[.'’-]+$/, '');
        if (!/^\p{Lu}\p{Ll}{3,}$/u.test(w)) continue;
        const next = words[i + 1]?.replace(/[.'’-]+$/, '');
        const first = i === 0; // first word of a headline or of a part after a colon
        if (next && /^\p{Lu}\p{Ll}{2,}$/u.test(next)) (w = next), i++; // first name + surname: keep the surname
        w = base(w);
        const key = foldStr(w);
        if (TOPIC_STOP.has(key)) continue;
        const hits = all.split(key).length - 1;
        if (first && hits < 2) continue;
        const v = hits * 10 - rank * 0.1;
        const prev = score.get(key);
        if (!prev || v > prev.v) score.set(key, { w, v });
      }
    });
  });
  return [...score.values()].sort((a, b) => b.v - a.v).slice(0, 8).map((x) => x.w);
}

function rememberSearch(q) {
  q = (q || '').trim();
  if (q.length < 2) return;
  const recent = store.get('recentSearches', []).filter((x) => x.toLowerCase() !== q.toLowerCase());
  recent.unshift(q);
  store.set('recentSearches', recent.slice(0, 6));
}

function renderResults() {
  const box = $('#results');
  if (!box) return;
  const q = (S.query || '').trim();
  if (q.length < 2) {
    const recent = store.get('recentSearches', []);
    S.results = [];
    const topics = todayTopics();
    box.innerHTML = `${recent.length ? `<div class="panel-label">Skorašnje pretrage</div><div class="chips recent">${recent.map((r) => `<button data-recent="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}
      ${topics.length ? `<div class="panel-label">Danas u vestima</div><div class="chips recent topics">${topics.map((r) => `<button data-recent="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}
      <p class="search-hint">Pretražuje naslove i uvode svih vesti u aplikaciji. Latinica i ćirilica, sa kvačicama ili bez.</p>`;
    return;
  }
  const results = runSearch(q);
  S.results = results;
  if (!results.length) {
    box.innerHTML = `<p class="empty">Nema rezultata za „${esc(q)}“.</p>`;
    return;
  }
  box.innerHTML = `<div class="list-tools"><span>${results.length === 100 ? '100+' : results.length} ${results.length === 1 ? 'vest' : 'vesti'}</span></div>
    <ul class="list">${results
      .map((c) => {
        const it = S.index.items[c.hit];
        const src = srcById(it.s);
        return `<li class="card${isUnread(c) ? '' : ' read'}" data-id="${c.id}"><a href="#/a/${c.hit}/${c.id}" data-remember>
          <div class="txt"><div class="meta">${sourceBadge(c, src)}<span>${ago(it.p)}</span></div>
          <h2>${highlight(it.t, q)}</h2>${it.l ? `<p class="lead">${highlight(it.l, q, 180)}</p>` : ''}</div></a></li>`;
      })
      .join('')}</ul>`;
}

// The home list's order. With "Sakrij pročitane", read stories drop out, except the ones opened
// since leaving the list (so swiping keeps working while you read).
function listOrder() {
  const list = ranked();
  if (S.prefs.readMode !== 'hide') return list;
  return list.filter((c) => isUnread(c) || S.keep?.has(c.id));
}

const isUnread = (c) => !S.read[c.id] || c.l > S.read[c.id] + 1000;

/* ---------- views ---------- */
function bar(left, right = '') {
  return `<header class="bar"><div class="bar-in">${left}${right}</div></header>`;
}

const imgKey = (src) => {
  try {
    return new URL(src, location.href).pathname.split('/').pop().split('.')[0]
      .replace(/^\d{2,4}z\d{2,4}_(cb_)?/i, '')
      .replace(/-e\d{10,13}(?=-|$)/i, '')
      .replace(/[-_](\d{2,4}x\d{2,4}|scaled|thumb|large|medium|small|w\d+|h\d+)$/i, '')
      .replace(/[-_]\d{2,4}x\d{2,4}/i, '')
      .toLowerCase();
  } catch {
    return src;
  }
};
// Broken image URLs are remembered for the session, so re-rendering the list doesn't shrink cards again.
const badImgs = new Set();
window.vImgErr = (el) => {
  badImgs.add(el.getAttribute('src'));
  el.remove();
};
const imgTag = (src, cls) =>
  src && !badImgs.has(src) ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="vImgErr(this)">` : '';

// "N1" for one outlet; "(dots) N1 +3" when more outlets carry the story. The shown outlet's dot comes first.
function sourceBadge(c, src) {
  const others = c.srcs.length - 1;
  if (others <= 0) return `<span class="src" style="--c:${esc(src.color)}">${esc(src.name)}</span>`;
  const ids = [src.id, ...c.srcs.filter((id) => id !== src.id)].slice(0, 4);
  const dots = ids.map((id) => `<i style="--c:${esc(srcById(id).color || 'var(--faint)')}"></i>`).join('');
  return `<span class="srcs" aria-label="${c.srcs.length} izvora"><span class="dots">${dots}</span><b>${esc(src.name)}</b><span class="plus">+${others}</span></span>`;
}

const dayKey = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Belgrade' });

// Top of the home list: two compact tiles side by side, so the news start high on the screen.
function topTiles() {
  const list = briefing();
  const unread = list.filter(isUnread).length;
  const brief = list.length >= 3
    ? `<a class="tile brief-tile" href="#/brief"><span class="tl-txt"><b>Pregled dana</b><small>${unread ? `${unread} nepročitano` : 'Sve pročitano'}</small></span><span class="go">›</span></a>`
    : '';
  return `<div class="top-tiles">${doseTile()}${brief}</div>`;
}

function renderBrief() {
  const idx = S.index;
  const list = briefing();
  const now = new Date();
  const day = now.toLocaleDateString('sr-Latn-RS', { weekday: 'long', day: 'numeric', month: 'long' });
  app.innerHTML =
    bar(`<a class="icon-btn" href="#/" aria-label="Nazad">${I.back}</a><span class="crumb"></span>`) +
    `<main class="wrap brief">
      <div class="brief-date">${esc(day.charAt(0).toUpperCase() + day.slice(1))}</div>
      <h1 class="page-title">Pregled dana</h1>
      <p class="brief-sub">${list.length} najvažnijih vesti iz poslednja 24 sata, po broju medija koji ih prenose.</p>
      <ol class="brief-list">${list
        .map((c, i) => {
          const it = idx.items[c.rep];
          return `<li class="${isUnread(c) ? '' : 'read'}" data-id="${c.id}"><a href="#/a/${c.rep}/${c.id}">
            <span class="num">${i + 1}</span>
            <div class="txt"><div class="meta">${sourceBadge(c, srcById(it.s))}<span>${ago(c.l)}</span></div>
              <h2>${esc(lat(it.t))}</h2>
              <p>${esc(lat(c.summary ?? summarize(bestLead(c))))}</p></div></a></li>`;
        })
        .join('')}</ol>
      <button class="more" data-act="brief-done">Označi kao pročitano i nazad</button>
    </main>`;
  hideSplash();
  requestAnimationFrame(() => {
    const li = S.lastStory && document.querySelector(`.brief-list li[data-id="${S.lastStory}"]`);
    if (li) li.scrollIntoView({ block: 'center' });
    else window.scrollTo(0, 0);
  });
}

function renderList() {
  S.keep = new Set();
  const idx = S.index;
  const pass = store.get('pass');
  if (pass && !isStandalone()) {
    const want = '#k=' + encodeURIComponent(pass);
    if (location.hash !== want) history.replaceState(null, '', location.pathname + location.search + want);
  }
  const list = listOrder();
  const shown = list.slice(0, S.limit);
  const unread = viewClusters().filter(isUnread).length; // the whole app, the same on every tab and category
  const thumbs = S.prefs.thumbs !== false;
  const cards = shown
    .map((c, i) => {
      const it = idx.items[c.rep];
      const src = srcById(it.s);
      const un = isUnread(c);
      const fresh = S.read[c.id] && un;
      const img = bigImg(it) || c.items.map((id) => bigImg(idx.items[id])).find(Boolean) || '';
      const lead = i === 0 && S.tab === 'top' && thumbs && img && un;
      const meta = `<div class="meta">${fresh ? '<span class="dot-new" title="Novi izvori"></span>' : ''}${sourceBadge(c, src)}<span>${ago(S.tab === 'new' ? c.f || c.l : c.l)}</span>${c.steps ? `<span class="dev">${I.thread}Razvoj priče · ${c.steps.length}</span>` : ''}</div>`;
      const txt = `<div class="txt">${meta}<h2>${esc(lat(it.t))}</h2>${it.l ? `<p class="lead">${esc(lat(it.l))}</p>` : ''}</div>`;
      return lead
        ? `<li class="card lead-story" data-id="${c.id}"><a href="#/a/${c.rep}/${c.id}">${imgTag(img, 'hero-img')}${txt}</a></li>`
        : `<li class="card${un ? '' : ' read'}" data-id="${c.id}"><a href="#/a/${c.rep}/${c.id}">${txt}${thumbs ? imgTag(img, 'thumb') : ''}</a></li>`;
    })
    .join('');
  const all = viewClusters();
  const hideRead = S.prefs.readMode === 'hide';
  const counts = {};
  let total = 0;
  for (const c of all) {
    if (hideRead && !isUnread(c)) continue;
    if (inTab(c, c.cat)) counts[c.cat] = (counts[c.cat] || 0) + 1;
    if (inTab(c, '')) total++;
  }
  const cats = (idx.categories || []).filter((k) => counts[k]);
  const chips = `<div class="chips" role="tablist">${[['', 'Sve', total], ...cats.map((k) => [k, k, counts[k]])]
    .map(([k, label, n]) => `<button data-cat="${esc(k)}" aria-pressed="${S.cat === k}">${esc(label)}<span>${n}</span></button>`)
    .join('')}</div>`;
  const today = new Date().toLocaleDateString('sr-Latn-RS', { weekday: 'long', day: 'numeric', month: 'long' });

  const tabs = (cls) => `<div class="${cls}" role="tablist">
        <button role="tab" data-tab="top" aria-selected="${S.tab === 'top'}">Najvažnije</button>
        <button role="tab" data-tab="new" aria-selected="${S.tab === 'new'}">Najnovije</button>
      </div>`;
  app.innerHTML = `<div class="ptr" aria-hidden="true">${I.refresh}</div>
    <div class="mini-bar"><div class="mb-in">
      <button class="mb-title" data-act="to-top" aria-label="Na vrh">${esc(idx.title || 'Vesti')}${S.cat ? `<span>${esc(S.cat)}</span>` : ''}</button>
      ${tabs('mb-tabs')}
      <a class="icon-btn" href="#/search" aria-label="Pretraga">${I.search}</a></div></div>
    <header class="home-head">
      <div class="hh-row">
        <div class="t"><div class="date">${esc(today.charAt(0).toUpperCase() + today.slice(1))}</div>
          <h1>${esc(idx.title || 'Vesti')}</h1></div>
        <div class="actions"><a class="icon-btn" href="#/search" aria-label="Pretraga">${I.search}</a>
          <a class="icon-btn" href="#/saved" aria-label="Sačuvano">${I.bookmark}</a>
          <a class="icon-btn" href="#/settings" aria-label="Podešavanja">${I.gear}</a></div>
      </div>
      <button class="sub" data-act="refresh" aria-label="Osveži vesti">${I.refresh}<span>Ažurirano ${ago(idx.generated)} · ${unread} nepročitanih</span></button>
    </header>
    <main class="wrap">
      ${inAppHint()}
      ${store.get('seenVersion') && store.get('seenVersion') !== APP_VERSION ? `<a class="update-note" href="#/changelog"><span class="cl-k new">Novo</span><span><b>Ažurirano na ${APP_VERSION}</b> · Šta je novo</span><button class="x" data-act="seen-version" aria-label="Zatvori">×</button></a>` : ''}
      ${!isInAppBrowser() && canOfferInstall() && !store.get('installDismissed') ? `<div class="install-banner">${I.install}
        <div class="grow"><b>Instaliraj Vesti</b><span>Kao prava aplikacija, bez pregledača</span></div>
        <button class="pill-btn" data-act="install">Instaliraj</button><button class="x" data-act="install-dismiss" aria-label="Zatvori">×</button></div>` : ''}
      ${tabs('seg-tabs')}
      ${chips}
      ${S.tab === 'top' && !S.cat ? topTiles() : ''}
      <div class="list-tools"><span>${list.length} vesti</span><button class="link-btn" data-act="allread">Označi sve kao pročitano</button></div>
      ${shown.length ? `<ul class="list">${cards}</ul>` : `<p class="empty">${S.prefs.readMode === 'hide' ? 'Sve vesti su pročitane. Nove stižu svakih 30 minuta.' : 'Nema vesti za prikaz.'}</p>`}
      ${list.length > S.limit ? `<button class="more" data-act="more">Prikaži još (${list.length - S.limit})</button>` : ''}
      <p class="foot">${Object.keys(idx.items).length} članaka iz ${idx.sources.length} izvora, spojeno u ${idx.clusters.length} vesti</p>
    </main>`;
  hideSplash();
  requestAnimationFrame(() => {
    window.scrollTo(0, S.listScroll);
    const card = S.lastStory && S.lastStory !== S.leftFrom && document.querySelector(`.card[data-id="${S.lastStory}"]`);
    if (card) card.scrollIntoView({ block: 'center' }); // swiped to another story: show that one
    else if (S.listAnchor) {
      // Put the opened card exactly where it was on screen, whatever changed above it.
      const a = document.querySelector(`.card[data-id="${S.listAnchor.id}"]`);
      if (a) window.scrollBy(0, a.getBoundingClientRect().top - S.listAnchor.top);
    }
    S.listAnchor = null;
    S.leftFrom = S.lastStory = null;
    // Center the selected chip by scrolling only the chip row (scrollIntoView would also move the page).
    const chip = document.querySelector('.chips [aria-pressed="true"]');
    if (chip) {
      const row = chip.parentElement;
      row.scrollLeft += chip.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - chip.offsetWidth) / 2;
    }
  });
}

// "Tok priče": the steps of a developing story, oldest first.
function timelineBlock(cluster) {
  const steps = threadSteps(cluster?.th);
  if (steps.length < 2) return '';
  const rows = steps
    .slice()
    .reverse() // newest step first
    .map((c) => {
      const items = c.it.filter(visible);
      const rep = items.includes(c.r) ? c.r : items[0];
      const o = S.index.items[rep];
      const here = c.id === cluster.id;
      const inner = `<span class="tl-dot"></span><div class="tl-body"><div class="tl-when">${ago(c.l)}${here ? ' · <b>čitaš</b>' : ''}</div><div class="tl-t">${esc(lat(o.t))}</div></div>`;
      return here ? `<div class="tl-row here">${inner}</div>` : `<a class="tl-row" href="#/a/${rep}/${c.id}">${inner}</a>`;
    })
    .join('');
  const isNewest = steps[steps.length - 1].id === cluster.id;
  return `<details class="timeline"${S.prefs.timelineOpen !== false ? ' open' : ''}>
    <summary>${I.thread}<span>Tok priče</span><span class="cmp-n">${steps.length} koraka${isNewest ? '' : ' · ima novijih'}</span><span class="chev">▾</span></summary>
    <div class="tl-list">${rows}</div></details>`;
}

// "Kako ko piše": every outlet's headline for the same story, collapsed under the title.
function compareBlock(cluster, currentId) {
  const ids = cluster.it.filter(visible).sort((a, b) => S.index.items[b].p - S.index.items[a].p); // newest first
  const rows = ids
    .map((id) => {
      const o = S.index.items[id];
      const os = srcById(o.s);
      const here = id === currentId;
      const first = summarize(o.l, 140);
      const inner = `<div class="meta"><span class="src" style="--c:${esc(os.color)}">${esc(os.name)}</span><span>${ago(o.p)}</span>${here ? '<span class="here">čitaš</span>' : ''}</div>
        <div class="t">${esc(lat(o.t))}</div>${first ? `<div class="l">${esc(lat(first))}</div>` : ''}`;
      return here ? `<div class="cmp-row here">${inner}</div>` : `<a class="cmp-row" href="#/a/${id}/${cluster.id}">${inner}</a>`;
    })
    .join('');
  return `<details class="compare"${S.prefs.compareOpen ? ' open' : ''}>
    <summary><span class="stack"><span class="dots">${ids.slice(0, 5).map((id) => `<i style="--c:${esc(srcById(S.index.items[id].s).color || 'var(--faint)')}"></i>`).join('')}</span>Kako ko piše</span>
      <span class="cmp-n">${ids.length} izvora</span><span class="chev">▾</span></summary>
    <div class="cmp-list">${rows}</div></details>`;
}

async function renderArticle(itemId, clusterId) {
  const idx = S.index;
  const it = idx.items[itemId] || savedAsItem(itemId); // saved stories outlive the 3-day index
  if (!it) return (location.hash = '#/');
  const src = it._src || srcById(it.s);
  const saved = savedAll()[itemId];
  S.cur = { id: itemId, article: null };
  const cluster = idx.clusters.find((c) => c.id === clusterId) || idx.clusters.find((c) => c.it.includes(itemId));
  if (cluster) {
    S.read[cluster.id] = Math.max(Date.now(), cluster.l);
    store.set('read', S.read);
  }
  const others = (cluster?.it || []).filter((id) => id !== itemId && visible(id));
  S.lastStory = cluster?.id || null;
  if (cluster) (S.keep ||= new Set()).add(cluster.id);
  const order = storyOrder();
  const pos = order.findIndex((c) => c.id === (S.ctx === 'saved' ? clusterId : cluster?.id));
  const prev = pos > 0 ? order[pos - 1] : null;
  const next = pos >= 0 && pos < order.length - 1 ? order[pos + 1] : null;
  const navCard = (c, dir) => {
    if (!c) return '<span></span>';
    const o = idx.items[c.rep] || savedAsItem(c.rep);
    return `<a class="nav-card ${dir}" href="#/a/${c.rep}/${c.id}" data-go="${dir === 'prev' ? -1 : 1}">
      <span class="nav-dir">${dir === 'prev' ? '← Prethodna' : 'Sledeća →'}</span><span class="nav-t">${esc(lat(o.t))}</span></a>`;
  };
  const slide = S.slide;
  S.slide = null;
  const steps = threadSteps(cluster?.th);

  app.innerHTML =
    bar(
      `<a class="icon-btn" href="#/" data-act="back" aria-label="Nazad">${I.back}</a>
       <span class="crumb" data-idle="${pos >= 0 ? `${pos + 1} / ${order.length}` : ''}">${pos >= 0 ? `${pos + 1} / ${order.length}` : ''}</span>`,
      `<button class="icon-btn aa" data-act="reader-opts" aria-label="Prikaz teksta">Aa</button>
       <button class="icon-btn" data-act="share-article" aria-label="Podeli">${I.share}</button>`,
    ) +
    `<main class="wrap"><article class="reader${slide ? ' slide-' + slide : ''}">
      <div class="kicker"><span class="src" style="--c:${esc(src.color)}">${esc(src.name)}</span><span>${ago(it.p)}</span>
        ${it.w ? `<span>${Math.max(1, Math.round(it.w / 220))} min čitanja</span>` : ''}<span class="byline"></span></div>
      <h1>${esc(lat(it.t))}</h1>
      <div class="hero-slot"></div>
      <div class="actions-row">
        ${Voice.supported ? `<button class="act" data-act="listen">${I.headphones}<span>Slušaj</span></button>` : ''}
        <button class="act${saved ? ' on' : ''}" data-act="save">${saved ? I.bookmarkOn : I.bookmark}<span>${saved ? 'Sačuvano' : 'Sačuvaj'}</span></button>
        ${steps.length > 1 ? `<button class="act jump" data-act="jump" data-to="timeline">${I.thread}<span>Tok priče · ${steps.length}</span></button>` : ''}
        ${others.length ? `<button class="act jump" data-act="jump" data-to="compare"><span class="dots">${[it.s, ...others.map((id) => idx.items[id].s)].filter((v, i, a) => a.indexOf(v) === i).slice(0, 4).map((sid) => `<i style="--c:${esc(srcById(sid).color || 'var(--faint)')}"></i>`).join('')}</span><span>Kako ko piše</span></button>` : ''}
      </div>
      <div class="content">${it.x ? '<p class="notice">Učitavam…</p>' : ''}</div>
      ${timelineBlock(cluster)}
      ${others.length ? compareBlock(cluster, itemId) : ''}
      ${prev || next ? `<nav class="story-nav">${navCard(prev, 'prev')}${navCard(next, 'next')}</nav>
        <p class="swipe-hint">Prevuci levo ili desno za sledeću vest</p>` : ''}
    </article></main>`;
  window.scrollTo(0, 0);

  const box = $('.content');
  const slot = $('.hero-slot');
  const heroTag = (src) => `<img class="hero" src="${esc(src)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">`;
  const fallback = (why) => {
    slot.innerHTML = bigImg(it) ? heroTag(bigImg(it)) : '';
    box.innerHTML = `${it.l ? `<div class="body"><p>${esc(lat(it.l))}</p></div>` : ''}
      <p class="notice">${why}</p>
      <a class="cta" href="${esc(it.u)}" target="_blank" rel="noopener noreferrer">Otvori na sajtu ${I.ext}</a>`;
  };
  if (!it.x) return fallback('Pun tekst ovog članka nije dostupan (plaćeni sadržaj, video ili sajt blokira preuzimanje).');
  try {
    const a = saved?.html ? { html: saved.html, byline: saved.byline, image: saved.image } : await decrypt(await getBin(`data/a/${itemId}.bin`));
    if (location.hash.split('/')[2] !== itemId) return; // user navigated away
    S.cur = { id: itemId, article: a };
    const body = document.createElement('div');
    body.className = 'body';
    body.innerHTML = a.html;
    for (const img of body.querySelectorAll('img')) {
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => (img.closest('figure') || img).remove();
    }
    for (const l of body.querySelectorAll('a')) {
      l.target = '_blank';
      l.rel = 'noopener noreferrer';
    }
    latinizeNode(body);
    // Lead image: skip it when the article already opens with a picture or contains the same one.
    const hero = a.image || bigImg(it);
    // Any picture before the first real paragraph means the article brings its own lead image.
    let first = null;
    for (const el of body.children) {
      if (el.tagName === 'IMG' || el.querySelector('img')) {
        first = el;
        break;
      }
      if (el.textContent.trim().length > 80) break;
    }
    const opensWithImage = !!first;
    const contains = hero && [...body.querySelectorAll('img')].some((im) => imgKey(im.getAttribute('src')) === imgKey(hero));
    // The picture always sits right under the headline: the article's own opening picture moves up there.
    const movable = first && (first.tagName === 'IMG' || first.tagName === 'FIGURE' || first.textContent.trim().length < 80);
    slot.innerHTML = hero && !opensWithImage && !contains ? heroTag(hero) : '';
    if (movable) {
      first.classList.add('hero-media');
      slot.appendChild(first);
    } else if (opensWithImage) first.classList.add('first-media');
    box.innerHTML = '';
    box.appendChild(body);
    box.insertAdjacentHTML('beforeend', `<a class="cta" href="${esc(it.u)}" target="_blank" rel="noopener noreferrer">Otvori original na ${esc(src.name)} ${I.ext}</a>`);
    if (a.byline) $('.byline').textContent = lat(a.byline);
  } catch (e) {
    fallback(navigator.onLine ? 'Članak nije moguće učitati.' : 'Niste na mreži, a ovaj članak nije sačuvan.');
  }
}

function voiceSettings() {
  const seg = (name, val, opts) =>
    `<div class="seg">${opts.map(([v, l]) => `<button data-pref="${name}" data-val="${v}" aria-pressed="${val === v}">${l}</button>`).join('')}</div>`;
  const local = Voice.localVoices();
  const cur = Voice.pick();
  const opts = (local.length ? local : Voice.voices())
    .map((v) => `<option value="${esc(v.voiceURI)}"${cur && v.voiceURI === cur.voiceURI ? ' selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`)
    .join('');
  return `<div class="panel-label">Čitanje naglas</div>
    <section class="panel">
      <div class="row"><div class="grow">Glas${local.length ? '' : '<div class="hint warn">Na telefonu nema srpskog glasa. Android: Podešavanja → Pristupačnost → Pretvaranje teksta u govor → Google → instaliraj srpski.</div>'}</div>
        <select class="sel" data-act="voice">${opts || '<option>Nema glasova</option>'}</select></div>
      <div class="row"><div class="grow">Brzina<div class="hint">${(S.prefs.rate || 1).toFixed(1)}×</div></div>
        <input type="range" min="0.7" max="1.6" step="0.1" value="${S.prefs.rate || 1}" data-act="rate"></div>
      <button class="row" data-act="voice-test"><div class="grow">Probaj glas</div>${I.play}</button>
    </section>`;
}

/* ---------- push notifications (2.9, owner mode only for now) ---------- */
// The device subscribes with the browser's push service; the subscription goes, encrypted with the content
// key, to the push-sub workflow (same dispatch token as refresh). The build sends the notifications.
const Push = {
  supported: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  prefs() {
    return store.get('push') || { morning: false, breaking: false };
  },
  deviceId() {
    let id = store.get('pushId');
    if (!id) store.set('pushId', (id = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()));
    return id;
  },
  async seal(obj) {
    const c = store.get('key');
    const k = await crypto.subtle.importKey('raw', b64.dec(c.k), 'AES-GCM', false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(obj))));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv);
    out.set(ct, 12);
    return { s: c.salt, i: c.iter, d: b64.enc(out) };
  },
  async send(obj) {
    const idx = S.index;
    if (!idx?.dispatch || !idx.repo) throw new Error('osvežavanje sa servera nije podešeno');
    const r = await fetch(`https://api.github.com/repos/${idx.repo}/actions/workflows/push-sub.yml/dispatches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${idx.dispatch}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'main', inputs: { data: JSON.stringify(await this.seal(obj)) } }),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
  },
  async subscription(create) {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    const want = S.index?.vapid;
    // A subscription made with a different server key can't receive our pushes: replace it.
    if (sub && want && sub.options?.applicationServerKey) {
      const have = btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      if (have !== want) {
        await sub.unsubscribe();
        sub = null;
        this.reason = 'key';
      }
    }
    if (!sub && create) {
      if (!want) throw new Error('server još nema ključ za obaveštenja');
      const raw = Uint8Array.from(atob(want.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (want.length % 4)) % 4)), (ch) => ch.charCodeAt(0));
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
    }
    return sub;
  },
  // Turn one kind on or off. Returns a message for the toast. Calls run one after another, so quick
  // successive toggles each send the complete, current state (2.9.1: a second toggle used to read stale prefs).
  set(kind, on, test = false) {
    const run = () => this._set(kind, on, test);
    this.queue = (this.queue || Promise.resolve()).then(run, run);
    return this.queue;
  },
  async _set(kind, on, test) {
    const p = test ? { ...this.prefs() } : { ...this.prefs(), [kind]: on };
    if (on || test) {
      if (Notification.permission === 'denied') throw new Error('obaveštenja su blokirana u podešavanjima telefona za ovu aplikaciju');
      if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') throw new Error('dozvola za obaveštenja nije data');
    }
    const any = p.morning || p.breaking;
    const sub = await this.subscription(any || test);
    if (!any && !test) {
      await this.send({ id: this.deviceId(), remove: true });
      await sub?.unsubscribe();
    } else {
      const j = sub.toJSON();
      await this.send({ id: this.deviceId(), endpoint: j.endpoint, keys: j.keys, morning: p.morning, breaking: p.breaking, since: p.since || Date.now(), test });
      p.endpoint = j.endpoint;
      p.since ||= Date.now();
    }
    store.set('push', p);
    this.saveContext(p);
    if (!test) track(`push-${kind}-${on ? 'on' : 'off'}`);
    return test ? 'Probno obaveštenje stiže za oko minut.' : on ? 'Uključeno. Podešavanje se snima za oko minut.' : 'Isključeno.';
  },
  // On start and when the app comes back to the foreground: if the browser replaced the subscription
  // (or the server key changed), register the new one. 2026-12-14: the endpoint stored at 23:18 was already
  // gone (FCM 404/410) at 06:35, and the app re-registered a new one when opened at 08:17.
  async resync() {
    const p = this.prefs();
    if (!this.supported || !(p.morning || p.breaking) || Notification.permission !== 'granted' || this.syncing) return;
    this.syncing = true;
    try {
      this.reason = '';
      const sub = await this.subscription(true);
      const j = sub.toJSON();
      if (j.endpoint === p.endpoint) return this.saveContext(p);
      const reason = this.reason || (p.endpoint ? 'endpoint' : 'new');
      await this.send({ id: this.deviceId(), endpoint: j.endpoint, keys: j.keys, morning: p.morning, breaking: p.breaking, since: p.since, reason });
      store.set('push', { ...p, endpoint: j.endpoint });
      this.saveContext({ ...p, endpoint: j.endpoint });
      track(`push-resync-${reason}`);
    } catch (e) {
      console.warn('push resync', e);
    } finally {
      this.syncing = false;
    }
  },
  // What the service worker needs to re-register on its own when the browser rotates the subscription
  // (pushsubscriptionchange), without waiting for the app to be opened. Same data the app already keeps.
  async saveContext(p = this.prefs()) {
    try {
      const c = await caches.open('vesti-push');
      if (!(p.morning || p.breaking) || !S.index?.dispatch) return c.delete('ctx');
      const k = store.get('key');
      await c.put('ctx', new Response(JSON.stringify({ repo: S.index.repo, dispatch: S.index.dispatch, vapid: S.index.vapid, k: k.k, s: k.salt, i: k.iter, id: this.deviceId(), morning: p.morning, breaking: p.breaking, since: p.since })));
    } catch {}
  },
};

function pushSettings() {
  const p = Push.prefs();
  const perm = Push.supported ? Notification.permission : 'unsupported';
  const sw = (act, on) => `<input type="checkbox" class="switch" data-act="${act}" ${on ? 'checked' : ''} ${perm === 'unsupported' ? 'disabled' : ''}>`;
  const status =
    perm === 'unsupported' ? 'Ovaj pregledač ne podržava obaveštenja. Instaliraj aplikaciju preko Chrome-a.'
    : perm === 'denied' ? 'Obaveštenja su blokirana. Uključi ih u podešavanjima telefona: Aplikacije › Vesti › Obaveštenja.'
    : '';
  return `<p class="page-sub">Probna verzija, vidljiva samo u vlasničkom režimu. Podešavanje važi samo za ovaj uređaj.</p>
    ${status ? `<p class="page-sub"><b>${status}</b></p>` : ''}
    <section class="panel">
      <div class="row"><div class="grow">Jutarnji pregled<div class="hint">Jednom dnevno, kad je Jutarnja doza spremna (oko 6:35), sa tri glavne teme. Ako je nema, u 7:45 stiže Pregled dana.</div></div>${sw('push-morning', p.morning)}</div>
      <div class="row"><div class="grow">Važne vesti<div class="hint">Kad o novom događaju za manje od 3 sata piše 6 ili više medija. Najviše 3 dnevno, ne između 23 i 7 h, bez sporta i zabave.</div></div>${sw('push-breaking', p.breaking)}</div>
    </section>
    <section class="panel"><button class="row" data-act="push-test" ${perm === 'unsupported' ? 'disabled' : ''}><div class="grow">Pošalji probno obaveštenje<div class="hint">Stiže za oko minut, sa servera, kao prava obaveštenja</div></div></button></section>`;
}

/* ---------- changelog ---------- */
async function renderChangelog() {
  store.set('seenVersion', APP_VERSION);
  app.innerHTML =
    bar(`<a class="icon-btn" href="#/settings" aria-label="Nazad">${I.back}</a><span class="crumb"></span>`) +
    `<main class="wrap"><h1 class="page-title">Šta je novo</h1><div id="cl"><p class="empty">Učitavam…</p></div></main>`;
  hideSplash();
  let log = [];
  try {
    log = await (await fetch('changelog.json', { cache: 'no-cache' })).json();
  } catch {
    $('#cl').innerHTML = '<p class="empty">Spisak promena trenutno nije dostupan.</p>';
    return;
  }
  const kind = { Novo: 'new', Promena: 'chg', Ispravka: 'fix' };
  $('#cl').innerHTML = log
    .map((r) => `<section class="panel cl-ver"><div class="cl-head"><span class="cl-v">${esc(r.v)}</span>
        <div><b>${esc(r.title)}</b><span>${esc(r.date)}${r.v === APP_VERSION ? ' · instalirano' : ''}</span></div></div>
      <ul>${r.items.map(([k, t]) => `<li><span class="cl-k ${kind[k] || ''}">${esc(k)}</span>${esc(t)}</li>`).join('')}</ul></section>`)
    .join('');
}

// Settings: a short main page with sub-pages (#/settings/izgled, lista, glas, izvori, o).
// GitHub-only tools (add a source, run a build) show only on the owner's device: tap the
// app icon under O aplikaciji seven times to switch owner mode on or off.
function renderSettings() {
  const idx = S.index;
  const repo = idx.repo;
  const sub = (location.hash.split('/')[2] || '').trim();
  const owner = !!store.get('owner');
  const seg = (name, val, opts) =>
    `<div class="seg">${opts.map(([v, l]) => `<button data-pref="${name}" data-val="${v}" aria-pressed="${val === v}">${l}</button>`).join('')}</div>`;
  const sw = (act, on) => `<input type="checkbox" class="switch" data-act="${act}" ${on ? 'checked' : ''}>`;
  const statusOf = (s) => {
    if (s.mode === 'failed') return ['bad', `Ne radi: ${s.error || 'nepoznata greška'}`];
    if (s.mode === 'rss') return ['ok', `RSS · ${s.count} članaka`];
    if (s.mode === 'scrape') return ['warn', `Bez RSS-a, naslovi sa naslovne strane · ${s.count}`];
    return ['warn', `RSS pronađen automatski · ${s.count} članaka`];
  };
  const page = (title, body, back = '#/settings') => {
    app.innerHTML =
      bar(`<a class="icon-btn" href="${back}" aria-label="Nazad">${I.back}</a><span class="crumb"></span>`) +
      `<main class="wrap settings"><h1 class="page-title">${title}</h1>${body}</main>`;
    hideSplash();
  };
  const link = (to, label, hint) => `<a class="row" href="#/settings/${to}"><div class="grow">${label}${hint ? `<div class="hint">${hint}</div>` : ''}</div><span class="go">›</span></a>`;
  const themeName = { auto: 'Auto', light: 'Svetla', dark: 'Tamna' }[S.prefs.theme] || 'Auto';
  const on = idx.sources.filter((s) => !S.hidden.has(s.id)).length;

  if (sub === 'izgled')
    return page('Izgled', `<section class="panel">
        <div class="row"><div class="grow">Tema</div>${seg('theme', S.prefs.theme, [['auto', 'Auto'], ['light', 'Svetla'], ['dark', 'Tamna']])}</div>
        <div class="row"><div class="grow">Font za čitanje</div>${seg('readfont', S.prefs.readfont || 'sans', [['sans', 'Moderan'], ['serif', 'Klasičan']])}</div>
        <div class="row"><div class="grow">Veličina teksta<div class="hint">${S.prefs.size}px</div></div>
          <input type="range" min="15" max="24" step="1" value="${S.prefs.size}" data-act="size"></div>
        <div class="row"><div class="grow">Sve latinicom<div class="hint">Ćirilične naslove i tekstove prikazuje latinicom</div></div>${sw('latin', S.prefs.latin)}</div>
        <div class="row"><div class="grow">Slike u listi<div class="hint">Isključi za manju potrošnju podataka</div></div>${sw('thumbs', S.prefs.thumbs !== false)}</div>
      </section>`);
  if (sub === 'lista')
    return page('Lista vesti', `<section class="panel">
        <div class="row"><div class="grow">Pročitane vesti<div class="hint">Zatamni ih ili ih potpuno skloni iz liste</div></div>${seg('readMode', S.prefs.readMode === 'hide' ? 'hide' : 'dim', [['dim', 'Zatamni'], ['hide', 'Sakrij']])}</div>
        <div class="row"><div class="grow">Spoji razvoj priče<div class="hint">Nastavak iste priče (npr. hapšenje pa pritvor) prikazuje se kao jedna vest sa tokom priče</div></div>${sw('threads', S.prefs.threads !== false)}</div>
        <div class="row"><div class="grow">Zabava i zdravlje<div class="hint">Estrada, rijaliti, horoskop i zdravlje, kao kategorije Zabava i Zdravlje</div></div>${sw('fun', S.prefs.fun)}</div>
        <div class="row"><div class="grow">Sponzorisani tekstovi<div class="hint">PR članci i akcije koje mediji objavljuju kao vesti (kategorija Promo)</div></div>${sw('promo', S.prefs.promo)}</div>
      </section>`);
  if (sub === 'obavestenja' && owner) return page('Obaveštenja', pushSettings());
  if (sub === 'glas' && Voice.supported) return page('Čitanje naglas', voiceSettings().replace(/^<div class="panel-label">[^<]*<\/div>/, ''));
  if (sub === 'izvori') {
    const addSource = owner ? `<div class="panel-label">Dodaj izvor</div>
      <section class="panel">
        <label class="field"><span>Naziv</span><input id="ns-name" placeholder="npr. RTS" autocomplete="off"></label>
        <label class="field"><span>Adresa sajta</span><input id="ns-home" type="url" inputmode="url" placeholder="https://www.rts.rs/" autocomplete="off"></label>
        <label class="field"><span>RSS adresa (nije obavezno)</span><input id="ns-feed" type="url" inputmode="url" placeholder="Pronalazi se automatski" autocomplete="off"></label>
        <a class="primary" id="ns-go" target="_blank" rel="noopener" aria-disabled="true" href="#">Dodaj preko GitHuba</a>
        <p class="row hint" style="border:0;min-height:0;padding:0 0 14px">${repo
          ? 'Otvara GitHub sa pripremljenim fajlom. Potvrdi sa Commit changes. Izvor se pojavljuje posle sledećeg ažuriranja.'
          : 'Dostupno kada aplikacija radi sa GitHub Pages.'}</p>
      </section>
      ${repo ? `<section class="panel"><a class="row" href="https://github.com/${esc(repo)}/tree/main/sources" target="_blank" rel="noopener"><div class="grow">Uredi ili ukloni izvore<div class="hint">Fajlovi u folderu sources na GitHubu</div></div>${I.ext}</a>
        <a class="row" href="https://github.com/${esc(repo)}/actions/workflows/update.yml" target="_blank" rel="noopener"><div class="grow">Pokreni prikupljanje<div class="hint">Run workflow na GitHub Actions</div></div>${I.ext}</a></section>` : ''}` : '';
    page('Izvori', `<p class="page-sub">Isključeni izvori se skrivaju samo na ovom uređaju.</p>
      <section class="panel">
        ${idx.sources.map((s) => {
          const [cls, txt] = statusOf(s);
          return `<div class="row"><span class="status ${cls}"></span>
            <div class="grow"><strong>${esc(s.name)}</strong><div class="hint">${esc(txt)}</div></div>
            <input type="checkbox" class="switch" data-src="${esc(s.id)}" aria-label="Prikaži ${esc(s.name)}" ${S.hidden.has(s.id) ? '' : 'checked'}></div>`;
        }).join('')}
      </section>${addSource}`);
    if (owner) wireAddSource(repo);
    return;
  }
  if (sub === 'o')
    return page('O aplikaciji', `<section class="panel about">
        <div class="about-head" data-act="owner-tap"><img src="icon.svg" alt="" width="52" height="52">
          <div><b>Pametniji čitač vesti</b><span>Verzija ${APP_VERSION}${APP_BUILD.startsWith('__') ? '' : ` · ${esc(APP_BUILD)}`}</span></div></div>
        <p>Vesti iz ${idx.sources.length} srpskih medija na jednom mestu, bez reklama i bez ponavljanja. Za par minuta znaš šta je važno danas.</p>
        <h3 class="about-h">Zašto je pametniji</h3>
        <ul class="benefits">
          <li><b>Bez reklama i iskačućih prozora.</b> Samo tekst i fotografije, bez kolačića i bez „pročitajte još“. Zabava, zdravlje i sponzorisani tekstovi su isključeni dok ih sam ne uključiš.</li>
          <li><b>Svaka vest samo jednom.</b> Kada više medija piše o istom događaju, priče se spajaju u jednu karticu. Lista je skoro duplo kraća.</li>
          <li><b>Svi važni mediji na jednom mestu.</b> Od dnevnih portala do istraživačkih redakcija, bez skakanja po sajtovima.</li>
          <li><b>Pregled dana.</b> Dvadeset najvažnijih vesti iz poslednja 24 sata, sa po dve rečenice, za nekoliko minuta čitanja.</li>
          <li><b>Kako ko piše.</b> Uporedi naslove različitih medija o istom događaju i sam proceni.</li>
          <li><b>Tok priče.</b> Kada se priča razvija (hapšenje, pa pritvor, pa optužnica), vidiš samo najnoviji korak, a ceo tok je u članku.</li>
          <li><b>Pretraga.</b> Nađi bilo koju vest za sekund, latinicom ili ćirilicom, sa kvačicama ili bez.</li>
          <li><b>Najvažnije prvo.</b> Vesti koje prenosi najviše medija su na vrhu, a kategorije čuvaju vreme kad tražiš samo jednu temu.</li>
          <li><b>Brzo i štedljivo.</b> Učitava samo tekst, a pročitane vesti rade i bez interneta.</li>
          <li><b>Lako deljenje.</b> Pošalji kratak opis i link na ceo tekst preko Vibera, WhatsAppa, e-pošte ili LinkedIna.</li>
          <li><b>Privatno.</b> Bez naloga i bez praćenja. Beleži se samo anonimni broj otvaranja aplikacije.</li>
        </ul>
        <h3 class="about-h">Kako se koristi</h3>
        <ul>
          <li><b>Najvažnije</b> i <b>Najnovije</b> menjaju redosled, a <b>kategorije</b> ispod njih filtriraju po temi.</li>
          <li>Oznaka <span class="stack-ex"><i></i><i></i><i></i></span> <b>N1 +2</b> znači da vest prenose još dva medija. Dodirni <b>Kako ko piše</b> u članku da vidiš sve verzije.</li>
          <li>U članku <b>prevuci levo ili desno</b> za sledeću ili prethodnu vest. Pročitana priča je pročitana u svim izvorima.</li>
          <li>Oznaka <b>Razvoj priče · 3</b> znači da je to treći korak iste priče. Prethodni koraci su u članku, pod <b>Tok priče</b>.</li>
          <li><b>Lupa</b> na početnom ekranu otvara pretragu.</li>
          <li><b>Jutarnja doza</b> je svakog jutra oko 7 h spremljen pregled najvažnijih vesti, za slušanje na putu. Tekst piše veštačka inteligencija na osnovu više izvora, a čita ga sintetički glas, pa se ponekad može potkrasti greška. Radi i sa zaključanim ekranom.</li>
          <li><b>Slušaj</b> u članku čita taj tekst glasom telefona.</li>
          <li><b>Sačuvaj</b> čuva vest za kasnije, i bez interneta. Sve sačuvano je pod ikonicom zastavice na početnom ekranu.</li>
          <li><b>Aa</b> u članku menja veličinu slova, font, pismo i temu, i otvara original na sajtu izvora. <b>⤴</b> deli vest.</li>
          <li><b>Povuci listu nadole</b> ili dodirni „Ažurirano…“ za najnovije vesti. Ako su starije od 5 minuta, pokreće se novo prikupljanje (oko 2 minuta). Pogrešno „Označi sve kao pročitano“ poništavaš sa <b>Vrati</b>.</li>
        <li><b>Brzo pokretanje:</b> zadrži prst na ikonici aplikacije na početnom ekranu telefona i izaberi <b>Jutarnja doza</b>.</li>
        </ul>
        <h3 class="about-h">Autori</h3>
        <p>Aplikaciju je osmislio <b>Aleksandar Cvetković</b>, a napravili su je zajedno on i <b>Claude</b>, AI asistent kompanije Anthropic. Za sebe, porodicu i prijatelje. Predlozi i primedbe su dobrodošli.</p>
        <p class="hint">Tekstovi i fotografije pripadaju izdavačima. Aplikacija je namenjena ličnoj upotrebi i uvek vodi na originalni članak.</p>
      </section>
      <section class="panel"><button class="row" data-act="logout"><div class="grow">Zaboravi lozinku na ovom uređaju<div class="hint">Za ponovni ulaz trebaće ti lozinka ili link</div></div></button></section>`);

  page('Podešavanja', `<section class="panel">
        ${link('izgled', 'Izgled', `${themeName} · ${S.prefs.readfont === 'serif' ? 'Klasičan' : 'Moderan'} font · ${S.prefs.size}px${S.prefs.latin ? ' · latinica' : ''}`)}
        ${link('lista', 'Lista vesti', `Pročitane: ${S.prefs.readMode === 'hide' ? 'sakrivene' : 'zatamnjene'}${S.prefs.fun ? ' · zabava' : ''}${S.prefs.promo ? ' · sponzorisano' : ''}`)}
        ${Voice.supported ? link('glas', 'Čitanje naglas', `Glas telefona za pojedinačne članke · brzina ${(S.prefs.rate || 1).toFixed(1)}×`) : ''}
        ${link('izvori', 'Izvori', `${on} od ${idx.sources.length} uključeno`)}
        ${owner ? link('obavestenja', 'Obaveštenja', (() => { const p = Push.prefs(); return [p.morning && 'jutarnji pregled', p.breaking && 'važne vesti'].filter(Boolean).join(' · ') || 'Isključena · probna verzija'; })()) : ''}
      </section>
      <section class="panel">
        ${isStandalone() ? `<div class="row"><span class="status ok"></span><div class="grow">Aplikacija je instalirana</div></div>` : canOfferInstall()
          ? `<button class="row" data-act="install"><div class="grow">Instaliraj aplikaciju<div class="hint">Ikonica na početnom ekranu, otvara se bez pregledača</div></div>${I.install}</button>`
          : `<div class="row"><div class="grow">Instaliraj aplikaciju<div class="hint">U Chrome meniju ⋮ izaberi „Instaliraj aplikaciju“ ili „Dodaj na početni ekran“</div></div></div>`}
        <button class="row" data-act="share"><div class="grow">Pošalji link porodici i prijateljima<div class="hint">Link sadrži lozinku, pa se aplikacija otključava sama. Šalji ga samo ljudima kojima veruješ.</div></div>${I.share}</button>
      </section>
      <section class="panel">
        <a class="row" href="#/changelog"><div class="grow">Šta je novo<div class="hint">Verzija ${APP_VERSION}</div></div><span class="go">›</span></a>
        ${link('o', 'O aplikaciji i uputstvo', 'Šta aplikacija radi i kako se koristi')}
      </section>
      <p class="foot">Poslednje ažuriranje vesti: ${new Date(idx.generated).toLocaleString('sr-Latn-RS')}</p>`, '#/');
}

function wireAddSource(repo) {
  const name = $('#ns-name'), home = $('#ns-home'), feed = $('#ns-feed'), go = $('#ns-go');
  if (!name) return;
  const update = () => {
    let ok = false;
    try {
      ok = !!repo && name.value.trim() && /^https?:$/.test(new URL(home.value.trim()).protocol);
    } catch {}
    go.setAttribute('aria-disabled', String(!ok));
    if (!ok) return;
    const slug = name.value.trim().toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'dj')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'izvor';
    const json = { name: name.value.trim(), home: home.value.trim(), feeds: feed.value.trim() ? [feed.value.trim()] : [] };
    go.href = `https://github.com/${repo}/new/main/sources?filename=${encodeURIComponent(slug + '.json')}&value=${encodeURIComponent(JSON.stringify(json, null, 2) + '\n')}`;
  };
  [name, home, feed].forEach((el) => el.addEventListener('input', update));
}

function renderUnlock(err = '') {
  app.innerHTML = `<main class="unlock"><form class="box" id="unlock">
    <h1>Vesti</h1><p>Unesi lozinku ili nalepi link koji si dobio.</p>
    ${inAppHint()}
    <label class="field"><span>Lozinka ili link</span><input id="pass" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" required></label>
    <label class="show-pass"><input type="checkbox" id="showpass"> Prikaži</label>
    <div class="err">${esc(err)}</div>
    <button class="primary" type="submit">Otključaj</button></form></main>`;
  hideSplash();
  $('#showpass').addEventListener('change', (e) => ($('#pass').type = e.target.checked ? 'text' : 'password'));
  $('#unlock').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#unlock button');
    btn.textContent = 'Otključavam…';
    btn.disabled = true;
    let v = $('#pass').value.trim();
    const m = /#k=([^\s#]+)/.exec(v);
    S.fromLink = !!m;
    if (m) {
      try {
        v = decodeURIComponent(m[1]);
      } catch {}
    }
    await load(v);
  });
  $('#pass').focus();
}

/* ---------- refresh: ask GitHub for a fresh build ---------- */
async function refreshNow() {
  if (S.updating) return toast('Ažuriranje je već u toku…');
  const idx = S.index;
  const age = Date.now() - (idx?.generated || 0);
  const last = store.get('lastDispatch', 0);
  const mins = (ms) => Math.max(1, Math.round(ms / 60e3));
  // Say why no new build starts, instead of reloading silently (2.8.1: Alex saw nothing happen).
  const reloadWith = async (msg) => {
    await load();
    toast(msg);
  };
  if (!idx?.dispatch || !idx.repo) return reloadWith('Osvežavanje sa servera nije podešeno. Prikazane su poslednje objavljene vesti.');
  // Only start a build when the data is older than 5 min and this device hasn't asked in the last 10.
  if (age < 5 * 60e3) return reloadWith(`Vesti su sveže, prikupljene pre ${mins(age)} min.`);
  if (Date.now() - last < 10 * 60e3) return reloadWith(`Novo prikupljanje je traženo pre ${mins(Date.now() - last)} min. Sledeće je moguće za ${mins(10 * 60e3 - (Date.now() - last))} min.`);
  try {
    const r = await fetch(`https://api.github.com/repos/${idx.repo}/actions/workflows/update.yml/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idx.dispatch}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: 'main' }),
    });
    if (r.status === 401 || r.status === 403) {
      track('refresh-denied');
      return reloadWith(`Token za ažuriranje ne važi (HTTP ${r.status}). Prikazane su poslednje vesti.`);
    }
    if (!r.ok) throw new Error('HTTP ' + r.status);
  } catch (e) {
    // offline or GitHub unreachable: reload what's published, and say why
    track('refresh-failed');
    return reloadWith(navigator.onLine === false ? 'Nema interneta. Prikazane su sačuvane vesti.' : `Ne mogu da pokrenem prikupljanje (${e.message}). Prikazane su poslednje vesti.`);
  }
  store.set('lastDispatch', Date.now());
  track('refresh-dispatch');
  await waitForBuild(idx.generated);
}

async function waitForBuild(since) {
  S.updating = true;
  const btn = () => document.querySelector('[data-act="refresh"]');
  btn()?.classList.add('spin');
  const sub = document.querySelector('.home-head .sub span');
  if (sub) sub.textContent = 'Prikupljam najnovije vesti… (oko 2 min)';
  toast('Prikupljam najnovije vesti, oko 2 minuta');
  const started = Date.now();
  try {
    while (Date.now() - started < 6 * 60e3) {
      await new Promise((r) => setTimeout(r, 15000));
      try {
        const m = await (await fetch('data/meta.json', { cache: 'no-store' })).json();
        if (m.generated > since) {
          S.updating = false;
          await load();
          return toast('Vesti su ažurirane');
        }
      } catch {}
      btn()?.classList.add('spin'); // re-applied after re-renders
    }
    toast('Ažuriranje kasni. Proveri ponovo za par minuta.');
  } finally {
    S.updating = false;
    btn()?.classList.remove('spin');
  }
}

/* ---------- Jutarnja doza (spoken morning bulletin) ----------
   The build makes it on workday mornings or on request (scripts/bulletin.mjs): data/bulletin/<id>.bin holds the
   script and segment starts, <id>.audio.bin the MP3 (Google voice). meta.json carries its metadata. Played with a
   real <audio> element, so it keeps going with the screen locked and shows lock-screen / car controls. */
const Radio = {
  audio: null,
  data: null,
  url: null,
  id: null,
  seg: 0,

  info: () => S.meta?.bulletin || null,
  ready() {
    const b = this.info();
    return b && b.id ? b : null;
  },

  async load() {
    const b = this.ready();
    if (!b) throw new Error('Nema biltena');
    if (this.id !== b.id) {
      this.data = await decrypt(await getBin(`data/bulletin/${b.id}.bin`));
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = null;
      if (b.audio) {
        const raw = await decryptRaw(await getBin(`data/bulletin/${b.id}.audio.bin`));
        this.url = URL.createObjectURL(new Blob([raw], { type: 'audio/mpeg' }));
      }
      this.id = b.id;
    }
    return this.data;
  },

  async play() {
    if (this.audio && this.id === this.ready()?.id) return this.toggle();
    toast('Učitavam Jutarnju dozu…');
    let data;
    try {
      data = await this.load();
    } catch (e) {
      return toast('Jutarnja doza nije dostupna: ' + e.message);
    }
    Voice.stop();
    track('radio-play');
    if (!this.url) {
      // No recording (voice key missing): read the script with the phone's voice.
      const segs = data.segments.flatMap((sg, i) => Voice.chunks(sg.text, i, { label: sg.label }));
      return Voice.start(segs, 'Jutarnja doza');
    }
    this.stop();
    const a = new Audio(this.url);
    this.audio = a;
    const pos = store.get('radioPos');
    if (pos?.id === this.id && pos.t > 5) a.currentTime = pos.t - 3;
    a.addEventListener('timeupdate', () => this.tick());
    a.addEventListener('play', () => (this.bar(), this.refreshCard()));
    a.addEventListener('pause', () => (this.bar(), this.refreshCard()));
    a.addEventListener('ended', () => {
      store.set('radioPos', { id: this.id, t: 0 });
      this.stop();
      toast('Kraj Jutarnje doze');
    });
    this.session();
    try {
      await a.play();
    } catch (e) {
      if (e.name === 'NotAllowedError') {
        // Opened from the home-screen shortcut: the browser wants one touch before sound starts.
        toast('Dodirni ekran za početak Jutarnje doze');
        document.addEventListener('pointerdown', () => a.play().catch(() => {}), { once: true, capture: true });
      } else toast('Reprodukcija nije uspela: ' + e.message);
    }
    this.bar();
  },
  toggle() {
    if (!this.audio) return;
    this.audio.paused ? this.audio.play() : this.audio.pause();
  },
  stop() {
    if (!this.audio) return;
    this.audio.pause();
    this.audio = null;
    this.refreshCard();
    document.querySelector('.player.radio')?.remove();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none';
  },
  starts() {
    const d = this.audio?.duration || 0;
    return (this.data?.segments || []).map((sg) => (sg.start || 0) * d);
  },
  current() {
    const t = this.audio?.currentTime || 0;
    const st = this.starts();
    let i = 0;
    while (i + 1 < st.length && st[i + 1] <= t + 0.25) i++;
    return i;
  },
  skip(dir) {
    if (!this.audio) return;
    const st = this.starts();
    let i = this.current();
    // "Back" within the first 3 s of a story goes to the previous one, otherwise to this story's start.
    if (dir < 0 && this.audio.currentTime - st[i] > 3) i++;
    const to = Math.min(Math.max(i + dir, 0), st.length - 1);
    this.audio.currentTime = st[to] || 0;
    this.tick();
  },
  tick() {
    if (!this.audio) return;
    const i = this.current();
    const t = Math.floor(this.audio.currentTime);
    if (t % 5 === 0) store.set('radioPos', { id: this.id, t });
    if (i !== this.seg || !document.querySelector('.player.radio')) {
      this.seg = i;
      this.bar();
      this.session();
    }
    const el = document.querySelector('.player.radio .pl-time');
    if (el) el.textContent = `${fmtTime(this.audio.currentTime)} / ${fmtTime(this.audio.duration)}`;
  },
  label() {
    const sg = this.data?.segments?.[this.seg];
    const n = (this.data?.segments?.length || 2) - 2;
    if (!sg) return '';
    if (this.seg === 0 || this.seg > n) return lat(sg.label);
    return `${this.seg}/${n} · ${lat(sg.label)}`;
  },
  session() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    ms.metadata = new MediaMetadata({
      title: this.label() || 'Jutarnja doza',
      artist: 'Jutarnja doza · AI pregled vesti',
      album: 'Pametniji čitač vesti',
      artwork: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }],
    });
    ms.playbackState = this.audio && !this.audio.paused ? 'playing' : 'paused';
    const set = (k, fn) => {
      try {
        ms.setActionHandler(k, fn);
      } catch {}
    };
    set('play', () => this.audio?.play());
    set('pause', () => this.audio?.pause());
    set('stop', () => this.stop());
    set('previoustrack', () => this.skip(-1));
    set('nexttrack', () => this.skip(1));
    set('seekbackward', () => this.audio && (this.audio.currentTime -= 15));
    set('seekforward', () => this.audio && (this.audio.currentTime += 30));
  },
  bar() {
    if (!this.audio) return;
    let el = document.querySelector('.player.radio');
    if (!el) {
      document.querySelector('.player')?.remove();
      el = document.createElement('div');
      el.className = 'player radio';
      el.innerHTML = `<div class="pl-txt"><b>Jutarnja doza <span class="pl-time"></span></b><span></span></div>
        <button data-pl="prev" aria-label="Prethodna vest">${I.prev}</button>
        <button data-pl="toggle" class="pl-main" aria-label="Pauza"></button>
        <button data-pl="next" aria-label="Sledeća vest">${I.next}</button>
        <button data-pl="stop" aria-label="Zaustavi">×</button>`;
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pl]');
        if (!b) return;
        const a = b.dataset.pl;
        if (a === 'toggle') this.toggle();
        else if (a === 'stop') this.stop();
        else this.skip(a === 'next' ? 1 : -1);
      });
      document.body.appendChild(el);
    }
    el.querySelector('.pl-txt > span').textContent = this.label();
    el.querySelector('.pl-main').innerHTML = this.audio.paused ? I.play : I.pause;
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = this.audio.paused ? 'paused' : 'playing';
  },

  refreshCard() {
    const el = document.querySelector('.tile.dose');
    if (el) el.outerHTML = doseTile();
  },
  // On Wi-Fi/normal data, fetch today's recording in the background so it plays offline in the car.
  prefetch() {
    const b = this.ready();
    if (!b?.audio || navigator.connection?.saveData) return;
    fetch(`data/bulletin/${b.id}.audio.bin`).catch(() => {});
    fetch(`data/bulletin/${b.id}.bin`).catch(() => {});
  },
};

function fmtTime(sec) {
  if (!isFinite(sec)) return '';
  const m = Math.floor(sec / 60);
  return `${m}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}

// "Jutarnja doza": the spoken morning bulletin (made by the build every morning; see scripts/bulletin.mjs).
function doseTile() {
  const ready = Radio.ready();
  if (!ready) return `<div class="tile dose off"><span class="tl-play">${I.play}</span><span class="tl-txt"><b>Jutarnja doza</b><small>Stiže ujutru</small></span></div>`;
  const g = new Date(ready.generated);
  const when = dayKey() === ready.date ? g.toLocaleTimeString('sr-Latn-RS', { hour: '2-digit', minute: '2-digit' }) : g.toLocaleDateString('sr-Latn-RS', { weekday: 'short' });
  const playing = Radio.audio && !Radio.audio.paused;
  return `<button class="tile dose" data-act="radio-play" aria-label="${playing ? 'Pauza' : 'Pusti Jutarnju dozu'}">
    <span class="tl-play">${playing ? I.pause : I.play}</span>
    <span class="tl-txt"><b>Jutarnja doza</b><small>${when} · ${ready.minutes} min · AI pregled</small></span></button>`;
}

/* ---------- share one article ---------- */
async function shareArticle() {
  const [, , itemId] = (location.hash || '').split('/');
  const it = S.index?.items[itemId] || savedAsItem(itemId);
  if (!it) return;
  const src = (it._src || srcById(it.s)).name;
  // Prefer the opening paragraph of the article itself, else the feed lead.
  const firstP = [...document.querySelectorAll('.body p')].map((p) => p.textContent.trim()).find((t) => t.length > 60);
  const note = summarize(firstP || it.l, 240);
  const title = lat(it.t);
  const text = `${title} (${src})${note ? `\n\n${lat(note)}` : ''}`;
  track('share-article');
  if (navigator.share) {
    try {
      return await navigator.share({ title, text: `${text}\n\nCeo tekst:`, url: it.u });
    } catch (e) {
      if (e.name === 'AbortError' || e.name === 'InvalidStateError') return; // cancelled, or a share is already open
    }
  }
  const full = `${text}\n\nCeo tekst: ${it.u}`;
  const enc = encodeURIComponent;
  showSheet(`<h2>Podeli vest</h2>
    <div class="share-grid">
      <a href="https://wa.me/?text=${enc(full)}" target="_blank" rel="noopener">WhatsApp</a>
      <a href="viber://forward?text=${enc(full)}">Viber</a>
      <a href="mailto:?subject=${enc(title)}&body=${enc(full)}">E-mail</a>
      <a href="https://www.linkedin.com/sharing/share-offsite/?url=${enc(it.u)}" target="_blank" rel="noopener">LinkedIn</a>
    </div>
    <button class="share-copy" data-copy="${esc(full)}">Kopiraj tekst i link</button>`);
  document.querySelector('.share-copy').addEventListener('click', async (e) => {
    try {
      await navigator.clipboard.writeText(e.target.dataset.copy);
      toast('Kopirano');
    } catch {}
  });
}

/* ---------- read aloud (Web Speech API) ---------- */
// Text is queued as short segments: Chrome on Android cuts off long utterances, and short segments
// make skipping to the next paragraph or story instant. Segments carry a `group` (paragraph or story).
const ORD = ['Prva', 'Druga', 'Treća', 'Četvrta', 'Peta', 'Šesta', 'Sedma', 'Osma', 'Deveta', 'Deseta',
  'Jedanaesta', 'Dvanaesta', 'Trinaesta', 'Četrnaesta', 'Petnaesta', 'Šesnaesta', 'Sedamnaesta', 'Osamnaesta', 'Devetnaesta', 'Dvadeseta'];

const Voice = {
  q: [],
  i: 0,
  playing: false,
  token: 0,
  title: '',
  wake: null,
  supported: 'speechSynthesis' in window,

  voices() {
    return this.supported ? speechSynthesis.getVoices() : [];
  },
  // Serbian first, then the closest languages a Serbian listener understands.
  localVoices() {
    const rank = (v) => ['sr', 'hr', 'bs', 'sh', 'cnr', 'sl', 'mk'].indexOf(v.lang.toLowerCase().split(/[-_]/)[0]);
    return this.voices().filter((v) => rank(v) >= 0).sort((a, b) => rank(a) - rank(b) || (b.localService ? 1 : 0) - (a.localService ? 1 : 0));
  },
  pick() {
    const all = this.voices();
    return all.find((v) => v.voiceURI === S.prefs.voice) || this.localVoices()[0] || null;
  },

  chunks(text, group, extra = {}) {
    const t = lat(String(text || '')).replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
    if (!t) return [];
    const out = [];
    let cur = '';
    for (const s of t.split(/(?<=[.!?…:;])\s+/)) {
      if (cur && (cur + ' ' + s).length > 220) {
        out.push(cur);
        cur = s;
      } else cur = cur ? cur + ' ' + s : s;
    }
    if (cur) out.push(cur);
    return out.flatMap((c) => (c.length > 300 ? c.match(/.{1,240}(\s|$)/g) : [c])).map((text) => ({ text: text.trim(), group, ...extra }));
  },

  async start(segments, title) {
    if (!this.supported) return toast('Ovaj pregledač ne podržava čitanje naglas');
    if (title !== 'Jutarnja doza') Radio.stop();
    this.stop(true);
    this.q = segments;
    this.i = 0;
    this.title = title;
    this.playing = true;
    this.suspended = false;
    await this.lockScreenOn();
    this.bar();
    this.speak();
  },

  // Keep the screen on while listening. Android drops the lock whenever the app is hidden for a moment
  // (notification shade, app switch), so it is requested again every time the app comes back.
  async lockScreenOn() {
    if (this.wake && !this.wake.released) return;
    try {
      this.wake = await navigator.wakeLock?.request('screen');
      this.wake?.addEventListener('release', () => (this.wake = null));
    } catch {
      this.wake = null;
    }
  },

  speak() {
    if (!this.playing) return;
    if (this.i >= this.q.length) return this.stop();
    const seg = this.q[this.i];
    seg.onStart?.();
    const u = new SpeechSynthesisUtterance(seg.text);
    const v = this.pick();
    if (v) u.voice = v;
    u.lang = v?.lang || 'sr-RS';
    u.rate = S.prefs.rate || 1;
    const token = ++this.token;
    u.onend = () => {
      if (token !== this.token || !this.playing) return;
      this.i++;
      this.speak();
    };
    u.onerror = (e) => {
      // Errors while the phone is locked are the system cutting speech off, not a bad segment: don't skip.
      if (token !== this.token || e.error === 'interrupted' || e.error === 'canceled' || document.hidden || this.suspended) return;
      this.i++;
      this.speak();
    };
    speechSynthesis.speak(u);
    this.bar();
  },

  // Android Chrome's pause() is unreliable: pausing cancels and resuming restarts the current segment.
  toggle() {
    if (this.playing) {
      this.playing = false;
      this.token++;
      speechSynthesis.cancel();
    } else {
      this.playing = true;
      this.speak();
    }
    this.bar();
  },
  skip(dir) {
    const g = this.q[this.i]?.group;
    let j = this.i;
    if (dir > 0) while (j < this.q.length && this.q[j].group === g) j++;
    else {
      while (j > 0 && this.q[j - 1].group === g) j--; // start of this group
      if (this.i - j < 1 && j > 0) {
        const pg = this.q[j - 1].group;
        j--;
        while (j > 0 && this.q[j - 1].group === pg) j--;
      }
    }
    this.i = Math.max(0, j);
    this.token++;
    speechSynthesis.cancel();
    this.playing = true;
    this.speak();
  },
  stop(silent) {
    this.playing = false;
    this.token++;
    if (this.supported) speechSynthesis.cancel();
    this.wake?.release?.().catch(() => {});
    this.wake = null;
    if (!silent) {
      document.querySelector('.player:not(.radio)')?.remove();
      document.querySelectorAll('.speaking').forEach((el) => el.classList.remove('speaking'));
    }
  },

  bar() {
    let el = document.querySelector('.player:not(.radio)');
    if (!el) {
      el = document.createElement('div');
      el.className = 'player';
      el.innerHTML = `<div class="pl-txt"><b></b><span></span></div>
        <button data-pl="prev" aria-label="Prethodno">${I.prev}</button>
        <button data-pl="toggle" class="pl-main" aria-label="Pauza"></button>
        <button data-pl="next" aria-label="Sledeće">${I.next}</button>
        <button data-pl="stop" aria-label="Zaustavi">×</button>`;
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pl]');
        if (!b) return;
        const a = b.dataset.pl;
        if (a === 'toggle') this.toggle();
        else if (a === 'stop') this.stop();
        else this.skip(a === 'next' ? 1 : -1);
      });
      document.body.appendChild(el);
    }
    const seg = this.q[this.i];
    el.querySelector('b').textContent = this.title;
    el.querySelector('span').textContent = seg?.label || '';
    el.querySelector('.pl-main').innerHTML = this.playing ? I.pause : I.play;
  },
};

// The browser can't speak while the phone is locked. On lock: stop cleanly and remember the paragraph.
// On unlock: keep the screen on again and continue from the start of that paragraph.
document.addEventListener('visibilitychange', async () => {
  if (!Voice.playing) return;
  if (document.hidden) {
    Voice.suspended = true;
    Voice.token++;
    speechSynthesis.cancel();
    return;
  }
  await Voice.lockScreenOn();
  if (Voice.suspended) {
    Voice.suspended = false;
    Voice.speak();
  }
});
if (Voice.supported) speechSynthesis.onvoiceschanged = () => {
  if (location.hash.startsWith('#/settings')) renderSettings();
};

function readArticleAloud(it) {
  const body = document.querySelector('.body');
  const title = lat(it.t);
  const blocks = body ? [...body.querySelectorAll('p, h2, h3, h4, li, blockquote')].map((el) => el.textContent).filter((t) => t.trim().length > 2) : [it.l];
  const total = blocks.length;
  const segs = [...Voice.chunks(title + '.', 0, { label: 'Naslov' })];
  blocks.forEach((b, n) => segs.push(...Voice.chunks(b, n + 1, { label: `Pasus ${n + 1} od ${total}` })));
  track('listen-article');
  Voice.start(segs, title);
}

// Which version of a story to read in full: the representative if it has text, else the longest one that does.
const fullItem = (c) => {
  const ids = c.items || c.it || [c.rep];
  if (S.index.items[c.rep]?.x) return c.rep;
  return ids.filter((id) => S.index.items[id]?.x).sort((a, b) => (S.index.items[b].w || 0) - (S.index.items[a].w || 0))[0] || null;
};

/* ---------- saved for later ---------- */
// Saved stories keep their own copy (text + metadata) on the device, so they stay readable offline
// and after they drop out of the 3-day news window.
const SAVED_MAX = 80;
const savedAll = () => store.get('saved', {});
const isSaved = (id) => !!savedAll()[id];

function saveArticle(id, article) {
  const it = S.index.items[id];
  if (!it) return;
  const all = savedAll();
  const src = srcById(it.s);
  all[id] = {
    t: it.t, s: it.s, u: it.u, p: it.p, l: it.l, i: it.i, h: it.h, c: it.c, w: it.w,
    srcName: src.name, srcColor: src.color || '',
    html: article?.html || '', byline: article?.byline || '', image: article?.image || '',
    savedAt: Date.now(),
  };
  const ids = Object.keys(all).sort((a, b) => all[b].savedAt - all[a].savedAt);
  for (const old of ids.slice(SAVED_MAX)) delete all[old];
  try {
    localStorage.setItem('vesti:saved', JSON.stringify(all));
  } catch {
    delete all[id];
    return toast('Nema mesta za čuvanje. Obriši nešto iz Sačuvanog.');
  }
  track('save-article');
  toast('Sačuvano za kasnije');
}
function unsaveArticle(id) {
  const all = savedAll();
  delete all[id];
  store.set('saved', all);
}
// A saved story in the same shape as an index item (used when it is no longer in the index).
function savedAsItem(id) {
  const s = savedAll()[id];
  if (!s) return null;
  return { t: s.t, s: s.s, u: s.u, p: s.p, l: s.l, i: s.i, h: s.h, c: s.c, w: s.w, x: s.html ? 1 : 0, _src: { name: s.srcName, color: s.srcColor }, _saved: s };
}
function savedOrder() {
  const all = savedAll();
  return Object.keys(all)
    .sort((a, b) => all[b].savedAt - all[a].savedAt)
    .map((id) => ({ id: 'saved:' + id, rep: id }));
}

// Plain text blocks of an article's HTML (innermost blocks only, so nothing is read twice).
function htmlBlocks(html) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  doc.querySelectorAll('figure, figcaption, script, style, .gallery').forEach((el) => el.remove());
  return [...doc.body.querySelectorAll('p, h2, h3, h4, li, blockquote')]
    .filter((el) => !el.querySelector('p, li'))
    .map((el) => el.textContent.trim())
    .filter((t) => t.length > 2);
}
const savedText = (s) => (s.html ? htmlBlocks(s.html) : [s.l].filter(Boolean));
function savedListenMin(ids, all) {
  const words = ids.reduce((n, id) => n + 15 + savedText(all[id]).join(' ').split(/\s+/).length, 0);
  return Math.max(1, Math.round(words / 150 / (S.prefs.rate || 1)));
}

// Every saved article in full, newest saved first, like Ukratko: number, headline, whole text.
function readSavedAloud() {
  const all = savedAll();
  const ids = Object.keys(all).sort((a, b) => all[b].savedAt - all[a].savedAt);
  if (!ids.length) return;
  const segs = Voice.chunks(`Sačuvano. ${ids.length} ${ids.length === 1 ? 'vest' : 'vesti'}.`, -1, { label: 'Uvod' });
  ids.forEach((id, n) => {
    const s = all[id];
    const label = `Vest ${n + 1} od ${ids.length}`;
    const head = Voice.chunks(`${ids.length > 1 ? `${ORD[n] || n + 1 + '.'} vest. ` : ''}${s.t}. Piše ${s.srcName}.`, n, { label });
    head[0].onStart = () => {
      document.querySelectorAll('.saved-card.speaking').forEach((el) => el.classList.remove('speaking'));
      const li = document.querySelector(`.saved-card[data-id="${id}"]`);
      if (li) {
        li.classList.add('speaking');
        li.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    };
    segs.push(...head);
    savedText(s).forEach((b) => segs.push(...Voice.chunks(b, n, { label })));
  });
  segs.push(...Voice.chunks('To je sve sačuvano.', 999, { label: 'Kraj' }));
  track('listen-saved');
  Voice.start(segs, 'Sačuvano');
}

function renderSaved() {
  const all = savedAll();
  const ids = Object.keys(all).sort((a, b) => all[b].savedAt - all[a].savedAt);
  app.innerHTML =
    bar(`<a class="icon-btn" href="#/" aria-label="Nazad">${I.back}</a><span class="crumb"></span>`) +
    `<main class="wrap">
      <h1 class="page-title">Sačuvano</h1>
      <p class="brief-sub">${ids.length ? `${ids.length} ${ids.length === 1 ? 'vest' : 'vesti'}, dostupne i bez interneta.` : 'Ovde se čuvaju vesti za kasnije. U članku dodirni <b>Sačuvaj</b>.'}</p>
      ${ids.length && Voice.supported ? `<button class="listen-big" data-act="listen-saved">${I.play}<span>Poslušaj sve sačuvano<small>${ids.length} ${ids.length === 1 ? 'vest' : 'vesti'}, cele, oko ${savedListenMin(ids, all)} min</small></span></button>` : ''}
      <ul class="list">${ids
        .map((id) => {
          const s = all[id];
          return `<li class="card saved-card" data-id="${id}"><a href="#/a/${id}/saved:${id}">
            <div class="txt"><div class="meta"><span class="src" style="--c:${esc(s.srcColor)}">${esc(s.srcName)}</span><span>sačuvano ${ago(s.savedAt)}</span>${s.html ? '' : '<span>samo uvod</span>'}</div>
            <h2>${esc(lat(s.t))}</h2></div>${S.prefs.thumbs !== false ? imgTag(s.h || s.i, 'thumb') : ''}</a>
            <button class="unsave" data-unsave="${id}" aria-label="Ukloni">×</button></li>`;
        })
        .join('')}</ul>
    </main>`;
  hideSplash();
}

/* ---------- next / previous story ---------- */
function goStory(dir) {
  const parts = (location.hash || '').slice(2).split('/');
  if (parts[0] !== 'a') return false;
  const order = storyOrder();
  const i = order.findIndex((c) => c.id === parts[2]);
  const t = i >= 0 ? order[i + dir] : null;
  if (!t) {
    toast(dir > 0 ? 'Nema više vesti' : 'Ovo je prva vest');
    return false;
  }
  S.slide = dir > 0 ? 'next' : 'prev';
  S.replacing = true; // keep Back pointed at the list
  location.replace(`#/a/${t.rep}/${t.id}`);
  return true;
}

// Horizontal swipe in the reader. Edges are left to Android's back gesture.
let swipe = null;
document.addEventListener('touchstart', (e) => {
  const reader = document.querySelector('.reader');
  const t = e.touches[0];
  if (!reader || e.touches.length > 1 || t.clientX < 28 || t.clientX > innerWidth - 28) return;
  if (e.target.closest('table, pre, .size-ctl, .bar')) return;
  swipe = { x: t.clientX, y: t.clientY, dir: null, el: reader };
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!swipe) return;
  const t = e.touches[0];
  const dx = t.clientX - swipe.x;
  const dy = t.clientY - swipe.y;
  if (!swipe.dir) {
    if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.6) swipe.dir = 'h';
    else if (Math.abs(dy) > 12) return (swipe = null);
    else return;
  }
  swipe.dx = dx;
  swipe.el.style.transition = 'none';
  swipe.el.style.transform = `translateX(${dx * 0.55}px)`;
  swipe.el.style.opacity = String(1 - Math.min(Math.abs(dx) / 700, 0.35));
}, { passive: true });
document.addEventListener('touchend', () => {
  if (!swipe) return;
  const { el, dx = 0, dir } = swipe;
  swipe = null;
  if (dir === 'h' && Math.abs(dx) > 80 && goStory(dx < 0 ? 1 : -1)) return;
  el.style.transition = 'transform .2s ease, opacity .2s ease';
  el.style.transform = '';
  el.style.opacity = '';
});

/* ---------- routing ---------- */
let current = '';
function route() {
  if (!S.index) return;
  const h = location.hash || '#/';
  const isArt = (x) => (x || '').startsWith('#/a/');
  // Remember which screen a story was opened from, and how many history steps lead back to it.
  // The depth is stored in each history entry, so the phone's own back gesture can't throw the count off.
  const known = history.state && typeof history.state.depth === 'number' ? history.state.depth : null;
  if (isArt(h) && !isArt(current)) {
    S.from = current || '#/';
    S.ctx = { '#/brief': 'brief', '#/search': 'search', '#/saved': 'saved' }[current] || 'list';
  }
  if (!isArt(h)) S.hops = 0;
  else if (known !== null) S.hops = known;
  else if (S.replacing) S.hops = S.hops || 1;
  else S.hops = isArt(current) ? (S.hops || 0) + 1 : 1;
  S.replacing = false;
  if (history.state?.depth !== S.hops) {
    try {
      history.replaceState({ ...(history.state || {}), depth: S.hops }, '');
    } catch {}
  }
  if (isListHash(current) && !isListHash(h)) {
    S.listScroll = window.scrollY;
    S.leftFrom = h.split('/')[3] || null;
    const card = S.leftFrom && document.querySelector(`.card[data-id="${S.leftFrom}"]`);
    S.listAnchor = card ? { id: S.leftFrom, top: card.getBoundingClientRect().top } : null;
  }
  current = h;
  const parts = h.slice(2).split('/');
  hideSplash();
  if (parts[0] === 'a' && parts[1]) return renderArticle(parts[1], parts[2]);
  if (parts[0] === 'settings') return renderSettings();
  if (parts[0] === 'brief') return renderBrief();
  if (parts[0] === 'search') return renderSearch();
  if (parts[0] === 'saved') return renderSaved();
  if (parts[0] === 'changelog') return renderChangelog();
  if (parts[0] === 'doza') {
    // Home-screen shortcut "Jutarnja doza": show the list and start the bulletin.
    history.replaceState(null, '', '#/');
    current = '#/';
    renderList();
    return Radio.ready() ? Radio.play() : toast('Jutarnja doza stiže ujutru oko 7 h');
  }
  renderList();
}
// The app restores list positions itself; the browser's own restore fires later and moves the page.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.addEventListener('hashchange', route);

/* ---------- events ---------- */
app.addEventListener('click', (e) => {
  const uns = e.target.closest('[data-unsave]');
  if (uns) {
    unsaveArticle(uns.dataset.unsave);
    return renderSaved();
  }
  const rec = e.target.closest('[data-recent]');
  if (rec) {
    $('#q').value = rec.dataset.recent;
    S.query = rec.dataset.recent;
    $('.sb-clear').hidden = false;
    return renderResults();
  }
  if (e.target.closest('[data-remember]')) rememberSearch(S.query);
  const go = e.target.closest('[data-go]');
  if (go) {
    e.preventDefault();
    return goStory(+go.dataset.go);
  }
  const t = e.target.closest('[data-act],[data-tab],[data-pref],[data-cat]');
  if (!t) return;
  if (t.dataset.cat !== undefined) {
    S.cat = t.dataset.cat;
    store.set('cat', S.cat);
    S.limit = 60;
    S.listScroll = 0;
    return renderList();
  }
  if (t.dataset.tab) {
    S.tab = t.dataset.tab;
    store.set('tab', S.tab);
    S.limit = 60;
    S.listScroll = 0;
    return renderList();
  }
  if (t.dataset.pref) {
    S.prefs[t.dataset.pref] = t.dataset.val;
    savePrefs();
    return renderSettings();
  }
  switch (t.dataset.act) {
    case 'refresh':
      return refreshNow();
    case 'more':
      S.limit += 60;
      S.listScroll = window.scrollY;
      return renderList();
    case 'allread': {
      const before = { ...S.read };
      for (const c of S.index.clusters) S.read[c.id] = c.l;
      store.set('read', S.read);
      S.listScroll = window.scrollY;
      renderList();
      return toast('Sve označeno kao pročitano', 'Vrati', () => {
        S.read = before;
        store.set('read', S.read);
        S.listScroll = window.scrollY;
        renderList();
      });
    }
    case 'jump': {
      const d = document.querySelector('.reader .' + t.dataset.to);
      if (!d) return;
      d.open = true;
      return d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    case 'owner-tap': {
      S.ownerTaps = (S.ownerTaps || 0) + 1;
      clearTimeout(S.ownerTimer);
      S.ownerTimer = setTimeout(() => (S.ownerTaps = 0), 2500);
      if (S.ownerTaps < 7) return;
      S.ownerTaps = 0;
      store.set('owner', !store.get('owner'));
      return toast(store.get('owner') ? 'Vlasnički alati uključeni (Izvori)' : 'Vlasnički alati isključeni');
    }
    case 'reader-opts':
      return readerOptions();
    case 'to-top':
      return window.scrollTo({ top: 0, behavior: 'smooth' });
    case 'back':
      e.preventDefault();
      if (S.hops > 0 && history.length > S.hops) history.go(-S.hops); // back to the list or Pregled dana, scroll kept
      else location.replace(S.from || '#/');
      return;
    case 'voice-test':
      return Voice.start(Voice.chunks('Dobro jutro. Ovo je Pametniji čitač vesti. Ovako zvuči glas telefona kada čita članak.', 0, { label: 'Proba glasa' }), 'Proba glasa');
    case 'share-article':
      return shareArticle();
    case 'listen': {
      const [, , id] = location.hash.split('/');
      const it = S.index.items[id] || savedAsItem(id);
      if (it) readArticleAloud(it);
      return;
    }
    case 'listen-saved':
      return readSavedAloud();
    case 'radio-play':
      return Radio.play();
    case 'save': {
      const id = location.hash.split('/')[2] || S.cur?.id;
      if (!id) return;
      if (isSaved(id)) {
        unsaveArticle(id);
        toast('Uklonjeno iz Sačuvanog');
      } else saveArticle(id, S.cur?.id === id ? S.cur.article : null);
      const on = isSaved(id);
      t.classList.toggle('on', on);
      t.innerHTML = `${on ? I.bookmarkOn : I.bookmark}<span>${on ? 'Sačuvano' : 'Sačuvaj'}</span>`;
      return;
    }
    case 'brief-done': {
      for (const c of briefing()) S.read[c.id] = Math.max(Date.now(), c.l);
      store.set('read', S.read);
      location.hash = '#/';
      return;
    }
    case 'smaller':
    case 'bigger':
      S.prefs.size = Math.min(24, Math.max(15, S.prefs.size + (t.dataset.act === 'bigger' ? 1 : -1)));
      return savePrefs();
    case 'seen-version':
      e.preventDefault();
      store.set('seenVersion', APP_VERSION);
      return renderList();
    case 'install':
      return doInstall();
    case 'install-dismiss':
      store.set('installDismissed', true);
      return renderList();
    case 'share':
      return doShare();
    case 'push-test': {
      const b = e.target.closest('[data-act]');
      b.disabled = true;
      Push.set('test', true, true)
        .then((msg) => toast(msg))
        .catch((err) => toast(`Nije uspelo: ${err.message}`))
        .finally(() => (b.disabled = false));
      return;
    }
    case 'logout':
      store.del('key');
      store.del('pass');
      history.replaceState(null, '', location.pathname + location.search + '#/');
      S.key = null;
      S.index = null;
      return renderUnlock();
  }
});
app.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.act === 'rate') {
    S.prefs.rate = +t.value;
    store.set('prefs', S.prefs);
    t.closest('.row').querySelector('.hint').textContent = S.prefs.rate.toFixed(1) + '×';
    return;
  }
  if (t.dataset.act === 'size') {
    S.prefs.size = +t.value;
    savePrefs();
    t.closest('.row').querySelector('.hint').textContent = S.prefs.size + 'px';
  }
});
app.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.act === 'voice') {
    S.prefs.voice = t.value;
    store.set('prefs', S.prefs);
  } else if (t.dataset.act === 'fun' || t.dataset.act === 'promo') {
    S.prefs[t.dataset.act] = t.checked;
    savePrefs();
  } else if (t.dataset.act === 'threads') {
    S.prefs.threads = t.checked;
    savePrefs();
  } else if (t.dataset.act === 'thumbs') {
    S.prefs.thumbs = t.checked;
    savePrefs();
  } else if (t.dataset.act === 'latin') {
    S.prefs.latin = t.checked;
    savePrefs();
  } else if (t.dataset.act === 'push-morning' || t.dataset.act === 'push-breaking') {
    const kind = t.dataset.act.slice(5);
    t.disabled = true;
    Push.set(kind, t.checked)
      .then((msg) => toast(msg))
      .catch((err) => {
        t.checked = !t.checked;
        toast(`Nije uspelo: ${err.message}`);
      })
      .finally(() => (t.disabled = false));
  } else if (t.dataset.src) {
    if (t.checked) S.hidden.delete(t.dataset.src);
    else S.hidden.add(t.dataset.src);
    store.set('hidden', [...S.hidden]);
  }
});

// Sticky bar: hairline once scrolled; in the reader, show the headline in the bar after it scrolls away.
window.addEventListener('scroll', () => {
  const bar = document.querySelector('.bar');
  if (!bar) return;
  bar.classList.toggle('scrolled', window.scrollY > 8);
  const h1 = document.querySelector('.reader h1, .page-title');
  const crumb = bar.querySelector('.crumb');
  if (h1 && crumb) {
    const past = h1.getBoundingClientRect().bottom < 60;
    crumb.textContent = past ? h1.textContent : crumb.dataset.idle || '';
  }
}, { passive: true });

// Home: a slim bar with the tabs slides in once the header is gone and you scroll up; scrolling down hides it.
let lastY = 0;
window.addEventListener('scroll', () => {
  const mb = document.querySelector('.mini-bar');
  const y = window.scrollY;
  if (mb) {
    const past = (document.querySelector('.seg-tabs')?.getBoundingClientRect().bottom ?? 0) < 0;
    if (!past) mb.classList.remove('on');
    else if (y < lastY - 4) mb.classList.add('on');
    else if (y > lastY + 4) mb.classList.remove('on');
  }
  lastY = y;
}, { passive: true });

// Home: pull down at the top to refresh.
let pull = null;
document.addEventListener('touchstart', (e) => {
  if (!document.querySelector('.home-head') || window.scrollY > 0 || e.touches.length > 1 || S.loading) return;
  pull = { y: e.touches[0].clientY, d: 0 };
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!pull) return;
  pull.d = Math.max(0, e.touches[0].clientY - pull.y);
  if (window.scrollY > 0) pull.d = 0;
  const el = document.querySelector('.ptr');
  if (!el) return;
  const d = Math.min(pull.d * 0.5, 80);
  el.style.transition = 'none';
  el.style.transform = `translate(-50%, ${d - 48}px) rotate(${d * 4}deg)`;
  el.classList.toggle('armed', d >= 60);
}, { passive: true });
document.addEventListener('touchend', () => {
  if (!pull) return;
  const armed = Math.min(pull.d * 0.5, 80) >= 60;
  pull = null;
  const el = document.querySelector('.ptr');
  if (el) {
    el.style.transition = '';
    el.style.transform = '';
    el.classList.remove('armed');
  }
  if (armed) refreshNow();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') goStory(e.key === 'ArrowRight' ? 1 : -1);
});

app.addEventListener('toggle', (e) => {
  if (e.target.classList?.contains('compare')) {
    S.prefs.compareOpen = e.target.open;
    store.set('prefs', S.prefs);
  }
  if (e.target.classList?.contains('timeline')) {
    S.prefs.timelineOpen = e.target.open;
    store.set('prefs', S.prefs);
  }
}, true);

// Refresh when coming back to the app after a while.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.key && Date.now() - S.lastLoad > 10 * 60e3) load();
  if (document.visibilityState === 'visible' && S.index) Push.resync();
});

/* ---------- offline prefetch ---------- */
async function prefetch() {
  if (!navigator.onLine || navigator.connection?.saveData) return;
  const ids = ranked()
    .slice(0, 40)
    .map((c) => c.rep)
    .filter((id) => S.index.items[id].x);
  let i = 0;
  const worker = async () => {
    while (i < ids.length) {
      const id = ids[i++];
      try {
        await fetch(`data/a/${id}.bin`);
      } catch {}
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}

/* ---------- install + share ---------- */
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvt = e;
  if (S.index && !location.hash.startsWith('#/a/')) route(); // reveal the install button / banner, never mid-article
});
window.addEventListener('appinstalled', () => {
  track('installed');
  installEvt = null;
  store.set('installDismissed', true);
  toast('Aplikacija je instalirana');
  if (S.index) route();
});
const canOfferInstall = () => !isStandalone() && (installEvt || isIOS());

async function doInstall() {
  if (installEvt) {
    installEvt.prompt();
    const { outcome } = await installEvt.userChoice;
    track(outcome === 'accepted' ? 'install-accepted' : 'install-declined');
    installEvt = null;
    if (outcome === 'accepted') store.set('installDismissed', true);
    return route();
  }
  track('install-ios-guide');
  showSheet(`<h2>Instaliraj na iPhone</h2>
    <ol class="steps"><li>Dodirni dugme <b>Deli</b> <span class="ios-share">${I.share}</span> na dnu Safarija</li>
    <li>Izaberi <b>Dodaj na početni ekran</b></li><li>Potvrdi sa <b>Dodaj</b></li></ol>
    <p class="hint">Radi samo iz Safarija. Aplikacija se zatim otvara preko celog ekrana, bez pregledača.</p>`);
}

function shareLink() {
  const pass = store.get('pass');
  return pass ? `${location.origin}${location.pathname}#k=${encodeURIComponent(pass)}` : '';
}
async function doShare() {
  const url = shareLink();
  if (!url) return toast('Lozinka nije sačuvana na ovom uređaju');
  track('share-link');
  const text = 'Vesti bez reklama, sa svih portala na jednom mestu. Otvori link i instaliraj aplikaciju:';
  if (navigator.share) {
    try {
      return await navigator.share({ title: 'Vesti', text, url });
    } catch (e) {
      if (e.name === 'AbortError' || e.name === 'InvalidStateError') return; // cancelled, or a share is already open
    }
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    toast('Link je kopiran');
  } catch {
    showSheet(`<h2>Link za deljenje</h2><textarea class="share-box" readonly>${esc(url)}</textarea>`);
    $('.share-box').select();
  }
}

// "Aa" in the reader: text size, font, alphabet, theme and the original article, in one sheet.
function readerOptions() {
  const [, , itemId, clusterId] = (location.hash || '').split('/');
  const it = S.index.items[itemId] || savedAsItem(itemId);
  const src = it ? it._src || srcById(it.s) : null;
  const seg = (name, val, opts) =>
    `<div class="seg">${opts.map(([v, l]) => `<button data-p="${name}" data-v="${v}" aria-pressed="${val === v}">${l}</button>`).join('')}</div>`;
  const html = () => `<h2>Prikaz teksta</h2>
    <div class="row"><div class="grow">Veličina teksta<div class="hint">${S.prefs.size}px</div></div>
      <span class="size-ctl"><button data-size="-1" aria-label="Manji tekst">A</button><button data-size="1" aria-label="Veći tekst">A</button></span></div>
    <div class="row"><div class="grow">Font</div>${seg('readfont', S.prefs.readfont || 'sans', [['sans', 'Moderan'], ['serif', 'Klasičan']])}</div>
    <div class="row"><div class="grow">Sve latinicom</div><input type="checkbox" class="switch" data-p="latin" ${S.prefs.latin ? 'checked' : ''}></div>
    <div class="row"><div class="grow">Tema</div>${seg('theme', S.prefs.theme, [['auto', 'Auto'], ['light', 'Svetla'], ['dark', 'Tamna']])}</div>
    ${it ? `<a class="row" href="${esc(it.u)}" target="_blank" rel="noopener noreferrer"><div class="grow">Otvori original${src ? ` na ${esc(src.name)}` : ''}</div>${I.ext}</a>` : ''}`;
  showSheet(`<div class="opts">${html()}</div>`);
  const box = document.querySelector('.sheet .opts');
  let latinChanged = false;
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-size],[data-v]');
    if (!b) return;
    if (b.dataset.size) S.prefs.size = Math.min(24, Math.max(15, S.prefs.size + +b.dataset.size));
    else S.prefs[b.dataset.p] = b.dataset.v;
    savePrefs();
    box.innerHTML = html();
  });
  box.addEventListener('change', (e) => {
    if (e.target.dataset.p !== 'latin') return;
    S.prefs.latin = e.target.checked;
    savePrefs();
    latinChanged = true;
  });
  // Alphabet needs a re-render of the article; do it when the sheet closes.
  const wrap = document.querySelector('.sheet-wrap');
  new MutationObserver((_, obs) => {
    if (wrap.isConnected) return;
    obs.disconnect();
    if (latinChanged && location.hash.split('/')[2] === itemId) renderArticle(itemId, clusterId);
  }).observe(document.body, { childList: true });
}

function showSheet(html) {
  document.querySelector('.sheet-wrap')?.remove();
  const w = document.createElement('div');
  w.className = 'sheet-wrap';
  w.innerHTML = `<div class="sheet" role="dialog">${html}<button class="primary" data-close>U redu</button></div>`;
  w.addEventListener('click', (e) => {
    if (e.target === w || e.target.closest('[data-close]')) w.remove();
  });
  document.body.appendChild(w);
}

// A shared link carries the password after "#k=". Take it, then remove it from the address bar and history.
function takeLinkPassword() {
  const m = /^#k=(.+)$/.exec(location.hash);
  if (!m) return null;
  let pass = null;
  try {
    pass = decodeURIComponent(m[1]);
  } catch {}
  // Installed app: drop it from the address bar. Browser: keep it, so "Open in Chrome" and
  // iPhone's "Add to Home Screen" carry the password into the app.
  if (isStandalone()) history.replaceState(null, '', location.pathname + location.search + '#/');
  return pass;
}

const isListHash = (h) => !h || h === '#' || h === '#/' || h.startsWith('#k=');
// In-app browsers (Viber, WhatsApp, Instagram, Facebook...) keep their own storage and can't install apps.
const isInAppBrowser = () => /; wv\)|FBAN|FBAV|Instagram|Viber|WhatsApp|Line\/|Telegram/i.test(navigator.userAgent);
const inAppHint = () =>
  isInAppBrowser()
    ? `<div class="notice inapp">Otvoreno je u pregledaču unutar druge aplikacije. Za instalaciju otvori ovu stranu u Chrome-u: meni <b>⋮</b> → <b>Otvori u Chrome-u</b> (ili „Otvori u pregledaču“).</div>`
    : '';

/* ---------- boot ---------- */
// Existing users (they have settings) come from 1.9 and get the "what's new" note once; new users don't.
if (!store.get('seenVersion')) store.set('seenVersion', store.get('prefs') ? '2.0' : APP_VERSION);
applyPrefs();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (!('DecompressionStream' in window) || !crypto.subtle) {
  app.innerHTML = '<p class="empty">Ovaj pregledač je prestar za aplikaciju.</p>';
} else {
  const linkPass = takeLinkPassword();
  S.fromLink = !!linkPass;
  if (linkPass && linkPass !== store.get('pass')) store.del('key'); // a different password in the link wins
  load(linkPass || undefined);
}
