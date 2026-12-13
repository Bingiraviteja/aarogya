// VisitPending (wireframe VisitPending.dc.html): the nurse is asking the hospital for the slot. Advances live to
// VisitBooked on visit.confirmed (server sim: hospital confirms in ~4 s). "Pick another hospital" opens the list
// with this consult; requesting there moves this same request to the new hospital.
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { enablePush } from '../../api.js';
import { C, Screen, NurseSays, Spacer, PrimaryButton, SecondaryButton, slotLabel, formatTime } from '../../ui/index.js';
import { useVisit, useAdvance, Frame, NoteRow, BELL, CLOCK, PulseDots, HospitalStyles, withQuery } from './common.jsx';

const DONE = (
  <svg width="24" height="24" viewBox="0 0 24 24" role="img" aria-label="Done" style={{ flexShrink: 0 }}>
    <circle cx="12" cy="12" r="10" fill="#0B9E3A" /><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function Step({ icon, title, sub }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
      {icon}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
        <div style={{ fontSize: 14, color: C.muted }}>{sub}</div>
      </div>
    </div>
  );
}

export default function VisitPending() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, loading, refetch } = useVisit(cid);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(null);
  useAdvance(c, { booked: `/v/${cid}`, checked_in: `/v/${cid}/queue`, turn: `/v/${cid}/turn`, in_room: `/v/${cid}/room` });
  useEffect(() => { enablePush(); }, []);

  if (!c) return <Frame loading={loading} error={error} refetch={refetch} />;

  const h = c.hospital;
  const time = formatTime(c.slot);
  const booked = c.status === 'booked';
  const place = h?.source === 'google' ? 'clinic' : 'hospital'; // a doctor found on the map is usually at a clinic

  const seeBooking = async () => {
    setBusy('see');
    const now = await refetch();
    setBusy(null);
    if (now?.status === 'booked') navigate(`/v/${cid}`, { replace: true });
    else setNote(now?.status === 'cancelled' ? `This request was cancelled. Pick a ${place === 'clinic' ? 'doctor' : 'hospital'} again.` : `The ${place} has not confirmed yet. I will ring you as soon as they do.`);
  };

  // Same consult back to the list: "Request visit" there re-points this request (the server never books a second one).
  const another = () => navigate(withQuery('/visit/hospitals', { cid }), { replace: true });

  return (
    <Screen testid="visit-pending">
      <HospitalStyles />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <PulseDots />
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: C.text }}>Asking the {place}</h1>
          <div style={{ fontSize: 13, color: C.muted }}>{h?.name} · {slotLabel(c.slot)}</div>
        </div>
      </div>
      <NurseSays k="VisitPending.calling" />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 16, borderRadius: 16, background: C.tint }}>
        <Step icon={DONE} title="Request sent" sub={`${c.doctor?.name || ''} · ${c.doctor?.specialty || ''}`} />
        <Step icon={DONE} title="I called the front desk" sub={`They are checking the ${time} slot`} />
        <Step
          icon={booked ? DONE : <PulseDots box={24} />}
          title={booked ? `The ${place} confirmed` : `Waiting for the ${place} to confirm`}
          sub={booked ? 'Opening your booking' : 'Usually under a minute'}
        />
      </div>
      <NoteRow icon={BELL}>You can close the app. I will ring when it is confirmed.</NoteRow>
      <NoteRow icon={CLOCK}>If {time} is gone, I will show the next free time before booking.</NoteRow>
      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {note ? <div role="status" data-testid="visit-pending-note" style={{ fontSize: 14, color: C.muted, textAlign: 'center' }}>{note}</div> : null}
        <PrimaryButton onClick={seeBooking} loading={busy === 'see'} testid="visit-pending-see">Confirmed, see my booking</PrimaryButton>
        <SecondaryButton onClick={another} testid="visit-pending-another">{place === 'clinic' ? 'Pick another doctor' : 'Pick another hospital'}</SecondaryButton>
      </div>
    </Screen>
  );
}
