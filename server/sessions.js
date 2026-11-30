// In-memory conversation state, one entry per session. Sessions expire after 2 hours idle.
import crypto from 'node:crypto';

const sessions = new Map();
const TTL_MS = 2 * 60 * 60 * 1000;

export function createSession(kind, data = {}) {
  const id = crypto.randomUUID();
  const s = { id, kind, createdAt: new Date().toISOString(), touchedAt: Date.now(), messages: [], ...data };
  sessions.set(id, s);
  return s;
}

export function getSession(id, kind) {
  const s = sessions.get(id);
  if (!s || (kind && s.kind !== kind)) return null;
  s.touchedAt = Date.now();
  return s;
}

setInterval(() => {
  const cutoff = Date.now() - TTL_MS;
  for (const [id, s] of sessions) if (s.touchedAt < cutoff) sessions.delete(id);
}, 10 * 60 * 1000).unref();
