// The doctor's live call lives here, outside React, so it survives moving between DocCall and the patient's
// summary (Doctor screen) during the call. One call at a time.
//
//   startCall({ cid, patientId })  → WebRTC (initiator) + MediaRecorder of both streams mixed
//   getCall(cid)                   → the running call or null
//   finishCall(cid)                → stop recording, hang up, upload the recording (→ server drafts) ; returns a promise
//   pendingUpload(cid)             → promise while the recording is uploading
import { api, subscribeLive } from '../../api.js';
import { startRtc, recordStream } from '../../call/rtc.js';

let current = null;
const uploads = new Map();
const listeners = new Set();

const notify = () => listeners.forEach((fn) => { try { fn(current); } catch { /* ignore */ } });
export function onCallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getCall(cid) {
  return current && current.cid === cid ? current : null;
}

export function pendingUpload(cid) {
  return uploads.get(cid) || null;
}

export function startCall({ cid, patientId }) {
  if (current && current.cid === cid) return current;
  if (current) teardown(current);
  const s = { cid, muted: false, speaker: false, conn: 'connecting', rtc: null, ctx: null, dest: null, recorder: null, startedAt: Date.now() };
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    s.ctx = new AC();
    s.ctx.resume?.().catch(() => {});
    s.dest = s.ctx.createMediaStreamDestination();
  } catch {
    s.ctx = null;
  }
  const mix = (stream) => {
    try {
      if (s.ctx && stream && stream.getAudioTracks().length) s.ctx.createMediaStreamSource(stream).connect(s.dest);
    } catch { /* ignore */ }
  };
  try {
    s.rtc = startRtc({
      consultId: cid, role: 'doctor', peerId: patientId, initiator: true,
      onState: (st) => { s.conn = st; notify(); },
      onRemoteStream: (remote) => { if (!s.remoteMixed) { s.remoteMixed = true; mix(remote); } },
    });
  } catch (e) {
    console.warn('[call] rtc', e);
    s.conn = 'failed';
  }
  s.poll = setInterval(() => {
    const local = s.rtc?.localStream?.();
    if (local) { clearInterval(s.poll); mix(local); }
  }, 150);
  try {
    s.recorder = s.dest ? recordStream(s.dest.stream) : null;
  } catch {
    s.recorder = null;
  }
  // The patient hangs up: finish on our side too (stop recording + upload), wherever the doctor is in the app.
  s.unsub = subscribeLive((ev) => {
    if (ev.consultId !== cid) return;
    if (ev.type === 'call.ended') finishCall(cid);
  }, 'doctor');
  current = s;
  notify();
  return s;
}

function teardown(s) {
  clearInterval(s.poll);
  try { s.unsub?.(); } catch { /* ignore */ }
  try { s.rtc?.hangup(); } catch { /* ignore */ }
  if (s.ctx) s.ctx.close().catch(() => {});
  if (current === s) current = null;
  notify();
}

export function setMuted(cid, muted) {
  const s = getCall(cid);
  if (!s) return;
  s.muted = muted;
  s.rtc?.setMuted(muted);
  notify();
}

export async function setSpeaker(cid, on) {
  const s = getCall(cid);
  if (!s) return;
  s.speaker = on;
  notify();
  await s.rtc?.setSpeaker(on);
}

/** Stop the recorder, hang up and upload the mixed recording. Safe to call more than once. */
export function finishCall(cid) {
  if (uploads.has(cid)) return uploads.get(cid);
  const s = getCall(cid);
  const p = (async () => {
    let blob = null;
    if (s) {
      clearInterval(s.poll);
      try { blob = s.recorder ? await s.recorder.stop() : null; } catch { blob = null; }
      teardown(s);
    }
    return api.upload(`/api/doctor/consults/${cid}/recording`, { audio: blob || undefined }, { role: 'doctor' });
  })();
  uploads.set(cid, p);
  p.catch(() => {}).finally(() => setTimeout(() => uploads.delete(cid), 0));
  return p;
}

/** Hang up without uploading (call never connected: missed / declined / cancelled while ringing). */
export function dropCall(cid) {
  const s = getCall(cid);
  if (s) teardown(s);
}
