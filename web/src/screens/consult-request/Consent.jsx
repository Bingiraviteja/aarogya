// Consent (/c/:cid/consent): record the doctor's call? Either answer requests the callback.
// Wireframe: wireframes/Consent.dc.html
import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Screen, TopBar, NurseSays, DoneMark, PrimaryButton, SecondaryButton, Icon, ErrorBox, rupees, C } from '../../ui/index.js';
import { api } from '../../api.js';
import { useConsult, Pending } from './shared.jsx';

function Point({ children }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
      <DoneMark size={24} />
      <div style={{ fontSize: 15, lineHeight: 1.5 }}>{children}</div>
    </div>
  );
}

export default function Consent() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const res = useConsult(cid);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  if (!res.data) return <Pending res={res} title="Before the doctor calls" back={`/c/${cid}/doctor`} />;
  const c = res.data;
  const doctor = c.doctor?.name || 'the doctor';

  const choose = async (record) => {
    setBusy(record ? 'yes' : 'no');
    setError(null);
    try {
      const out = await api.post(`/api/consults/${cid}/consent`, { record });
      navigate(`/c/${out.id}/waiting`, { replace: true });
    } catch (e) {
      setError(e);
      setBusy(null);
    }
  };

  return (
    <Screen testid="consent">
      <TopBar back={`/c/${cid}/doctor`} title="Before the doctor calls" />
      <NurseSays k="Consent.record" />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>If you say yes</h2>
        <Point>Aarogya joins the call and records it.</Point>
        <Point>You get the recording, a summary and the prescription here.</Point>
        <Point>Only you and {doctor} can open them.</Point>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, border: `1px solid ${C.border}` }}>
        <Icon name="file" size={22} color={C.green} />
        <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }} data-testid="consent-fee">
          Consultation fee: {rupees(c.fee ?? 300)} · you pay after the call, by UPI or cash
        </div>
      </div>
      {error ? <ErrorBox error={error} /> : null}
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>You can change this later in your profile.</div>
        <PrimaryButton icon="phone" onClick={() => choose(true)} loading={busy === 'yes'} disabled={!!busy} testid="consent-agree">I agree, ask the doctor to call</PrimaryButton>
        <SecondaryButton tone="muted" onClick={() => choose(false)} loading={busy === 'no'} disabled={!!busy} testid="consent-norecord">Call me without recording</SecondaryButton>
      </div>
    </Screen>
  );
}
