// Missed (wireframe Missed.dc.html): the patient missed or declined the doctor's call.
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { consultLink } from '../../links.js';
import { C, Screen, Spacer, NurseSays, DoctorRow, Icon, PrimaryButton, SecondaryButton, formatTime } from '../../ui/index.js';
import { useConsult, Gate } from './parts.jsx';

function MissedView({ c }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const doctor = c.doctor || {};
  const calledAt = c.call?.ringAt || c.call?.missedAt;
  const missed = c.status === 'missed';

  // The consult moved on elsewhere (doctor suggested a time, called again, patient cancelled): follow it.
  // Ringing is left to the incoming-call overlay.
  useEffect(() => {
    if (busy || c.status === 'missed' || c.status === 'ringing') return;
    navigate(c.status === 'cancelled' ? '/' : consultLink(c), { replace: true });
  }, [c.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const later = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/consults/${c.id}/later`);
      navigate(`/c/${c.id}/new-time`);
    } catch (e) {
      setBusy(false);
      setError(e.message);
    }
  };

  const callNow = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/consults/${c.id}/callnow`);
      navigate(`/c/${c.id}/waiting`);
    } catch (e) {
      setBusy(false);
      setError(e.message);
    }
  };

  return (
    <Screen testid="missed-screen">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: 14, background: C.danger, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Icon name="end" size={16} color="#FFFFFF" strokeWidth={2} />
        </span>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: C.text }}>You missed the call</h1>
          <div style={{ fontSize: 13, color: C.muted }}>{doctor.name} called{calledAt ? ` at ${formatTime(calledAt)}` : ''}</div>
        </div>
      </div>
      <NurseSays k="Missed.again" />
      <DoctorRow doctor={doctor} sub={`${doctor.specialty || ''} · has your summary`} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, background: C.tint }}>
        <Icon name="clock" size={22} color={C.green} />
        <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>
          {/* Only the stand-in (no doctor on the line) calls again by itself; a real doctor calls back when free. */}
          {!missed ? 'The doctor will call you soon.'
            : c.autoRetried ? 'The doctor already tried again. Ask for a call when you are free.'
              : c.standIn ? 'If you do nothing, the doctor tries once more in 5 minutes.'
                : 'The doctor will call you again when free. Or ask for a call now.'}
        </div>
      </div>
      <Spacer />
      {error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>{error}</div> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <PrimaryButton icon="phone" onClick={callNow} loading={busy} testid="missed-callnow">Ask the doctor to call now</PrimaryButton>
        <SecondaryButton onClick={later} disabled={busy} testid="missed-later">I am busy, call me later</SecondaryButton>
        <SecondaryButton tone="muted" to={`/c/${c.id}/cancel`} testid="missed-cancel">Cancel request</SecondaryButton>
      </div>
    </Screen>
  );
}

export default function Missed() {
  const { cid } = useParams();
  const res = useConsult(cid, ['consult.updated', 'call.ringing', 'call.answered', 'call.declined', 'call.ended', 'call.missed', 'time.suggested']);
  return <Gate res={res}>{(c) => <MissedView c={c} />}</Gate>;
}
