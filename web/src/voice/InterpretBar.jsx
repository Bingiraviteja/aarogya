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
  const mine = langName(c.patient?.language || 'en');
  const theirs = c.doctor?.languages || [];
  const shared = theirs.some((l) => String(l).toLowerCase() === String(mine).toLowerCase());
  const asked = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('interpret') === '1';
  const doctorLanguage = c.doctor?.briefLanguage || theirs.find((l) => String(l).toLowerCase() !== String(mine).toLowerCase()) || 'English';

  const start = () => {
    if (running.has(c.id)) return;
    const it = startInterpreter({
      cid: c.id, role, setup: 'online', doctorLanguage,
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
  if (!st.on && shared && !asked) return null;
  const box = { width: '100%', boxSizing: 'border-box', padding: '10px 14px', borderRadius: 14, background: C.white, border: `1px solid ${st.on ? C.green : C.border}`, fontSize: 14, lineHeight: 1.4, textAlign: 'center' };
  if (!st.on) {
    return (
      <button type="button" data-testid="call-interpret" onClick={start} style={{ ...box, minHeight: 48, fontFamily: 'inherit', fontWeight: 600, color: C.dark }}>
        Ask Aarogya to interpret ({mine} and {doctorLanguage})
      </button>
    );
  }
  return (
    <div data-testid="call-interpreting" role="status" style={box}>
      <div style={{ fontWeight: 600, color: st.error ? C.dangerText : C.dark }}>{st.error || (st.connecting ? 'Aarogya is getting ready to interpret…' : st.speaking ? 'Aarogya is speaking' : 'Aarogya is interpreting')}</div>
      {last && !st.error ? <div style={{ color: C.text }}>{last}</div> : null}
    </div>
  );
}
