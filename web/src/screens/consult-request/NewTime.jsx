// NewTime (/c/:cid/new-time): the doctor asked for another time. Wireframe: wireframes/NewTime.dc.html
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Screen, NurseSays, DoctorRow, PrimaryButton, SecondaryButton, Icon, ErrorBox, formatTime, slotLabel, C } from '../../ui/index.js';
import { api } from '../../api.js';
import { consultLink } from '../../links.js';
import { useConsult, Pending } from './shared.jsx';

export default function NewTime() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const res = useConsult(cid);
  const c = res.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // Not (or no longer) a suggested time: go where this consultation is now.
  useEffect(() => {
    if (c && c.status !== 'suggested' && !busy) navigate(c.status === 'cancelled' ? '/' : consultLink(c), { replace: true });
  }, [c?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!c) return <Pending res={res} title="Doctor asked for another time" />;
  const at = c.suggestedTime;
  const time = formatTime(at); // "8:30 PM"
  const short = time.replace(/\s?[AP]M$/i, ''); // "8:30" as the nurse says it

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/consults/${cid}/accept-time`);
      navigate(`/c/${cid}/waiting`, { replace: true });
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };

  return (
    <Screen testid="newtime">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span aria-hidden="true" style={{ width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Icon name="clock" size={28} color={C.green} />
        </span>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: C.text }}>Doctor asked for another time</h1>
          <div style={{ fontSize: 13, color: C.muted }}>Your request is still open</div>
        </div>
      </div>
      <NurseSays k="NewTime.busy" vars={{ time: short }} />
      <DoctorRow doctor={c.doctor} sub={`${c.doctor?.specialty || ''} · cannot call in the next ${c.doctor?.callbackMins || 15} minutes`} />
      <div style={{ padding: 16, borderRadius: 16, background: C.tint, border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontSize: 13, color: C.muted }}>New time for the call</div>
        <div style={{ fontSize: 26, fontWeight: 600 }} data-testid="newtime-time">{slotLabel(at)}</div>
        <div style={{ fontSize: 14, color: C.muted }}>I will remind you 5 minutes before.</div>
      </div>
      {error ? <ErrorBox error={error} /> : null}
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <PrimaryButton onClick={accept} loading={busy} testid="newtime-ok">Okay, call me at {time}</PrimaryButton>
        <SecondaryButton to={`/c/${cid}/doctor`} testid="newtime-other">Find another doctor now</SecondaryButton>
        <SecondaryButton tone="muted" to={`/c/${cid}/cancel`} testid="newtime-cancel">Cancel request</SecondaryButton>
      </div>
    </Screen>
  );
}
