// CheckInHelp (wireframe CheckInHelp.dc.html): the code large, a tel: link to the front desk, and the desk is told
// the patient is inside (POST /api/visits/:id/help on open). Advances live to Queue on visit.checked_in.
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { C, Screen, TopBar, NurseSays, PrimaryButton, SecondaryButton } from '../../ui/index.js';
import { useVisit, useAdvance, Frame, NoteRow, PHONE } from './common.jsx';

export default function CheckInHelp() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, loading, refetch } = useVisit(cid);
  const [told, setTold] = useState(null); // null = telling, true = told, false = could not
  const once = useRef(false);
  useAdvance(c, { checked_in: `/v/${cid}/queue`, turn: `/v/${cid}/turn`, in_room: `/v/${cid}/room` });

  useEffect(() => {
    if (!c || once.current || !['booked', 'pending'].includes(c.status)) return;
    once.current = true;
    api.post(`/api/visits/${cid}/help`).then(() => setTold(true)).catch(() => setTold(false));
  }, [c, cid]);

  if (!c) return <Frame bg={C.tint} loading={loading} error={error} refetch={refetch} />;

  const phone = c.hospital?.frontDeskPhone;
  return (
    <Screen bg={C.tint} testid="checkin-help-screen">
      <TopBar back={() => navigate(`/v/${cid}/checkin`, { replace: true })} title="Find the reception" />
      <NurseSays k="CheckInHelp.ask" />
      <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, textAlign: 'center' }}>
        <div style={{ fontSize: 15, color: C.muted }}>Show or say this code at any desk</div>
        <div data-testid="checkin-help-code" style={{ padding: '16px 28px', borderRadius: 20, background: C.dark, color: C.white, fontSize: 40, fontWeight: 600, letterSpacing: '0.08em' }}>
          {c.checkinCode || '—'}
        </div>
        <div style={{ fontSize: 15, lineHeight: 1.5, color: C.muted, maxWidth: 290 }}>They can check you in with the code. You do not need the QR.</div>
      </div>
      <NoteRow icon={PHONE} tint testid="checkin-help-told">
        {told === false ? 'I could not reach the front desk. Call them below.' : 'I have told the front desk you are inside the hospital.'}
      </NoteRow>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <PrimaryButton to={`/v/${cid}/checkin`} replace testid="checkin-help-back">Back to my QR</PrimaryButton>
        <SecondaryButton href={phone ? `tel:${phone}` : undefined} disabled={!phone} testid="checkin-help-call">Call the hospital front desk</SecondaryButton>
      </div>
    </Screen>
  );
}
