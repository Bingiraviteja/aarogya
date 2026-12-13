// WebRTC audio between the patient phone and the doctor phone, signalled over /ws.
//
//   const call = startRtc({ consultId, role: 'doctor', peerId: consult.patientId, initiator: true,
//                           onState: (s) => ..., onRemoteStream: (stream) => ... });
//   call.setMuted(true); call.setSpeaker(true); call.mixedStream() → MediaStream of both sides (for recording)
//   call.hangup();
//
// The doctor is the initiator (sends the offer once the patient answers); the patient answers offers.
// Messages: {type:'rtc', consultId, to, payload:{kind:'offer'|'answer'|'ice'|'bye', sdp|candidate}}
import { subscribeLive, sendLive, api } from '../api.js';

const STUN_ONLY = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

// STUN + our TURN relay (short-lived credentials from the server). Falls back to STUN only.
let iceCache = null; // { at, servers }
async function iceServers(role) {
  if (iceCache && Date.now() - iceCache.at < 30 * 60 * 1000) return iceCache.servers;
  try {
    const { iceServers: servers } = await api.get('/api/rtc/ice', { role });
    if (Array.isArray(servers) && servers.length) { iceCache = { at: Date.now(), servers }; return servers; }
  } catch { /* offline or old server */ }
  return STUN_ONLY;
}

export function startRtc({ consultId, role, peerId, initiator, onState, onRemoteStream }) {
  let pc = null;
  let local = null;
  let remote = null;
  let audioEl = null;
  let closed = false;
  let mixCtx = null;
  const pendingIce = [];
  const state = (s) => { if (!closed && onState) onState(s); };
  const send = (payload) => sendLive({ type: 'rtc', consultId, to: peerId, payload }, role);

  let pcReady = null;
  function ensurePc() {
    if (!pcReady) pcReady = setupPc();
    return pcReady;
  }

  async function setupPc() {
    pc = new RTCPeerConnection({ iceServers: await iceServers(role) });
    local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    local.getTracks().forEach((t) => pc.addTrack(t, local));
    pc.onicecandidate = (e) => { if (e.candidate) send({ kind: 'ice', candidate: e.candidate.toJSON() }); };
    pc.ontrack = (e) => {
      remote = e.streams[0] || new MediaStream([e.track]);
      if (!audioEl) {
        audioEl = new Audio();
        audioEl.autoplay = true;
        audioEl.playsInline = true;
      }
      audioEl.srcObject = remote;
      audioEl.play().catch(() => {});
      if (onRemoteStream) onRemoteStream(remote);
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') state('connected');
      else if (s === 'failed') state('failed');
      else if (s === 'disconnected') state('reconnecting');
    };
    return pc;
  }

  async function onSignal(ev) {
    if (ev.type !== 'rtc' || ev.consultId !== consultId || closed) return;
    const p = ev.payload || {};
    try {
      if (p.kind === 'offer') {
        await ensurePc();
        await pc.setRemoteDescription({ type: 'offer', sdp: p.sdp });
        while (pendingIce.length) await pc.addIceCandidate(pendingIce.shift()).catch(() => {});
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        send({ kind: 'answer', sdp: answer.sdp });
        state('connecting');
      } else if (p.kind === 'answer' && pc) {
        await pc.setRemoteDescription({ type: 'answer', sdp: p.sdp });
        while (pendingIce.length) await pc.addIceCandidate(pendingIce.shift()).catch(() => {});
      } else if (p.kind === 'ice') {
        if (pc && pc.remoteDescription) await pc.addIceCandidate(p.candidate).catch(() => {});
        else pendingIce.push(p.candidate);
      } else if (p.kind === 'ready' && initiator) {
        await offer();
      } else if (p.kind === 'bye') {
        state('ended');
        cleanup();
      }
    } catch (e) {
      console.warn('[rtc]', e);
      state('failed');
    }
  }

  async function offer() {
    await ensurePc();
    const o = await pc.createOffer({ offerToReceiveAudio: true });
    await pc.setLocalDescription(o);
    send({ kind: 'offer', sdp: o.sdp });
    state('connecting');
  }

  const unsub = subscribeLive(onSignal, role);
  // The answerer announces it is listening; the initiator offers on 'ready' (and also right away, in case
  // the answerer was already listening before we subscribed).
  (async () => {
    try {
      if (initiator) await offer();
      else { await ensurePc(); send({ kind: 'ready' }); }
    } catch (e) {
      console.warn('[rtc] start', e);
      state(e && e.name === 'NotAllowedError' ? 'mic-denied' : 'failed');
    }
  })();

  function cleanup() {
    if (closed) return;
    closed = true;
    unsub();
    try { pc && pc.close(); } catch { /* ignore */ }
    local && local.getTracks().forEach((t) => t.stop());
    if (audioEl) { audioEl.srcObject = null; }
    if (mixCtx) mixCtx.close().catch(() => {});
  }

  return {
    setMuted(m) { local && local.getAudioTracks().forEach((t) => { t.enabled = !m; }); },
    async setSpeaker(on) {
      // Phones route WebRTC audio to the earpiece or speaker by themselves; where setSinkId exists, pick a device.
      if (!audioEl || typeof audioEl.setSinkId !== 'function') return false;
      try {
        const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
        const target = on ? outs.find((d) => /speaker/i.test(d.label)) || outs[0] : outs.find((d) => d.deviceId === 'default') || outs[0];
        if (target) await audioEl.setSinkId(target.deviceId);
        return true;
      } catch { return false; }
    },
    /** Turn the other person's sound down or up (the interpreter ducks the call while it speaks). */
    setVolume(v) { if (audioEl) audioEl.volume = Math.max(0, Math.min(1, v)); },
    localStream: () => local,
    remoteStream: () => remote,
    /** Both sides mixed into one stream for MediaRecorder (doctor side records the call). */
    mixedStream() {
      if (!local) return null;
      const AC = window.AudioContext || window.webkitAudioContext;
      mixCtx = mixCtx || new AC();
      const dest = mixCtx.createMediaStreamDestination();
      mixCtx.createMediaStreamSource(local).connect(dest);
      if (remote && remote.getAudioTracks().length) mixCtx.createMediaStreamSource(remote).connect(dest);
      return dest.stream;
    },
    hangup() {
      try { send({ kind: 'bye' }); } catch { /* ignore */ }
      cleanup();
    },
  };
}

/** Pick a MediaRecorder mime type the browser supports (Safari: mp4, Chrome: webm/opus). */
export function recorderMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

/**
 * Record a MediaStream; returns {stop(): Promise<Blob|null>}.
 * Used by the doctor (call), RoomLive (room mic) and InVisit (patient phone in the room).
 */
export function recordStream(stream, { timeslice } = {}) {
  const mime = recorderMime();
  if (mime === null || !stream) return { stop: async () => null, chunks: [] };
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.start(timeslice || 1000);
  return {
    chunks,
    mime: rec.mimeType || mime,
    stop: () => new Promise((resolve) => {
      if (rec.state === 'inactive') return resolve(chunks.length ? new Blob(chunks, { type: rec.mimeType || mime }) : null);
      rec.onstop = () => resolve(chunks.length ? new Blob(chunks, { type: rec.mimeType || mime }) : null);
      rec.stop();
    }),
  };
}

/** Open the mic and record it (no call). Returns {stream, stop(): Promise<Blob|null>} or throws on denial. */
export async function recordMic(opts) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const r = recordStream(stream, opts);
  return {
    stream,
    chunks: r.chunks,
    stop: async () => { const b = await r.stop(); stream.getTracks().forEach((t) => t.stop()); return b; },
  };
}
