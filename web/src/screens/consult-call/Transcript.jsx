// Transcript (wireframe Transcript.dc.html): what was said on the call, in English or the patient's language.
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { langName } from '../../i18n/index.js';
import { C, Screen, TopBar, formatDate, durationWords } from '../../ui/index.js';
import { useConsult, Gate, SignedOnly } from './parts.jsx';

function Toggle({ on, onClick, children, testid }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} data-testid={testid}
      style={{ height: 44, padding: '0 16px', borderRadius: 22, border: `1px solid ${on ? C.green : C.border}`, background: on ? C.tint : '#FFFFFF', color: on ? C.dark : C.muted, fontFamily: 'inherit', fontSize: 14, fontWeight: 600 }}>
      {children}
    </button>
  );
}

function TranscriptView({ c }) {
  const doctor = c.doctor || {};
  const lines = c.call?.transcript || [];
  const local = c.patient?.language && c.patient.language !== 'en' ? c.patient.language : null;
  const hasLocal = !!local && lines.some((l) => l.textLocal);
  const [lang, setLang] = useState('en');
  const patientName = (c.patient?.name || 'You').split(' ')[0];
  const when = c.call?.startedAt || c.createdAt;
  const sub = [formatDate(when), doctor.name, c.call?.durationSec ? durationWords(c.call.durationSec) : null].filter(Boolean).join(' · ');
  return (
    <Screen testid="transcript-screen">
      <TopBar back={`/c/${c.id}`} title={c.type === 'visit' ? 'Visit transcript' : 'Call transcript'} sub={sub} />
      {hasLocal ? (
        <div style={{ display: 'flex', gap: 8 }}>
          <Toggle on={lang === 'en'} onClick={() => setLang('en')} testid="transcript-en">English</Toggle>
          <Toggle on={lang === 'local'} onClick={() => setLang('local')} testid="transcript-local">{langName(local)}</Toggle>
        </div>
      ) : null}
      <div data-testid="transcript-lines" lang={lang === 'local' ? local : 'en'}
        style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 14, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16 }}>
        {lines.length ? lines.map((l, i) => (
          <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ fontSize: 13, color: C.muted }}>
              <span style={{ fontWeight: 600, color: l.who === 'doctor' ? C.dark : C.text }}>{l.who === 'doctor' ? 'Doctor' : patientName}</span>{l.t ? ` · ${l.t}` : ''}
            </div>
            <div style={{ fontSize: 15, lineHeight: 1.5 }}>{lang === 'local' && l.textLocal ? l.textLocal : l.text}</div>
          </div>
        )) : <div style={{ fontSize: 15, color: C.muted }}>No transcript for this consultation yet.</div>}
      </div>
      <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Written by Aarogya from the recording. It can have mistakes; the recording is the record.</div>
    </Screen>
  );
}

export default function Transcript() {
  const { cid } = useParams();
  const res = useConsult(cid, ['consult.updated']);
  return <Gate res={res} back={`/c/${cid}`}>{(c) => <SignedOnly c={c}><TranscriptView c={c} /></SignedOnly>}</Gate>;
}
