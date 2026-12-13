// The interpreter on an ONLINE call (the in-clinic one lives on the visit screen, hospital/InVisit.jsx: one phone
// on the table). Here each phone sends its own microphone and plays the other person in its own language; the
// call's own sound is turned down while Aarogya speaks. Either person can ask for it; the other phone then joins
// by itself (the consult says `interpreting`). Offered only when the two do not share a language, or with
// ?interpret=1 to try it. Never tried on real phones together with a call as of 13 Dec 2026: treat as a prototype.
import React, { useEffect, useState } from 'react';
import { useResource } from '../api.js';
import { langName } from '../i18n/index.js';
import { startInterpreter } from './interpret.js';
import { C } from '../ui/index.js';

export const TERP_LANGS = ['English', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi', 'Urdu', 'Odia'];

/** "Doctor speaks … · Patient speaks …" — the app suggests the pair; either can be changed before starting. */
export function LangPair({ doctor, patient, onChange }) {
  const sel = { minHeight: 44, flex: 1, minWidth: 0, padding: '0 8px', borderRadius: 10, border: `1px solid ${C.border}`, background: C.white, fontFamily: 'inherit', fontSize: 14, color: C.text };
  const opts = (cur) => [...new Set([cur, ...TERP_LANGS])].map((l) => <option key={l} value={l}>{l}</option>);
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: C.muted, textAlign: 'left' }}>
      <label style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>Doctor speaks
        <select value={doctor} onChange={(e) => onChange(e.target.value, patient)} data-testid="interpret-doctor-lang" style={sel}>{opts(doctor)}</select></label>
      <label style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>Patient speaks
        <select value={patient} onChange={(e) => onChange(doctor, e.target.value)} data-testid="interpret-patient-lang" style={sel}>{opts(patient)}</select></label>
    </div>
  );
}

/** The pair to suggest: the patient's language, and a language the doctor speaks that is not the patient's. */
export function suggestPair(c) {
  const patient = langName(c.patient?.language || 'en');
  const theirs = c.doctor?.languages || [];
  const other = theirs.find((l) => String(l).toLowerCase() !== String(patient).toLowerCase());
  return { patient, doctor: c.doctor?.briefLanguage && c.doctor.briefLanguage !== patient ? c.doctor.briefLanguage : other || (patient === 'English' ? 'Hindi' : 'English') };
}

const running = new Map(); // consult id -> interpreter, kept outside React so leaving the call screen does not end it

/** Call when the call is over: the server writes the record from what was said. */
export function endInterpreter(cid) {
  const it = running.get(cid);
  if (it) { running.delete(cid); it.end(); }
}

export default function InterpretBar({ c, role, setCallVolume }) {
  const features = useResource('/api/features').data || {};
  const [st, setSt] = useState(() => (running.has(c.id) ? { on: true, ready: true } : {}));
  const [last, setLast] = useState(null);
  const [pair, setPair] = useState(() => suggestPair(c));
  const [open, setOpen] = useState(false);

  const start = () => {
    if (running.has(c.id)) return;
    const it = startInterpreter({
      cid: c.id, role, setup: 'online', doctorLanguage: pair.doctor, patientLanguage: pair.patient,
      onState: (s) => setSt((t) => ({ ...t, on: !s.ended, ...s })),
      onCaption: (m) => { if (m.kind === 'translation' && m.text) setLast(String(m.text).replace(/<[^>]*>|\{[^}]*\}/g, '').trim()); },
      onTranslating: (on) => setCallVolume && setCallVolume(on ? 0.18 : 1),
      onEnded: () => { running.delete(c.id); setCallVolume && setCallVolume(1); },
    });
    running.set(c.id, it);
    setSt({ on: true, connecting: true });
  };

  // The other person switched it on: join.
  useEffect(() => {
    if (features.voice && c.interpreting && c.status === 'in_call' && !running.has(c.id)) start();
  }, [features.voice, c.interpreting, c.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!features.voice || c.status !== 'in_call' || c.standIn) return null;
  const box = { width: '100%', boxSizing: 'border-box', padding: '10px 14px', borderRadius: 14, background: C.white, border: `1px solid ${st.on ? C.green : C.border}`, fontSize: 14, lineHeight: 1.4, textAlign: 'center' };
  if (!st.on) {
    return (
      <div style={{ ...box, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {open ? <LangPair doctor={pair.doctor} patient={pair.patient} onChange={(doctor, patient) => setPair({ doctor, patient })} /> : null}
        <button type="button" data-testid="call-interpret" onClick={() => (open ? start() : setOpen(true))} disabled={open && pair.doctor === pair.patient}
          style={{ minHeight: 44, border: 0, background: 'none', fontFamily: 'inherit', fontSize: 15, fontWeight: 600, color: C.dark }}>
          {open ? 'Start interpreting' : 'Ask Aarogya to interpret'}
        </button>
      </div>
    );
  }
  return (
    <div data-testid="call-interpreting" role="status" style={box}>
      <div style={{ fontWeight: 600, color: st.error ? C.dangerText : C.dark }}>{st.error || (st.connecting ? 'Aarogya is getting ready to interpret…' : st.speaking ? 'Aarogya is speaking' : 'Aarogya is interpreting')}</div>
      {last && !st.error ? <div style={{ color: C.text }}>{last}</div> : null}
    </div>
  );
}
