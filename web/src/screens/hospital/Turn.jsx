// Turn (wireframe Turn.dc.html): it is the patient's turn. Consent to record → POST turn-consent → InVisit.
import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { C, SHADOW, Screen, NurseSays, Spacer, PrimaryButton, SecondaryButton, Logo } from '../../ui/index.js';
import { useVisit, useAdvance, Frame, firstName } from './common.jsx';

const DONE = (
  <svg width="24" height="24" viewBox="0 0 24 24" role="img" aria-label="Done" style={{ flexShrink: 0 }}>
    <circle cx="12" cy="12" r="10" fill="#0B9E3A" /><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function Point({ children }) {
  return <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>{DONE}<div style={{ fontSize: 15, lineHeight: 1.5 }}>{children}</div></div>;
}

export default function Turn() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, loading, refetch } = useVisit(cid);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  // The visit can end before anyone answered here: never stay on this question after it.
  useAdvance(c, { booked: `/v/${cid}/checkin`, in_room: `/v/${cid}/room`, ended: `/c/${cid}/preparing`, drafting: `/c/${cid}/preparing`, sent: `/c/${cid}` });

  if (!c) return <Frame bg={C.tint} loading={loading} error={error} refetch={refetch} />;

  const room = c.room || c.hospital?.room || '';
  const consent = async (record) => {
    setBusy(record ? 'yes' : 'no');
    setErr(null);
    try {
      await api.post(`/api/visits/${cid}/turn-consent`, { record });
      navigate(`/v/${cid}/room`, { replace: true });
    } catch (e) {
      setErr(e.message);
      setBusy(null);
    }
  };

  return (
    <Screen bg={C.tint} testid="turn">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <Logo size={28} />
        <div style={{ fontSize: 16, fontWeight: 600, color: C.dark }}>{c.hospital?.name}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textAlign: 'center', paddingTop: 12 }}>
        <div style={{ fontSize: 16, fontWeight: 600, color: C.dark }}>{c.status === 'checked_in' ? 'You are next' : 'It is your turn'}</div>
        <h1 style={{ margin: 0, fontSize: 44, fontWeight: 600, lineHeight: 1.2, color: C.text }}>Room {room}</h1>
        <div style={{ fontSize: 17, color: C.muted }}>{c.hospital?.floor} · {c.doctor?.name} is ready</div>
      </div>
      <NurseSays k="Turn.go" vars={{ name: firstName(c.patient?.name), room }} />
      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white, boxShadow: SHADOW.bar }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>May I record the visit?</h2>
        <Point>I listen in the room and take notes for the doctor.</Point>
        <Point>You get the recording, a summary and the prescription here.</Point>
        <Point>Only you and {c.doctor?.name} can open them.</Point>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {err ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>{err}</div> : null}
        <PrimaryButton icon={busy === 'yes' ? undefined : 'mic'} onClick={() => consent(true)} loading={busy === 'yes'} disabled={busy === 'no'} testid="turn-record">Okay, record my visit</PrimaryButton>
        <SecondaryButton tone="muted" onClick={() => consent(false)} loading={busy === 'no'} disabled={busy === 'yes'} testid="turn-no-record">Don't record</SecondaryButton>
      </div>
    </Screen>
  );
}
