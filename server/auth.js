// Accounts for the two sides of the app: doctors (PIN) and patients (phone + demo OTP).
//
// Tokens are 32 random bytes (64 hex characters), sent as `Authorization: Bearer <token>`. Only
// sha256(token) is kept: in the store (db.tokens, so a restart keeps people signed in) and in an
// in-memory cache. PINs are hashed with scrypt and a random salt (see store.hashPinSync). Wrong PINs and
// wrong OTP codes are rate-limited per subject and per IP: 5 wrong tries in a minute lock that key for 1 minute.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import * as store from './store.js';

const scrypt = promisify(crypto.scrypt);
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// Equal-length hex strings compared in constant time; false for anything malformed.
function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length % 2) return false;
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

// ---------- PINs ----------
export const isPin = (pin) => typeof pin === 'string' && /^\d{4}$/.test(pin);

export async function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  return { salt: salt.toString('hex'), hash: (await scrypt(String(pin), salt, 32)).toString('hex') };
}

export async function verifyPin(pin, stored) {
  if (!stored?.salt || !stored?.hash) return false;
  const got = (await scrypt(String(pin ?? ''), Buffer.from(stored.salt, 'hex'), 32)).toString('hex');
  return sameHex(got, stored.hash);
}

// ---------- tokens ----------
const cache = new Map(); // sha256(token) -> { hash, kind, subjectId, createdAt }

export function issueToken(kind, subjectId) {
  const token = crypto.randomBytes(32).toString('hex');
  const rec = { hash: sha256(token), kind, subjectId, createdAt: new Date().toISOString() };
  store.getDb().tokens.push(rec);
  store.save();
  cache.set(rec.hash, rec);
  return token;
}

function lookup(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return null;
  const hash = sha256(token);
  let rec = cache.get(hash);
  if (!rec) {
    rec = (store.getDb().tokens || []).find((t) => sameHex(t.hash, hash)) || null;
    if (rec) cache.set(hash, rec);
  }
  // The store may have been reset under the cache: the record must still be in it.
  if (rec && !store.getDb().tokens.includes(rec)) {
    cache.delete(hash);
    return null;
  }
  return rec && sameHex(rec.hash, hash) ? rec : null;
}

export function revokeToken(token) {
  const rec = lookup(token);
  if (!rec) return false;
  cache.delete(rec.hash);
  const db = store.getDb();
  db.tokens = db.tokens.filter((t) => t !== rec);
  store.save();
  return true;
}

// "Authorization: Bearer <token>" -> token, or null.
export function bearer(req) {
  const m = String(req.headers?.authorization || '').match(/^Bearer\s+(\S+)\s*$/i);
  return m ? m[1] : null;
}

const subject = (req, kind) => {
  const rec = lookup(bearer(req));
  if (!rec || rec.kind !== kind) return null;
  return kind === 'doctor' ? store.getDoctor(rec.subjectId) : store.getPatient(rec.subjectId);
};

// Express middleware: sets req.doctor, or answers 401.
export function requireDoctor(req, res, next) {
  const d = subject(req, 'doctor');
  if (!d) return res.status(401).json({ error: 'unauthorized' });
  req.doctor = d;
  next();
}

// Express middleware: sets req.patient, or answers 401.
export function requirePatient(req, res, next) {
  const p = subject(req, 'patient');
  if (!p) return res.status(401).json({ error: 'unauthorized' });
  req.patient = p;
  next();
}

// The signed-in patient for this request, or null (no token, an invalid one, or a doctor's token).
export const optionalPatient = (req) => subject(req, 'patient');
// Same for a doctor (used where either side may call, e.g. /api/checkin/start).
export const optionalDoctor = (req) => subject(req, 'doctor');

// ---------- rate limiting (wrong PINs / OTP codes) ----------
const LIMIT = 5;
const WINDOW_MS = 60 * 1000;
const LOCK_MS = 60 * 1000;
const failures = new Map(); // key -> { count, first, lockedUntil }

// Seconds until `keys` unlock, or 0 when none of them is locked.
export function lockedFor(keys) {
  const now = Date.now();
  let wait = 0;
  for (const k of keys) {
    const f = failures.get(k);
    if (f?.lockedUntil > now) wait = Math.max(wait, Math.ceil((f.lockedUntil - now) / 1000));
  }
  return wait;
}

export function recordFailure(keys) {
  const now = Date.now();
  for (const k of keys) {
    let f = failures.get(k);
    if (!f || now - f.first > WINDOW_MS || f.lockedUntil) f = { count: 0, first: now, lockedUntil: 0 };
    f.count += 1;
    if (f.count >= LIMIT) f.lockedUntil = now + LOCK_MS;
    failures.set(k, f);
  }
}

export const clearFailures = (keys) => keys.forEach((k) => failures.delete(k));

export const tooMany = (res, seconds) => res.status(429).set('Retry-After', String(seconds)).json({ error: 'too_many_attempts', retryAfter: seconds });

// ---------- patient OTP (demo: the code is returned to the caller instead of sent by SMS) ----------
const OTP_TTL_MS = 5 * 60 * 1000;
const otps = new Map(); // phone -> { hash: sha256(code), expires }

export function issueOtp(phone) {
  const code = String(crypto.randomInt(0, 10000)).padStart(4, '0');
  otps.set(phone, { hash: sha256(`${phone}:${code}`), expires: Date.now() + OTP_TTL_MS });
  return code;
}

// True once per issued code; a used or expired code is gone.
export function checkOtp(phone, code) {
  const o = otps.get(phone);
  if (!o || o.expires < Date.now()) {
    otps.delete(phone);
    return false;
  }
  if (typeof code !== 'string' && typeof code !== 'number') return false;
  const ok = sameHex(sha256(`${phone}:${String(code).trim()}`), o.hash);
  if (ok) otps.delete(phone);
  return ok;
}

// /api/demo/reset: every token and pending code is dropped (the store's tokens go with the reset).
export function clearAuth() {
  cache.clear();
  otps.clear();
}
