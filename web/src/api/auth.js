// Who is signed in on this device: the doctor (doctor side) and the patient (My health), each a bearer token
// plus the profile the server returned. Kept in localStorage so a reload stays signed in; every read and
// write is guarded (private windows can refuse storage), and the app still works for the tab's lifetime.
import { useEffect, useState } from 'react';

const KEYS = { doctor: 'aarogya.doctor', patient: 'aarogya.patient' };
const mem = {};
const listeners = new Set();

function read(side) {
  if (side in mem) return mem[side];
  try {
    mem[side] = JSON.parse(localStorage.getItem(KEYS[side]) || 'null');
  } catch {
    mem[side] = null;
  }
  return mem[side];
}

function write(side, value) {
  mem[side] = value;
  try {
    if (value) localStorage.setItem(KEYS[side], JSON.stringify(value));
    else localStorage.removeItem(KEYS[side]);
  } catch {
    /* storage unavailable: kept in memory only */
  }
  listeners.forEach((fn) => fn(side));
}

export const auth = {
  doctorToken: () => read('doctor')?.token || null,
  patientToken: () => read('patient')?.token || null,
  doctor: () => read('doctor')?.doctor || null,
  patient: () => read('patient')?.patient || null,
  /** { token, doctor } or { token, patient } from a sign-in response. */
  signIn: (side, session) => write(side, session),
  signOut: (side) => write(side, null),
  /** A 401: the server no longer knows this token (restart, sign-out elsewhere). */
  expired: (side) => read(side) && write(side, null),
  update: (side, patch) => read(side) && write(side, { ...read(side), ...patch }),
};

/** The signed-in session for one side, re-rendering when it changes (sign-in, sign-out, a 401). */
export function useAuth(side) {
  const [value, setValue] = useState(() => read(side));
  useEffect(() => {
    const on = (s) => s === side && setValue(read(side));
    listeners.add(on);
    return () => listeners.delete(on);
  }, [side]);
  return value;
}
