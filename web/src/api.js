// Fetch wrapper, auth tokens, live events (websocket) and data hooks.
//
//   import { api, useResource, useLive, auth } from '../../api.js';
//   const { data, error, loading, refetch } = useResource(`/api/consults/${cid}`, { live: ['consult.updated'] });
//   useLive(['call.ringing'], (ev) => ...);
//   await api.post(`/api/consults/${cid}/consent`, { record: true });
//   await api.upload(`/api/consults/${cid}/reports`, { file, name: 'Blood test report' });
//
// Tokens are kept per role (patient / doctor / desk) so one browser can be the patient in one tab and the
// doctor in another. The role used for a request is taken from the current path (/doctor → doctor, /desk → desk).
import { useCallback, useEffect, useRef, useState } from 'react';

const KEY = (role) => `aarogya.token.${role}`;
const USER_KEY = (role) => `aarogya.user.${role}`;

function safeGet(k) {
  try { return localStorage.getItem(k); } catch { return null; }
}
function safeSet(k, v) {
  try { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ }
}

/** Which role the current page acts as. */
export function currentRole(pathname = typeof location !== 'undefined' ? location.pathname : '/') {
  if (pathname.startsWith('/doctor')) return 'doctor';
  if (pathname.startsWith('/desk')) return 'desk';
  return 'patient';
}

export const auth = {
  token(role = currentRole()) {
    return safeGet(KEY(role));
  },
  user(role = currentRole()) {
    try { return JSON.parse(safeGet(USER_KEY(role)) || 'null'); } catch { return null; }
  },
  set(role, token, user) {
    safeSet(KEY(role), token);
    if (user !== undefined) safeSet(USER_KEY(role), user ? JSON.stringify(user) : null);
    authListeners.forEach((fn) => fn(role));
    reconnect(role);
  },
  setUser(role, user) {
    safeSet(USER_KEY(role), user ? JSON.stringify(user) : null);
    authListeners.forEach((fn) => fn(role));
  },
  signOut(role = currentRole()) {
    const t = safeGet(KEY(role));
    if (t) fetch('/api/auth/signout', { method: 'POST', headers: { Authorization: `Bearer ${t}` } }).catch(() => {});
    safeSet(KEY(role), null);
    safeSet(USER_KEY(role), null);
    authListeners.forEach((fn) => fn(role));
    closeSocket(role);
  },
  signedIn(role = currentRole()) {
    return !!safeGet(KEY(role));
  },
};
const authListeners = new Set();
export function onAuthChange(fn) {
  authListeners.add(fn);
  return () => authListeners.delete(fn);
}

export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function request(method, url, body, { role, raw = false, signal } = {}) {
  const r = role || currentRole();
  const headers = {};
  const token = auth.token(r);
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, { method, headers, body: payload, signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError(0, 'No internet connection. Try again.');
  }
  if (raw) return res;
  const type = res.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    if (res.status === 401 && token) {
      // Token no longer valid (server reset with a fresh store): forget it so the guard sends us to sign in.
      auth.signOut(r);
    }
    throw new ApiError(res.status, (data && data.error) || `Request failed (${res.status})`, data);
  }
  return data;
}

export const api = {
  get: (url, opts) => request('GET', url, undefined, opts),
  post: (url, body = {}, opts) => request('POST', url, body, opts),
  put: (url, body = {}, opts) => request('PUT', url, body, opts),
  patch: (url, body = {}, opts) => request('PATCH', url, body, opts),
  del: (url, opts) => request('DELETE', url, undefined, opts),
  /** Multipart upload: fields may include File/Blob values. */
  upload(url, fields = {}, opts) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined || v === null) continue;
      if (v instanceof Blob) fd.append(k, v, v.name || `${k}.${(v.type.split('/')[1] || 'bin').split(';')[0]}`);
      else fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    }
    return request('POST', url, fd, opts);
  },
  raw: (method, url, body, opts) => request(method, url, body, { ...opts, raw: true }),
};

/** URL for a protected file (/api/files/...) usable in <audio src>, <img src>, <a href>. */
export function fileUrl(url, { role, download } = {}) {
  if (!url) return null;
  if (!url.startsWith('/api/files/')) return url;
  const t = auth.token(role || currentRole());
  const q = new URLSearchParams();
  if (t) q.set('t', t);
  if (download) q.set('download', download);
  return `${url}${url.includes('?') ? '&' : '?'}${q}`;
}

