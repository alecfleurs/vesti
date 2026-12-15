// Push notifications (2.9), run by update.yml after the build and the bulletin. Never fails the build.
//
// Morning flash: once a day, as soon as today's Jutarnja doza is published (from 06:30), or at 07:45 with
//   Pregled dana if there is no bulletin. Tap opens Jutarnja doza (or Pregled dana).
// Breaking news: a story that 6+ outlets picked up within 3 h of its first report, max 3 a day, never
//   23:00-07:00 Belgrade, each story (thread) once, news categories only. Tap opens the story.
// Every candidate (4+ outlets, first report < 3 h) is logged with the decision, to the run log and to
//   .cache/notify/log.jsonl (14 days), so the thresholds can be tuned from real data.
//
// Env: SITE (dist), NEWS_KEY, GITHUB_TOKEN, GITHUB_REPOSITORY. NOTIFY_DRY=1 decides and logs but sends nothing.

import { readFileSync, existsSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { deriveKey } from './lib/crypto.mjs';
import { toLatin } from './lib/text.mjs';
import { listSubs, openRecord, deleteSub, send, vapidKeys } from './lib/push.mjs';

const SITE = process.env.SITE || 'dist';
const CACHE = process.env.CACHE || '.cache';
const KEY = process.env.NEWS_KEY;
const DRY = !!process.env.NOTIFY_DRY;
const CFG = {
  minOutlets: Number(process.env.BREAKING_MIN_OUTLETS || 6),
  windowH: 3, // first report at most this long ago
  logMinOutlets: 4,
  maxPerDay: 3,
  maxPerRun: 1, // the strongest story first; others that still qualify go in the next runs
  minGapMin: 60, // 2026-12-14: app refreshes run extra builds, so 3 went out within 13 minutes and used up the day
  quietFrom: '2300',
  quietTo: '0700',
  morningFrom: '0630',
  morningFallback: '0745', // no bulletin by then: send Pregled dana instead
  morningUntil: '1000',
  excluded: new Set(['Sport', 'Magazin', 'Mišljenja']), // plus the optional groups (Zabava, Zdravlje, Promo)
};

const log = (...a) => console.log('notify:', ...a);
if (!KEY) {
  log('NEWS_KEY missing, skipped');
  process.exit(0);
}

function belgrade(t = Date.now()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Belgrade', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}${p.minute}` };
}

// ---------- read the site ----------
const meta = JSON.parse(readFileSync(path.join(SITE, 'data', 'meta.json'), 'utf8'));
const key = await deriveKey(KEY, meta.salt, meta.iter);
const buf = readFileSync(path.join(SITE, 'data', 'index.bin'));
const index = JSON.parse(gunzipSync(Buffer.from(await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12) }, key, buf.subarray(12)))).toString('utf8'));
const srcName = Object.fromEntries(index.sources.map((s) => [s.id, s.name]));
const optional = new Set(Object.keys(index.groups || {}));

// ---------- state ----------
const dir = path.join(CACHE, 'notify');
mkdirSync(dir, { recursive: true });
const statePath = path.join(dir, 'state.json');
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
state.sent ||= {}; // storyKey -> time
state.daily ||= {}; // date -> breaking count
const now = Number(process.env.NOTIFY_NOW) || Date.now(); // NOTIFY_NOW: tests only
const t = belgrade(now);
for (const [k, v] of Object.entries(state.sent)) if (now - v > 4 * 86400e3) delete state.sent[k];
for (const d of Object.keys(state.daily)) if (d < belgrade(now - 7 * 86400e3).date) delete state.daily[d];

const logPath = path.join(dir, 'log.jsonl');
const record = (entry) => {
  try {
    appendFileSync(logPath, JSON.stringify({ at: now, ...entry }) + '\n');
  } catch {}
};
// keep 14 days of log
if (existsSync(logPath)) {
  const keep = readFileSync(logPath, 'utf8').split('\n').filter((l) => l && JSON.parse(l).at > now - 14 * 86400e3);
  writeFileSync(logPath, keep.join('\n') + (keep.length ? '\n' : ''));
}

const title = (c) => toLatin(index.items[c.r]?.t || '');
const more = (k) => (k <= 0 ? '' : k === 1 ? ' i još jedan medij' : ` i još ${k} medija`);
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s);

// ---------- what to send ----------
const outbox = []; // { kind, payload, opts }

// Morning flash
if (state.morning !== t.date && t.hm >= CFG.morningFrom && t.hm < CFG.morningUntil) {
  const bul = meta.bulletin;
  const hasDoza = bul?.date === t.date && bul.audio && !bul.error;
  if (hasDoza || t.hm >= CFG.morningFallback) {
    const byId = new Map(index.clusters.map((c) => [c.id, c]));
    const top = (index.brief || []).map((b) => byId.get(b.c)).filter(Boolean).slice(0, 3).map((c) => clip(title(c), 70));
    const payload = hasDoza
      ? { title: `Jutarnja doza je spremna · ${bul.minutes} min`, body: top.length ? `Danas: ${top.join(' · ')}` : 'Najvažnije vesti za jutro, za slušanje na putu.', url: './#/doza', tag: 'morning', kind: 'morning' }
      : { title: 'Pregled dana je spreman', body: top.length ? top.join(' · ') : 'Najvažnije vesti iz poslednja 24 sata.', url: './#/brief', tag: 'morning', kind: 'morning' };
    outbox.push({ kind: 'morning', payload, opts: { ttl: 4 * 3600, urgency: 'normal' } });
    state.morning = t.date;
    log(`morning flash: ${hasDoza ? 'Jutarnja doza' : 'Pregled dana (no bulletin)'}`);
    record({ kind: 'morning', doza: hasDoza, top });
  }
}

