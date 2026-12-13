// In the clinic, on the DOCTOR's phone: Aarogya interprets between the doctor and the patient (one phone on the
// table hears both). The same thing can be started from the patient's phone instead (hospital/InVisit.jsx);
// whichever phone starts it last is the one on the table. The doctor's language is the one the doctor set
// (DoctorLanguage); both can be changed here before starting.
import React, { useEffect, useState } from 'react';
import { api, auth, useResource } from '../api.js';
import { C } from '../ui/index.js';
import { startInterpreter } from './interpret.js';
import { LangPair, suggestPair, TERP_LANGS } from './InterpretBar.jsx';

const running = new Map(); // consult id -> interpreter

/** Visit over: stop and let the server write the record from each person's own words. Resolves when it has had a moment. */
export function endClinicInterpreter(cid) {
  const it = running.get(cid);
  if (!it) return Promise.resolve(false);
  running.delete(cid);
  it.end();
  return new Promise((r) => setTimeout(() => r(true), 1500));
}

/** The doctor's own language: used for the spoken brief and as the doctor's side of the interpreter. */
export function DoctorLanguage({ onChange }) {
  const me = useResource('/api/me', { role: 'doctor' });
  const value = me.data?.user?.briefLanguage || 'English';
  const set = async (language) => {
    try { await api.put('/api/doctor/brief-language', { language }, { role: 'doctor' }); const r = await me.refetch(); if (r?.user) auth.setUser('doctor', r.user); onChange && onChange(language); } catch { /* keeps the old one */ }
  };
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: C.muted }}>
      My language
      <select value={value} onChange={(e) => set(e.target.value)} data-testid="doctor-language"
        style={{ minHeight: 44, padding: '0 10px', borderRadius: 10, border: `1px solid ${C.border}`, background: C.white, fontFamily: 'inherit', fontSize: 15, color: C.text }}>
        {[...new Set([value, ...TERP_LANGS])].map((l) => <option key={l} value={l}>{l}</option>)}
      </select>
    </label>
  );
}

export default function ClinicInterpret({ c, role = 'doctor' }) {
  const features = useResource('/api/features').data || {};
  const [st, setSt] = useState(() => (running.has(c.id) ? { on: true, ready: true } : {}));
  const [caps, setCaps] = useState([]);
  const [pair, setPair] = useState(() => suggestPair(c));
  useEffect(() => { if (!st.on) setPair(suggestPair(c)); }, [c.doctor?.briefLanguage]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!features.voice) return null;
  const start = () => {
    if (running.has(c.id)) return;
    setCaps([]);
    const it = startInterpreter({
      cid: c.id, role, setup: 'clinic', doctorLanguage: pair.doctor, patientLanguage: pair.patient,
      onState: (s) => setSt((t) => ({ ...t, on: !s.ended, ...s })),
      onCaption: (m) => setCaps((list) => {
        const text = String(m.text || '').replace(/<[^>]*>|\{[^}]*\}/g, '').trim();
        if (!text) return list;
        const key = `${m.line_id}:${m.kind}`;
        return [...list.filter((x) => x.key !== key), { key, who: m.kind === 'translation' ? 'Aarogya' : m.speaker === 'doctor' ? 'Doctor' : m.speaker === 'patient' ? 'Patient' : '', text }].slice(-4);
      }),
      onEnded: () => { running.delete(c.id); },
    });
    running.set(c.id, it);
    setSt({ on: true, connecting: true });
  };
  const box = { display: 'flex', flexDirection: 'column', gap: 8, padding: 12, borderRadius: 14, background: C.white, border: `1px solid ${st.on ? C.green : C.border}` };
  if (st.on) {
    return (
      <div data-testid="clinic-interpreting" style={box}>
        <div style={{ fontSize: 14, fontWeight: 600, color: st.error ? C.dangerText : C.dark }}>
          {st.error || (st.connecting ? 'Aarogya is getting ready to interpret…' : st.speaking ? 'Aarogya is speaking' : `Aarogya is interpreting · ${st.doctorLanguage || pair.doctor} and ${st.patientLanguage || pair.patient}`)}
        </div>
        {caps.map((x) => <div key={x.key} style={{ fontSize: 14, lineHeight: 1.4, color: x.who === 'Aarogya' ? C.dark : C.text }}>{x.who ? <b>{x.who}: </b> : null}{x.text}</div>)}
        <button type="button" data-testid="clinic-interpret-stop" onClick={() => { endClinicInterpreter(c.id); setSt({}); }}
          style={{ alignSelf: 'flex-start', minHeight: 44, border: 0, background: 'none', padding: 0, color: C.dangerText, fontFamily: 'inherit', fontSize: 14, fontWeight: 600 }}>Stop interpreting</button>
      </div>
    );
  }
  return (
    <div style={box}>
      <div style={{ fontSize: 14, fontWeight: 600 }}>Different languages? Aarogya can interpret from this phone.</div>
      <LangPair doctor={pair.doctor} patient={pair.patient} onChange={(doctor, patient) => setPair({ doctor, patient })} />
      <button type="button" data-testid="clinic-interpret" onClick={start} disabled={pair.doctor === pair.patient}
        style={{ minHeight: 48, borderRadius: 12, border: `1px solid ${C.green}`, background: C.white, color: C.dark, fontFamily: 'inherit', fontSize: 15, fontWeight: 600 }}>
        Ask Aarogya to interpret
      </button>
    </div>
  );
}
