// Web push for Vesti (2.9): VAPID keys, the subscription store and sending.
//
// - VAPID keys are derived from NEWS_KEY (HKDF), so there is no extra secret to manage. If NEWS_KEY changes,
//   every device has to enter the new password anyway and subscribes again.
// - Subscriptions come from the app through the push-sub workflow (workflow_dispatch input), encrypted with the
//   same AES-GCM key as the content, and are stored encrypted as subs/<deviceId>.json on the branch push-subs.
//   The repo is public, so nothing readable (push endpoint, keys) ever lands in git or in the logs.

import { createECDH, hkdfSync } from 'node:crypto';
import webpush from 'web-push';
import { deriveKey } from './crypto.mjs';

export const BRANCH = 'push-subs';
const SUBJECT = 'https://github.com/alecfleurs/vesti';
const b64url = (buf) => Buffer.from(buf).toString('base64url');

export function vapidKeys(newsKey) {
  const ecdh = createECDH('prime256v1');
  for (let i = 0; ; i++) {
    const d = Buffer.from(hkdfSync('sha256', newsKey, 'vesti-vapid', `p256-${i}`, 32));
    try {
      ecdh.setPrivateKey(d); // throws if d is out of range (probability ~2^-32)
      return { publicKey: b64url(ecdh.getPublicKey()), privateKey: b64url(d) };
    } catch {}
  }
}

// ---------- encryption of subscription records (same key and format as the app's content, without gzip) ----------
const keyCache = new Map();
async function keyFor(newsKey, salt, iter) {
  const k = `${newsKey}:${salt}:${iter}`;
  if (!keyCache.has(k)) keyCache.set(k, await deriveKey(newsKey, salt, iter));
  return keyCache.get(k);
}

/** payload = { s: salt, i: iterations, d: base64(iv + ciphertext of JSON) } as sent by the app. */
export async function openRecord(newsKey, payload) {
  const rec = typeof payload === 'string' ? JSON.parse(payload) : payload;
  if (!rec?.s || !rec?.i || !rec?.d) throw new Error('bad record');
  const key = await keyFor(newsKey, rec.s, rec.i);
  const buf = Buffer.from(rec.d, 'base64');
  const plain = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12) }, key, buf.subarray(12));
  return JSON.parse(Buffer.from(plain).toString('utf8'));
}

export async function sealRecord(newsKey, salt, iter, obj) {
  const key = await keyFor(newsKey, salt, iter);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, Buffer.from(JSON.stringify(obj))));
  return { s: salt, i: iter, d: Buffer.concat([iv, ct]).toString('base64') };
}

// ---------- subscription store on the push-subs branch (GitHub contents API) ----------
async function gh(method, path, body) {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.status === 204 ? {} : res.json();
}

async function ensureBranch() {
  if (await gh('GET', `/git/ref/heads/${BRANCH}`)) return;
  // A parentless commit with only a README, so the branch shares nothing with main.
  const blob = await gh('POST', '/git/blobs', { content: 'Encrypted Vesti push subscriptions. Written by the push-sub workflow.\n', encoding: 'utf-8' });
  const tree = await gh('POST', '/git/trees', { tree: [{ path: 'README.md', mode: '100644', type: 'blob', sha: blob.sha }] });
  const commit = await gh('POST', '/git/commits', { message: 'push-subs: start', tree: tree.sha, parents: [] });
  await gh('POST', '/git/refs', { ref: `refs/heads/${BRANCH}`, sha: commit.sha });
}

const fileOf = (id) => `subs/${id.replace(/[^\w-]/g, '')}.json`;

/** [{ id, sha, record }] for every stored device. */
export async function listSubs() {
  const dir = await gh('GET', `/contents/subs?ref=${BRANCH}`);
  if (!Array.isArray(dir)) return [];
  const out = [];
  for (const f of dir.filter((f) => f.name.endsWith('.json'))) {
    const file = await gh('GET', `/contents/${f.path}?ref=${BRANCH}`);
    if (!file) continue;
    out.push({ id: f.name.slice(0, -5), sha: file.sha, record: JSON.parse(Buffer.from(file.content, 'base64').toString('utf8')) });
  }
  return out;
}

export async function putSub(id, record) {
  await ensureBranch();
  const existing = await gh('GET', `/contents/${fileOf(id)}?ref=${BRANCH}`);
  await gh('PUT', `/contents/${fileOf(id)}`, {
    message: `sub ${id.slice(0, 8)}`,
    content: Buffer.from(JSON.stringify(record)).toString('base64'),
    branch: BRANCH,
    ...(existing?.sha ? { sha: existing.sha } : {}),
  });
}

export async function deleteSub(id, sha) {
  if (!sha) sha = (await gh('GET', `/contents/${fileOf(id)}?ref=${BRANCH}`))?.sha;
  if (!sha) return false;
  await gh('DELETE', `/contents/${fileOf(id)}`, { message: `unsub ${id.slice(0, 8)}`, sha, branch: BRANCH });
  return true;
}

// ---------- sending ----------
/** Returns 'ok', 'gone' (subscription expired: delete it) or an error message. `detail` gets the HTTP code and body. */
export async function send(vapid, sub, payload, { ttl = 3600, urgency = 'normal' } = {}, detail = {}) {
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: sub.keys },
      JSON.stringify(payload),
      { TTL: ttl, urgency, vapidDetails: { subject: SUBJECT, publicKey: vapid.publicKey, privateKey: vapid.privateKey } },
    );
    return 'ok';
  } catch (e) {
    detail.code = e.statusCode;
    detail.body = String(e.body || e.message).replace(/\s+/g, ' ').slice(0, 160);
    if (e.statusCode === 404 || e.statusCode === 410) return 'gone';
    return `HTTP ${e.statusCode || '?'} ${String(e.body || e.message).slice(0, 120)}`;
  }
}
