// push-sub workflow: stores, updates or removes one device's push subscription.
// Input (env DATA): { s, i, d } encrypted by the app with the content key. Decrypted:
//   { id, endpoint, keys: { p256dh, auth }, morning, breaking, test?, remove? }
// Nothing readable is logged: the repo and its Actions logs are public.

import { openRecord, sealRecord, putSub, deleteSub, send, vapidKeys } from './lib/push.mjs';

const KEY = process.env.NEWS_KEY;
if (!KEY) throw new Error('NEWS_KEY missing');
const input = JSON.parse(process.env.DATA || '{}');

let sub;
try {
  sub = await openRecord(KEY, input);
} catch (e) {
  console.log(`rejected: cannot decrypt (${e.message})`);
  process.exit(1);
}
const id = String(sub.id || '').replace(/[^\w-]/g, '');
if (!id) throw new Error('no device id');

if (sub.ack || process.env.GITHUB_WORKFLOW === 'push-ack') {
  if (!sub.ack) throw new Error('push-ack accepts receipts only');
  const sec = (ms) => (ms > 0 ? `${Math.round(ms / 1000)} s` : '?');
  console.log(`device ${id.slice(0, 8)}: received ${sub.kind} ${sub.tag} ${sec(sub.got - sub.sent)} after sending; shown: ${sub.shown}; permission: ${sub.perm}; receipt arrived ${sec(Date.now() - sub.got)} later`);
  process.exit(0);
}
if (sub.remove || (!sub.morning && !sub.breaking && !sub.test)) {
  console.log(`device ${id.slice(0, 8)}: ${(await deleteSub(id)) ? 'removed' : 'was not stored'}`);
  process.exit(0);
}
if (!/^https:\/\//.test(sub.endpoint || '') || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('bad subscription');

const record = { id, endpoint: sub.endpoint, keys: sub.keys, morning: !!sub.morning, breaking: !!sub.breaking, updated: Date.now(), since: sub.since || Date.now() };
const host = new URL(sub.endpoint).host;
if (record.morning || record.breaking) {
  await putSub(id, await sealRecord(KEY, input.s, input.i, record));
  console.log(`device ${id.slice(0, 8)}: stored (morning ${record.morning ? 'on' : 'off'}, breaking ${record.breaking ? 'on' : 'off'}, ${host}${sub.reason ? `, re-registered: ${sub.reason}` : ''})`);
} else console.log(`device ${id.slice(0, 8)}: test only, nothing stored (${host})`);

if (sub.test) {
  const r = await send(vapidKeys(KEY), record, {
    title: 'Obaveštenja rade',
    body: 'Ovako će izgledati jutarnji pregled i važne vesti iz aplikacije Vesti.',
    url: './#/',
    tag: 'test',
    kind: 'test',
    sent: Date.now(),
  }, { ttl: 600, urgency: 'high' });
  console.log(`test notification: ${r}`);
  if (r !== 'ok') process.exitCode = 1;
}
