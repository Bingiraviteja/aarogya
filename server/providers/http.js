// HTTPS with long-lived keep-alive connections, shared by every provider.
//
// Why: Node's fetch drops an idle connection after 4 s. A patient talks for longer than that between turns,
// so every model and speech call used to open a new TLS connection first, which measured 0.4-1.2 s on a
// home connection (135-230 ms warm vs 540-1330 ms after a 6 s pause). One agent that keeps sockets open
// (the providers keep them for at least 30 s) removes that from every turn.
import https from 'node:https';

export const agent = new https.Agent({ keepAlive: true, keepAliveMsecs: 10000, maxSockets: 32, maxFreeSockets: 16, scheduling: 'lifo' });

export class HttpError extends Error {
  constructor(status, body, provider) {
    super(body?.error?.message || body?.message || body?.detail?.message || (typeof body?.detail === 'string' ? body.detail : null) || `${provider || 'provider'} HTTP ${status}`);
    this.status = status;
    this.code = body?.error?.code || body?.code;
    this.provider = provider;
  }
}

// Low-level request. Resolves with the response (a readable stream) as soon as headers arrive.
export function request(url, { method = 'POST', headers = {}, body = null, timeoutMs = 30000, signal = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({ host: u.hostname, port: u.port || 443, path: u.pathname + u.search, method, headers, agent }, (res) => {
      clearTimeout(timer);
      res.setTimeout?.(timeoutMs, () => res.destroy(new Error('timeout')));
      resolve(res);
    });
    const timer = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), timeoutMs);
    req.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    signal?.addEventListener?.('abort', () => req.destroy(Object.assign(new Error('aborted'), { code: 'ABORTED' })), { once: true });
    if (body) req.write(body);
    req.end();
  });
}

export async function readAll(res) {
  const parts = [];
  for await (const c of res) parts.push(c);
  return Buffer.concat(parts);
}

// JSON in, JSON out. Throws HttpError on a non-2xx status.
export async function postJSON(url, payload, { headers = {}, timeoutMs, provider } = {}) {
  const body = Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload));
  const res = await request(url, { headers: { 'content-type': 'application/json', 'content-length': body.length, ...headers }, body, timeoutMs });
  const buf = await readAll(res);
  let json = null;
  try {
    json = JSON.parse(buf.toString('utf8'));
  } catch {
    /* not JSON */
  }
  if (res.statusCode < 200 || res.statusCode >= 300) throw new HttpError(res.statusCode, json, provider);
  return json;
}

// Opens (and keeps) a connection to a host so the next real call skips the TLS handshake.
// Any response, even a 404, leaves a warm socket in the agent's pool.
const warmedAt = new Map();
export function warm(host, sockets = 2) {
  const last = warmedAt.get(host) || 0;
  if (Date.now() - last < 20000) return;
  warmedAt.set(host, Date.now());
  for (let i = 0; i < sockets; i++) {
    request(`https://${host}/`, { method: 'GET', timeoutMs: 5000 })
      .then((res) => res.resume())
      .catch(() => {});
  }
}
