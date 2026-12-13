// The doctor's live call lives here, outside React, so it survives moving between DocCall and the patient's
// summary (Doctor screen) during the call. One call at a time.
//
//   startCall({ cid, patientId })  → WebRTC (initiator) + three recordings started at the same moment: both sides
//                                    mixed (for the patient to play back), the doctor alone, the patient alone.
//                                    The two separate ones are what let Aarogya tell who said what when it writes
//                                    the summary and the prescription draft.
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
    s.destDoctor = s.ctx.createMediaStreamDestination();
    s.destPatient = s.ctx.createMediaStreamDestination();
  } catch {
    s.ctx = null;
  }
  // side: 'doctor' (this phone's microphone) or 'patient' (what arrives from the other phone)
  const mix = (stream, side) => {
    try {
      if (!s.ctx || !stream || !stream.getAudioTracks().length) return;
      const src = s.ctx.createMediaStreamSource(stream);
      src.connect(s.dest);
      src.connect(side === 'doctor' ? s.destDoctor : s.destPatient);
    } catch { /* ignore */ }
  };
  try {
    s.rtc = startRtc({
      consultId: cid, role: 'doctor', peerId: patientId, initiator: true,
      onState: (st) => { s.conn = st; notify(); },
      onRemoteStream: (remote) => { if (!s.remoteMixed) { s.remoteMixed = true; mix(remote, 'patient'); } },
    });
  } catch (e) {
    console.warn('[call] rtc', e);
    s.conn = 'failed';
  }
  s.poll = setInterval(() => {
    const local = s.rtc?.localStream?.();
    if (local) { clearInterval(s.poll); mix(local, 'doctor'); }
  }, 150);
  const rec = (dest) => { try { return dest ? recordStream(dest.stream) : null; } catch { return null; } };
  s.recorder = rec(s.dest);
  s.recDoctor = rec(s.destDoctor);
  s.recPatient = rec(s.destPatient);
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
    let doctor = null;
    let patient = null;
    if (s) {
      clearInterval(s.poll);
      const stop = async (r) => { try { return r ? await r.stop() : null; } catch { return null; } };
      [blob, doctor, patient] = await Promise.all([stop(s.recorder), stop(s.recDoctor), stop(s.recPatient)]);
      teardown(s);
    }
    return api.upload(`/api/doctor/consults/${cid}/recording`,
      { audio: blob || undefined, audio_doctor: doctor || undefined, audio_patient: patient || undefined, durationSec: s ? Math.round((Date.now() - s.startedAt) / 1000) : undefined },
      { role: 'doctor' });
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