// Breaking news
{
  const threadFirst = new Map();
  for (const c of index.clusters) if (c.th) threadFirst.set(c.th, Math.min(threadFirst.get(c.th) ?? Infinity, c.f));
  const quiet = t.hm >= CFG.quietFrom || t.hm < CFG.quietTo;
  let sentToday = state.daily[t.date] || 0;
  let sentNow = 0;
  const cands = index.clusters
    .map((c) => {
      const first = c.th ? threadFirst.get(c.th) : c.f;
      const cat = index.items[c.r]?.c || 'Ostalo';
      return { c, first, ageMin: Math.round((now - first) / 60e3), cat, story: c.th ? `t:${c.th}` : `c:${c.id}` };
    })
    .filter((x) => x.c.n >= CFG.logMinOutlets && x.ageMin <= CFG.windowH * 60)
    .sort((a, b) => b.c.n - a.c.n || a.first - b.first);
  const seen = new Set();
  for (const x of cands) {
    if (seen.has(x.story)) continue;
    seen.add(x.story);
    let decision;
    if (state.sent[x.story]) decision = 'already sent';
    else if (x.c.n < CFG.minOutlets) decision = `below threshold (${x.c.n} < ${CFG.minOutlets})`;
    else if (CFG.excluded.has(x.cat) || optional.has(x.cat)) decision = `category ${x.cat}`;
    else if (quiet) decision = 'quiet hours';
    else if (sentToday >= CFG.maxPerDay) decision = 'daily cap';
    else if (sentNow >= CFG.maxPerRun) decision = 'next run (one per run)';
    else if (state.lastBreaking && now - state.lastBreaking < CFG.minGapMin * 60e3) decision = `spacing (last ${Math.round((now - state.lastBreaking) / 60e3)} min ago)`;
    else decision = 'SEND';
    const head = title(x.c);
    if (decision !== 'already sent') log(`breaking candidate: ${x.c.n} outlets, ${x.ageMin} min, ${x.cat}: "${clip(head, 90)}" -> ${decision}`);
    if (decision !== 'already sent') record({ kind: 'breaking', story: x.story, n: x.c.n, ageMin: x.ageMin, cat: x.cat, title: head, decision });
    if (decision !== 'SEND') continue;
    const outlets = [...new Set(x.c.it.map((i) => index.items[i]?.s).filter(Boolean))].map((s) => srcName[s] || s);
    outbox.push({
      kind: 'breaking',
      payload: {
        title: clip(head, 110),
        body: `${outlets.slice(0, 2).join(', ')}${more(Math.max(x.c.n, outlets.length) - Math.min(2, outlets.length))} · pre ${x.ageMin < 60 ? `${Math.max(1, x.ageMin)} min` : `${Math.round(x.ageMin / 60)} h`}`,
        url: `./#/a/${x.c.r}/${x.c.id}`,
        tag: x.story,
        kind: 'breaking',
      },
      opts: { ttl: 2 * 3600, urgency: 'high' },
    });
    state.sent[x.story] = now;
    sentToday++;
    sentNow++;
    state.lastBreaking = now;
  }
  state.daily[t.date] = sentToday;
  if (!cands.length) log(`breaking: no story with ${CFG.logMinOutlets}+ outlets in the last ${CFG.windowH} h`);
}

writeFileSync(statePath, JSON.stringify(state));
if (!outbox.length) process.exit(0);

// ---------- deliver ----------
if (DRY || !process.env.GITHUB_TOKEN) {
  for (const o of outbox) log(`dry run: would send ${o.kind}: ${JSON.stringify(o.payload)}`);
  process.exit(0);
}
const vapid = vapidKeys(KEY);
const subs = [];
for (const s of await listSubs()) {
  try {
    subs.push({ ...s, sub: await openRecord(KEY, s.record) });
  } catch (e) {
    log(`device ${s.id.slice(0, 8)}: unreadable (${e.message}), skipped`);
  }
}
log(`${subs.length} device(s) subscribed`);
for (const o of outbox) {
  const to = subs.filter((s) => s.sub[o.kind]);
  const res = {};
  for (const s of to) {
    const detail = {};
    const r = await send(vapid, s.sub, { ...o.payload, sent: Date.now() }, o.opts, detail);
    res[r] = (res[r] || 0) + 1;
    if (r === 'gone') {
      const since = new Date(s.sub.updated || 0).toISOString();
      await deleteSub(s.id, s.sha).catch(() => {});
      s.sub = {}; // don't try again in this run
      log(`device ${s.id.slice(0, 8)}: subscription expired (HTTP ${detail.code}: ${detail.body}), removed; it was registered ${since}`);
    } else if (r !== 'ok') log(`device ${s.id.slice(0, 8)}: ${r}`);
  }
  log(`${o.kind} sent to ${to.length} device(s): ${JSON.stringify(res)}`);
  record({ kind: `${o.kind}-delivery`, devices: to.length, res });
}
