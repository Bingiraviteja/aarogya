// Keeps the demo data across Cloud Run redeploys. The store stays on local disk (fast, synchronous); when
// DATA_BUCKET is set, a copy goes to Cloud Storage a few seconds after each change, and a new instance restores it
// before loading. Uploaded files (reports, PDFs, recordings) are copied once each.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const STORE = () => `store-${config.port}.json`;

const BUCKET = process.env.DATA_BUCKET || '';
// The store's name in the bucket. It was 'store.json' until 13 Dec 2026, when server instances from before the
// "only the newest instance writes" rule were found still alive and writing their old copy to that name every
// 30 seconds. They cannot be reached, so the name moved: they keep writing the old name and nothing reads it.
const STORE_KEY = 'store-v2.json';
const OLD_STORE_KEY = 'store.json';

/** First start with the new name: take the old name's copy. Two writers were alternating there (a live one and a
 * stale one), so it is read a few times over half a minute and the fullest copy is the live one. */
async function adoptOldStore() {
  let best = null;
  for (let i = 0; i < 4; i++) {
    const cur = await get(OLD_STORE_KEY).catch(() => null);
    if (cur && (!best || cur.length > best.length)) best = cur;
    if (i < 3) await new Promise((r) => setTimeout(r, 11000));
  }
  if (best) console.log(`[backup] moved to ${STORE_KEY}: adopted the fullest copy of ${OLD_STORE_KEY} (${best.length} bytes)`);
  return best;
}
const API = 'https://storage.googleapis.com';
let auth = null;
const uploaded = new Set();
const voiceSent = new Map(); // voice/<path> -> "size:mtime" when last copied (memory files grow, records are rewritten)

function walk(dir, base = dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const f = path.join(dir, name);
    const st = fs.statSync(f);
    if (st.isDirectory()) walk(f, base, out);
    else if (st.isFile()) out.push({ file: f, key: path.relative(base, f).split(path.sep).join('/'), sig: `${st.size}:${Math.round(st.mtimeMs)}` });
  }
  return out;
}
let timer = null;
let running = null;
let restoreFailed = false;
// Only the newest server instance may write to the bucket. During a deploy the old instance lives on for a while
// (and its timers keep saving): without this it wrote its older copy of the store over the new instance's, and
// people and consults made in between vanished (13 Dec 2026). Each instance signs leader.json when it starts;
// an instance that finds someone else's signature there has been replaced and never writes again.
const ME = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
let superseded = false;
let claimed = false;

async function claimLeader() {
  await put('leader.json', JSON.stringify({ id: ME, at: new Date().toISOString(), revision: process.env.K_REVISION || '' }), 'application/json');
  claimed = true;
}
async function stillLeader() {
  if (superseded) return false;
  if (!claimed) { await claimLeader(); return true; }
  const cur = await get('leader.json');
  let id = null;
  try { id = JSON.parse(cur.toString()).id; } catch { /* unreadable: carry on as leader */ }
  if (id && id !== ME) {
    superseded = true;
    console.log('[backup] a newer instance has taken over: this one stops writing to the bucket');
    return false;
  }
  return true;
} // the bucket could not be read at start: its copy is the only good one, leave it alone

export const backupEnabled = () => !!BUCKET;

async function token() {
  if (!auth) {
    const { GoogleAuth } = await import('google-auth-library');
    auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_write'] });
  }
  const t = await auth.getAccessToken();
  return typeof t === 'string' ? t : t?.token;
}

async function put(name, body, type = 'application/octet-stream') {
  const res = await fetch(`${API}/upload/storage/v1/b/${BUCKET}/o?uploadType=media&name=${encodeURIComponent(name)}`, {
    method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': type }, body,
  });
  if (!res.ok) throw new Error(`upload ${name}: ${res.status} ${(await res.text()).slice(0, 200)}`);
}

async function get(name) {
  const res = await fetch(`${API}/storage/v1/b/${BUCKET}/o/${encodeURIComponent(name)}?alt=media`, { headers: { Authorization: `Bearer ${await token()}` } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`download ${name}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function list(prefix) {
  const names = [];
  let pageToken = '';
  do {
    const res = await fetch(`${API}/storage/v1/b/${BUCKET}/o?prefix=${encodeURIComponent(prefix)}${pageToken ? `&pageToken=${pageToken}` : ''}`, { headers: { Authorization: `Bearer ${await token()}` } });
    if (!res.ok) throw new Error(`list: ${res.status}`);
    const j = await res.json();
    for (const o of j.items || []) names.push(o.name);
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return names;
}

/** Before the store loads: bring back store.json and the files from the bucket. */
export async function restore(dataDir) {
  if (!BUCKET) return;
  try {
    await claimLeader(); // from this moment the instance being replaced stops writing
    const store = (await get(STORE_KEY)) || (await adoptOldStore());
    if (!store) { console.log('[backup] nothing saved yet'); return; }
    fs.mkdirSync(path.join(dataDir, 'files'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, STORE()), store);
    const files = await list('files/');
    await Promise.all(files.map(async (name) => {
      const body = await get(name);
      if (body) { fs.writeFileSync(path.join(dataDir, name), body); uploaded.add(name); }
    }));
    // People's voice memory and records (voice/**), so a redeploy does not make Aarogya forget everyone.
    const voice = await list('voice/');
    await Promise.all(voice.map(async (name) => {
      const body = await get(name);
      if (!body) return;
      const f = path.join(dataDir, name);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, body);
      const st = fs.statSync(f);
      voiceSent.set(name, `${st.size}:${Math.round(st.mtimeMs)}`);
    }));
    console.log(`[backup] restored store.json, ${files.length} files and ${voice.length} voice memory files from gs://${BUCKET}`);
  } catch (e) {
    restoreFailed = true;
    console.error('[backup] restore failed, starting from seed data. Nothing will be copied to the bucket from this instance:', e.message);
  }
}

async function run(dataDir) {
  if (restoreFailed) return;
  if (!(await stillLeader())) return;
  const f = path.join(dataDir, STORE());
  if (fs.existsSync(f)) await put(STORE_KEY, fs.readFileSync(f), 'application/json');
  const dir = path.join(dataDir, 'files');
  if (fs.existsSync(dir)) {
    for (const name of fs.readdirSync(dir)) {
      const key = `files/${name}`;
      if (uploaded.has(key) || !fs.statSync(path.join(dir, name)).isFile()) continue;
      await put(key, fs.readFileSync(path.join(dir, name)));
      uploaded.add(key);
    }
  }
  for (const v of walk(path.join(dataDir, 'voice'), dataDir)) {
    if (voiceSent.get(v.key) === v.sig) continue;
    await put(v.key, fs.readFileSync(v.file));
    voiceSent.set(v.key, v.sig);
  }
}

/** After a save: copy to the bucket within a few seconds (one upload at a time). */
export function scheduleBackup(dataDir, delay = 3000) {
  if (!BUCKET) return;
  clearTimeout(timer);
  timer = setTimeout(() => { flush(dataDir).catch(() => {}); }, delay);
}

export async function flush(dataDir) {
  if (!BUCKET) return;
  clearTimeout(timer);
  if (running) await running.catch(() => {});
  running = run(dataDir).catch((e) => console.error('[backup]', e.message));
  await running;
  running = null;
}

/** Demo reset: forget which files were copied, so new ones go up again. */
export function forgetUploads() { uploaded.clear(); voiceSent.clear(); }
