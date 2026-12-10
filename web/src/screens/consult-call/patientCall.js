// The patient's live call lives here, outside React, so the audio keeps going while the patient minimises the
// call or adds a report (InCall unmounts) and comes back. Mirrors doctor-rx/callSession.js on the doctor phone.
//
//   joinCall({ cid, doctorId })   → WebRTC (answerer) for this consult; reuses the running one
//   getPatientCall(cid)           → { cid, state, muted, speaker, rtc } or null
//   onPatientCall(fn)             → fn(current) on every change; returns unsubscribe
//   setCallMuted / setCallSpeaker
//   leaveCall(cid)                → hang up (patient ends, or the call is over on the server)
import { subscribeLive } from '../../api.js';
import { startRtc } from '../../call/rtc.js';

let current = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => { try { fn(current); } catch { /* ignore */ } });

export function onPatientCall(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getPatientCall(cid) {
  return current && current.cid === cid ? current : null;
}

export function joinCall({ cid, doctorId }) {
  if (current && current.cid === cid) return current;
  if (current) leaveCall(current.cid);
  const s = { cid, state: null, muted: false, speaker: false, rtc: null, unsub: null };
  current = s;
  // The call is over (doctor hung up, ended elsewhere): drop the audio wherever the patient is in the app.
  s.unsub = subscribeLive((ev) => {
    if (ev.consultId !== cid) return;
    const status = ev.data?.status;
    if (ev.type === 'call.ended' || ev.type === 'call.missed' || (status && status !== 'in_call')) leaveCall(cid);
  }, 'patient');
  try {
    s.rtc = startRtc({
      consultId: cid, role: 'patient', peerId: doctorId, initiator: false,
      onState: (st) => {
        s.state = st;
        if (st === 'ended') leaveCall(cid);
        else notify();
      },
    });
  } catch (e) {
    console.warn('[call] rtc', e);
    s.state = 'failed';
  }
  notify();
  return s;
}

export function setCallMuted(cid, muted) {
  const s = getPatientCall(cid);
  if (!s) return;
  s.muted = muted;
  s.rtc?.setMuted(muted);
  notify();
}

export async function setCallSpeaker(cid, on) {
  const s = getPatientCall(cid);
  if (!s) return;
  s.speaker = on;
  notify();
  await s.rtc?.setSpeaker(on);
}

export function leaveCall(cid) {
  const s = getPatientCall(cid);
  if (!s) return;
  current = null;
  try { s.unsub?.(); } catch { /* ignore */ }
  try { s.rtc?.hangup(); } catch { /* ignore */ }
  notify();
}
