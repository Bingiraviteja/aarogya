// DocNoAnswer (/doctor/c/:cid/no-answer): the patient missed or declined the call. Call again, Suggest, Next patient.
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { C, Screen, PrimaryButton, SecondaryButton, ErrorBox, formatTime } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import { CONSULT_LIVE, CallBrand, Gate, PatientCircle, pron } from './common.jsx';

function ringLine(c) {
  const call = c.call || {};
  const p = c.patient;
  const name = p?.name || 'The patient';
  const { him, he } = pron(p);
  const start = call.ringAt ? new Date(call.ringAt) : null;
  const stop = call.missedAt ? new Date(call.missedAt) : null;
  const secs = start && stop ? Math.max(1, Math.round((stop - start) / 1000)) : 30;
  const at = start ? ` at ${formatTime(start)}` : '';
  if (call.declined) return `${name} could not take the call${at}. The nurse is telling ${him} you tried to call.`;
  return `Rang for ${secs} second${secs === 1 ? "" : "s"}${at}. The nurse is telling ${him} ${he} missed your call.`;
}

export default function DocNoAnswer() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, refetch } = useResource(`/api/consults/${cid}`, { live: CONSULT_LIVE });
  const [busy, setBusy] = useState(false);
  const [actErr, setActErr] = useState(null);

  // If the call is going again (or already over), follow it.
  useEffect(() => {
    if (!c) return;
    if (['ringing', 'in_call'].includes(c.status)) navigate(`/doctor/c/${cid}/call`, { replace: true });
    else if (['ended', 'drafting', 'sent'].includes(c.status)) navigate(`/doctor/c/${cid}/after`, { replace: true });
  }, [c, cid, navigate]);

  if (!c) return <Gate c={c} error={error} refetch={refetch} back="/doctor/requests" />;

  const name = c.patient?.name || 'The patient';
  const callAgain = async () => {
    setBusy(true);
    setActErr(null);
    try {
      await api.post(`/api/doctor/consults/${cid}/call`);
      navigate(`/doctor/c/${cid}/call`);
    } catch (e) {
      setActErr(e);
      setBusy(false);
      refetch();
    }
  };
  const cancelled = c.status === 'cancelled';

  return (
    <Screen testid="docnoanswer">
      <CallBrand />
      <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, textAlign: 'center' }}>
        <PatientCircle p={c.patient} size={120} fontSize={52} />
        <h1 style={{ margin: 0, fontSize: 26, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{name} did not answer</h1>
        <div data-testid="docnoanswer-line" style={{ fontSize: 16, lineHeight: 1.5, color: C.muted, maxWidth: 290 }}>
          {cancelled ? `${name} cancelled the request.` : ringLine(c)}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {actErr ? <ErrorBox error={actErr} /> : null}
        <PrimaryButton icon="phone" onClick={callAgain} loading={busy} disabled={cancelled} testid="docnoanswer-call">Call again</PrimaryButton>
        <SecondaryButton to={`/doctor/c/${cid}/suggest`} testid="docnoanswer-suggest" disabled={cancelled}>Suggest another time</SecondaryButton>
        <SecondaryButton to="/doctor/requests" tone="muted" testid="docnoanswer-next">Next patient</SecondaryButton>
      </div>
    </Screen>
  );
}