// ------------------------------------------------------------------ websocket (one per role)
const sockets = {}; // role -> { ws, listeners:Set, retry, timer, closed }

function socketFor(role) {
  if (!sockets[role]) sockets[role] = { ws: null, listeners: new Set(), retry: 0, timer: null, closed: false, status: 'idle', opens: 0, lastMsg: 0 };
  return sockets[role];
}

function connect(role) {
  const s = socketFor(role);
  if (s.ws && (s.ws.readyState === 0 || s.ws.readyState === 1)) return s;
  const token = auth.token(role);
  const q = token ? `token=${encodeURIComponent(token)}` : role === 'desk' ? 'desk=1' : null;
  if (!q || typeof WebSocket === 'undefined') return s;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?${q}`);
  s.ws = ws;
  s.closed = false;
  s.status = 'connecting';
  ws.onopen = () => {
    s.retry = 0;
    s.status = 'open';
    s.lastMsg = Date.now();
    // again = this is a reconnect: events sent while we were away are gone, so data hooks re-read the server.
    const again = s.opens++ > 0;
    [...s.listeners].forEach((fn) => { try { fn({ type: '__open', again }); } catch (e) { console.error(e); } });
  };
  ws.onmessage = (m) => {
    s.lastMsg = Date.now();
    let ev;
    try { ev = JSON.parse(m.data); } catch { return; }
    s.listeners.forEach((fn) => { try { fn(ev); } catch (e) { console.error(e); } });
  };
  ws.onclose = (e) => {
    s.status = 'closed';
    if (s.ws === ws) s.ws = null;
    if (s.closed || e.code === 4001) return;
    if (!s.listeners.size) return;
    const wait = Math.min(5000, 500 * 2 ** s.retry++);
    clearTimeout(s.timer);
    s.timer = setTimeout(() => connect(role), wait);
  };
  ws.onerror = () => { /* onclose handles retry */ };
  return s;
}

function closeSocket(role) {
  const s = sockets[role];
  if (!s) return;
  s.closed = true;
  clearTimeout(s.timer);
  try { s.ws?.close(); } catch { /* ignore */ }
  s.ws = null;
}

function reconnect(role) {
  const s = sockets[role];
  if (!s) return;
  closeSocket(role);
  if (s.listeners.size) connect(role);
}

// A phone that sleeps or puts the app in the background loses its socket without being told. Every 20 s we ping;
// a socket that has said nothing for 45 s is closed so it reconnects. When the app comes back to the front, or the
// network returns, every socket is checked at once and the data hooks re-read the server.
function checkSocket(role, quick) {
  const s = sockets[role];
  if (!s || s.closed || !s.listeners.size) return;
  if (!s.ws || s.ws.readyState > 1) {
    s.retry = 0;
    clearTimeout(s.timer);
    connect(role);
    return;
  }
  if (s.ws.readyState !== 1) return;
  const ws = s.ws;
  const asked = Date.now();
  try { ws.send(JSON.stringify({ type: 'ping' })); } catch { /* closing */ }
  const dead = () => { if (s.ws === ws && s.lastMsg < asked) { try { ws.close(); } catch { /* ignore */ } } };
  if (quick) setTimeout(dead, 4000);
  else if (Date.now() - s.lastMsg > 45000) dead();
}

function wake() {
  for (const role of Object.keys(sockets)) {
    const s = sockets[role];
    checkSocket(role, true);
    [...s.listeners].forEach((fn) => { try { fn({ type: '__resume' }); } catch (e) { console.error(e); } });
  }
}

if (typeof window !== 'undefined') {
  setInterval(() => { for (const role of Object.keys(sockets)) checkSocket(role, false); }, 20000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
  window.addEventListener('online', wake);
  window.addEventListener('pageshow', (e) => { if (e.persisted) wake(); });
}

const CATCH_UP = (ev) => (ev.type === '__open' && ev.again) || ev.type === '__resume';

/** Run cb when the live connection comes back after a gap, or the app returns to the front. */
export function useCatchUp(cb, role) {
  const cbRef = useRef(cb);
  cbRef.current = cb;
  const r = role || currentRole();
  useEffect(() => subscribeLive((ev) => { if (CATCH_UP(ev)) cbRef.current(ev); }, r), [r]);
}

/** Subscribe to every live event for a role. Returns an unsubscribe function. */
export function subscribeLive(fn, role = currentRole()) {
  const s = socketFor(role);
  s.listeners.add(fn);
  connect(role);
  return () => {
    s.listeners.delete(fn);
    if (!s.listeners.size) {
      setTimeout(() => { if (!s.listeners.size) closeSocket(role); }, 3000);
    }
  };
}

/** Send a message over the live socket (used by call/rtc.js for WebRTC signalling). */
export function sendLive(msg, role = currentRole()) {
  const s = connect(role);
  if (s.ws && s.ws.readyState === 1) {
    s.ws.send(JSON.stringify(msg));
    return true;
  }
  // queue until open
  const once = (ev) => {
    if (ev.type === '__open') {
      s.listeners.delete(once);
      s.ws?.send(JSON.stringify(msg));
    }
  };
  s.listeners.add(once);
  return false;
}

/**
 * useLive(['consult.updated', 'call.ringing'], (event) => ..., { consultId, role })
 * eventTypes: array of types, or '*' for all. Reconnects automatically.
 */
export function useLive(eventTypes, cb, { consultId, orderId, role } = {}) {
  const cbRef = useRef(cb);
  cbRef.current = cb;
  const types = Array.isArray(eventTypes) ? eventTypes.join(',') : eventTypes;
  const r = role || currentRole();
  useEffect(() => {
    if (!types) return undefined;
    const list = types === '*' ? null : types.split(',');
    return subscribeLive((ev) => {
      if (ev.type === '__open' || ev.type === '__resume' || ev.type === 'hello' || ev.type === 'pong') return;
      if (list && !list.includes(ev.type)) return;
      if (consultId && ev.consultId && ev.consultId !== consultId) return;
      if (orderId && ev.orderId && ev.orderId !== orderId) return;
      cbRef.current(ev);
    }, r);
  }, [types, consultId, orderId, r]);
}

/**
 * useResource(url, { live: ['consult.updated'], role, poll })
 * → { data, error, loading, refetch, setData }. url null/false = idle.
 * With `live`, refetches whenever a matching event arrives (filtered to the same consult/order id
 * when the url contains one).
 */
export function useResource(url, { live, role, poll } = {}) {
  const [state, setState] = useState({ data: undefined, error: null, loading: !!url });
  const urlRef = useRef(url);
  urlRef.current = url;
  const seq = useRef(0);

  const refetch = useCallback(async () => {
    const u = urlRef.current;
    if (!u) return undefined;
    const my = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await api.get(u, { role });
      if (my === seq.current) setState({ data, error: null, loading: false });
      return data;
    } catch (error) {
      if (my === seq.current) setState((s) => ({ data: s.data, error, loading: false }));
      return undefined;
    }
  }, [role]);

  useEffect(() => {
    if (!url) {
      setState({ data: undefined, error: null, loading: false });
      return undefined;
    }
    setState({ data: undefined, error: null, loading: true });
    refetch();
    if (!poll) return undefined;
    const t = setInterval(refetch, poll);
    return () => clearInterval(t);
  }, [url, refetch, poll]);

  const idMatch = /\/(c_[a-z0-9]+|o_[a-z0-9]+)/.exec(url || '');
  useLive(live || [], () => refetch(), {
    role,
    consultId: idMatch && idMatch[1].startsWith('c_') ? idMatch[1] : undefined,
    orderId: idMatch && idMatch[1].startsWith('o_') ? idMatch[1] : undefined,
  });

  // Events missed while the socket was down never arrive: re-read after a reconnect or when the app comes back.
  const hasLive = !!(live && live.length);
  useEffect(() => {
    if (!hasLive || !url) return undefined;
    return subscribeLive((ev) => { if (CATCH_UP(ev)) refetch(); }, role || currentRole());
  }, [hasLive, url, role, refetch]);

  const setData = useCallback((d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })), []);
  return { ...state, refetch, setData };
}

// ------------------------------------------------------------------ web push
function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** Ask for notification permission and register this device for push (best effort). */
export async function enablePush(role = currentRole()) {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !auth.token(role)) return false;
    const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (perm !== 'granted') return false;
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 4000))]);
    if (!reg) return false;
    const { publicKey } = await api.get('/api/push/key', { role });
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
    await api.post('/api/push/subscribe', { subscription: sub.toJSON() }, { role });
    return true;
  } catch (e) {
    console.warn('[push]', e.message);
    return false;
  }
}
