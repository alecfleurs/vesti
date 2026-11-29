// Diagnostic: the live Najvažnije order with the old score and the new heat score, side by side.
// Run via Actions → rank-report (needs NEWS_KEY). Prints headlines only.
import { gunzipSync } from 'node:zlib';
import { deriveKey } from './lib/crypto.mjs';
const SITE = process.env.SITE || 'https://alecfleurs.github.io/vesti/';
const get = async (p) => new Uint8Array(await (await fetch(SITE + p)).arrayBuffer());
const meta = JSON.parse(new TextDecoder().decode(await get('data/meta.json')));
const key = await deriveKey(process.env.NEWS_KEY, meta.salt, meta.iter);
const buf = await get('data/index.bin');
const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12));
const idx = JSON.parse(gunzipSync(Buffer.from(plain)).toString('utf8'));
const now = Date.now();
const I = idx.items;
const groups = idx.groups || {};
const view = [];
for (const c of idx.clusters) {
  const votes = {};
  for (const id of c.it) { const k = I[id].c || 'Ostalo'; if (k !== 'Ostalo') votes[k] = (votes[k] || 0) + (id === c.r ? 1.5 : 1); }
  const cat = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Ostalo';
  if (groups[cat]) continue;
  view.push({ ...c, items: c.it, srcs: [...new Set(c.it.map((id) => I[id].s))], cat });
}
const byTh = new Map();
for (const c of view) if (c.th) byTh.set(c.th, [...(byTh.get(c.th) || []), c]);
const hide = new Set();
for (const steps of byTh.values()) {
  if (steps.length < 2) continue;
  steps.sort((a, b) => a.l - b.l);
  const n = steps.at(-1);
  n.rankSrc = Math.max(...steps.map((x) => x.srcs.length));
  n.allItems = steps.flatMap((x) => x.items);
  n.nSteps = steps.length;
  n.first = Math.min(...steps.map((x) => x.f || x.l));
  for (const x of steps.slice(0, -1)) hide.add(x.id);
}
const list = view.filter((c) => !hide.has(c.id));
const oldScore = (c) => ((c.rankSrc || c.srcs.length) + 0.25 * (c.items.length - c.srcs.length)) * Math.exp(-(now - c.l) / 3600e3 / 14);
const heat = (ids) => {
  const best = new Map(); let extra = 0;
  for (const id of ids) {
    const it = I[id]; const w = Math.exp(-Math.max(0, now - Math.min(it.p || 0, now)) / 3600e3 / 16);
    const p = best.get(it.s);
    if (p === undefined) best.set(it.s, w); else { extra += 0.25 * Math.min(p, w); best.set(it.s, Math.max(p, w)); }
  }
  return [...best.values()].reduce((a, b) => a + b, extra);
};
const novelty = (f) => Math.exp(-Math.max(0, (now - f) / 3600e3 - 24) / 48);
const h = (t) => `${Math.round((now - t) / 3600e3)}h`;
function show(name, cat) {
  const pool = list.filter((c) => (!cat || c.cat === cat) && now - c.l < (cat ? 14 * 24 : 30) * 3600e3);
  const top = (fn) => pool.map((c) => ({ c, s: fn(c) })).sort((a, b) => b.s - a.s).slice(0, 12);
  for (const [label, fn] of [['OLD', oldScore], ['NEW', (c) => heat(c.allItems || c.items) * novelty(c.first || c.f || c.l)]]) {
    console.log(`\n=== ${name} · ${label} ===`);
    for (const { c, s } of top(fn))
      console.log(`${s.toFixed(2).padStart(6)}  ${String(c.srcs.length).padStart(2)} izv  last ${h(c.l).padStart(4)} first ${h(c.f || c.l).padStart(4)}${c.nSteps ? ` steps ${c.nSteps}` : ''}  ${I[c.r].t.slice(0, 80)}`);
  }
}
show('Sve', null);
show('Sport', 'Sport');
