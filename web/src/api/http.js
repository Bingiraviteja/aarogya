import { getChoice } from '../lib/langChoice.js';
// Real API client for the server's /api/* (SPEC section 5, SPEC_V3 "API additions").
// Every method throws ApiError on a non-2xx response; `code` carries the server's `error` string
// (e.g. "key_not_set", "tts_unsupported"). No connection is status 0 with code "network"; a request that
// takes longer than its time limit is status 0 with code "timeout", so no screen waits forever.
//
// Sign-in: the doctor's and the patient's bearer tokens live in ./auth.js. Doctor-only calls send the doctor's
// token; a 401 on one of them clears it and tells the doctor screen to show sign-in again.
import { auth } from './auth.js';

export class ApiError extends Error {
  constructor(status, code) {
    super(code || `HTTP ${status}`);
    this.status = status;
    this.code = code;
  }
}

const LIMIT_MS = 30000;

async function request(path, { method = 'GET', body, form, limit = LIMIT_MS, as } = {}) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const init = { method, signal: ctrl?.signal, headers: {} };
  if (form) init.body = form;
  else if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const token = as === 'doctor' ? auth.doctorToken() : as === 'patient' ? auth.patientToken() : null;
  if (token) init.headers.authorization = `Bearer ${token}`;
  let timedOut = false;
  const timer = ctrl && setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, limit);
  let res;
  let data;
  try {
    res = await fetch(path, init);
    data = await res.json().catch(() => null);
  } catch {
    throw new ApiError(0, timedOut ? 'timeout' : 'network');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    if (res.status === 401 && as) auth.expired(as);
    throw new ApiError(res.status, data?.error);
  }
  return data;
}

const EXT = { 'audio/webm': 'webm', 'audio/mp4': 'mp4', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/mpeg': 'mp3' };
const D = { as: 'doctor' };
const P = { as: 'patient' };

export const http = {
  health: () => request('/api/health'),
  warm: () => request('/api/warm', { method: 'POST' }).catch(() => null),

  stt(blob) {
    const type = (blob.type || 'audio/webm').split(';')[0];
    const form = new FormData();
    form.append('audio', blob, `speech.${EXT[type] || 'webm'}`);
    return request('/api/stt', { method: 'POST', form });
  },
  tts: (text, language) => request('/api/tts', { method: 'POST', body: { text, language } }),

  // `known`: the signed-in patient is talking (from My health), so the conversation already knows them.
  session: (kiosk, known = false) => request('/api/session', { method: 'POST', body: { kiosk: Boolean(kiosk), preferredLanguage: getChoice() }, ...(known ? P : {}) }),
  turn: (payload, known = false) => request('/api/turn', { method: 'POST', body: { ...payload, preferredLanguage: getChoice() }, limit: 45000, ...(known ? P : {}) }),
  sampleConversation: () => request('/api/sample-conversation'),

  // ---- doctor ----
  doctors: () => request('/api/doctors'),
  doctorSignup: (form) => request('/api/doctor/signup', { method: 'POST', body: form }),
  doctorLogin: (doctorId, pin) => request('/api/doctor/login', { method: 'POST', body: { doctorId, pin } }),
  doctorLogout: () => request('/api/doctor/logout', { method: 'POST', ...D }).catch(() => null),
  queue: () => request('/api/queue', D),
  visit: (id) => request(`/api/visits/${id}`, D),
  patient: (id) => request(`/api/patients/${encodeURIComponent(id)}`, D),
  markPlayed: (id) => request(`/api/visits/${id}/played`, { method: 'POST', ...D }),
  feedback: (id, accurate, note) => request(`/api/visits/${id}/feedback`, { method: 'POST', body: { accurate, note }, ...D }),
  addPrescription: (id, rx) => request(`/api/visits/${id}/prescriptions`, { method: 'POST', body: rx, ...D }),
  alerts: () => request('/api/alerts', D),
  resolveAlert: (id) => request(`/api/alerts/${id}/resolve`, { method: 'POST', ...D }),
  urgentCount: () => request('/api/urgent-count', D),
  checkinStart: (prescriptionId) => request('/api/checkin/start', { method: 'POST', body: { prescriptionId }, ...D }),
  checkinTurn: (payload, as = 'doctor') => request('/api/checkin/turn', { method: 'POST', body: payload, as }),
  ring: (phone) => request('/api/demo/ring', { method: 'POST', body: { phone } }),

  // ---- patient (My health) ----
  patientOtp: (phone) => request('/api/patient/otp', { method: 'POST', body: { phone } }),
  patientLogin: (phone, code) => request('/api/patient/login', { method: 'POST', body: { phone, code } }),
  me: () => request('/api/me', P),
  dose: (prescriptionId, slot, status) => request('/api/me/dose', { method: 'POST', body: { prescriptionId, slot, status }, ...P }),
  ringLater: () => request('/api/me/ring/later', { method: 'POST', ...P }).catch(() => null),
  patientLogout: () => request('/api/patient/logout', { method: 'POST', ...P }).catch(() => null),
  answerCheckin: (prescriptionId) => request('/api/me/checkin/answer', { method: 'POST', body: { prescriptionId }, ...P }),
};
