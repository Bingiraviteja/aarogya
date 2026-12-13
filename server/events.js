// WebSocket hub: per-user channels, emit(userIds, event), WebRTC signalling relay.
// Channels are user ids (patients 'p_*', doctors 'd_*') plus 'desk' for the reception desk.
import { WebSocketServer } from 'ws';

const clients = new Map(); // channel -> Set<ws>
const listeners = new Set(); // server-side listeners (sim, push) — fn(channel, event)
let resolveToken = () => null;

export function setTokenResolver(fn) {
  resolveToken = fn;
}

function join(channel, ws) {
  if (!clients.has(channel)) clients.set(channel, new Set());
  clients.get(channel).add(ws);
}

function leave(channel, ws) {
  const set = clients.get(channel);
  if (!set) return;
  set.delete(ws);
  if (!set.size) clients.delete(channel);
}

/** Is there at least one live socket for this user? */
export function isConnected(userId) {
  const set = clients.get(userId);
  if (!set) return false;
  for (const ws of set) if (ws.readyState === 1) return true;
  return false;
}

const lastSeen = new Map(); // userId -> ms when their last socket closed

/** Connected now, or was until a moment ago (a phone that locked, or a page change that reopens the socket). */
export function seenWithin(userId, ms) {
  if (isConnected(userId)) return true;
  const t = lastSeen.get(userId);
  return !!t && Date.now() - t < ms;
}

export function onEmit(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * emit(['p_ravi', 'd_suresh'], { type: 'consult.updated', consultId, data })
 * Undefined/null ids are skipped; duplicates are sent once.
 */
export function emit(userIds, event) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean))];
  const msg = JSON.stringify({ ...event, at: new Date().toISOString() });
  for (const id of ids) {
    for (const fn of listeners) {
      try { fn(id, event); } catch (e) { console.error('[events] listener', e); }
    }
    const set = clients.get(id);
    if (!set) continue;
    for (const ws of set) if (ws.readyState === 1) ws.send(msg);
  }
}

export function attachWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/voice' || url.pathname === '/interpret') return; // server/voice-live.js, server/voice-interpret.js
    if (url.pathname !== '/ws') return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => {
      const token = url.searchParams.get('token');
      const session = token ? resolveToken(token) : null;
      const channels = [];
      if (session) channels.push(session.role === 'desk' ? 'desk' : session.userId);
      else if (url.searchParams.get('desk') === '1') channels.push('desk');
      if (!channels.length) {
        ws.close(4001, 'unauthorised');
        return;
      }
      ws.session = session;
      ws.isAlive = true;
      for (const c of channels) join(c, ws);
      ws.send(JSON.stringify({ type: 'hello', channels }));
      if (session?.role === 'doctor') emit(['__presence'], { type: 'doctor.presence', data: { doctorId: session.userId, online: true } });
      ws.on('pong', () => { ws.isAlive = true; });
      ws.on('message', (raw) => {
        let msg;
        try { msg = JSON.parse(String(raw)); } catch { return; }
        if (msg.type === 'ping') return ws.send(JSON.stringify({ type: 'pong' }));
        if (msg.type === 'rtc' && session && msg.to) {
          // WebRTC signalling relay: {type:'rtc', consultId, to, payload} → delivered to `to` with `from`.
          const out = JSON.stringify({ type: 'rtc', consultId: msg.consultId, from: session.userId, payload: msg.payload });
          const set = clients.get(msg.to);
          if (set) for (const peer of set) if (peer.readyState === 1) peer.send(out);
        }
      });
      ws.on('close', () => {
        for (const c of channels) { leave(c, ws); lastSeen.set(c, Date.now()); }
        if (session?.role === 'doctor') emit(['__presence'], { type: 'doctor.presence', data: { doctorId: session.userId, online: isConnected(session.userId) } });
      });
    });
  });
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch { /* closed */ }
    }
  }, 25000);
  beat.unref();
  return wss;
}

export function closeAll() {
  for (const set of clients.values()) for (const ws of set) try { ws.terminate(); } catch { /* ignore */ }
  clients.clear();
}
