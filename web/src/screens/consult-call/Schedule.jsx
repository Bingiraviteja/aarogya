// Schedule (wireframe Schedule.dc.html): book a call appointment with the same doctor. Slots come from the real
// clock; "Another day" opens a date-time picker; "Or say it" fills the time by voice. The doctor sees it in DocReminders.
import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, useResource } from '../../api.js';
import { useVoiceInput } from '../../voice/useVoiceInput.js';
import { C, Screen, TopBar, Spacer, Icon, DoneMark, ChoiceCards, PrimaryButton, SecondaryButton, ListeningBars, slotLabel, formatDate, formatTime } from '../../ui/index.js';
import { useConsult, Gate } from './parts.jsx';

/** Date → value for <input type="datetime-local"> in the device's local time. */
function localInput(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function ScheduleView({ c }) {
  const doctor = c.doctor || {};
  const slotsRes = useResource(`/api/consults/${c.id}/slots`);
  const [picked, setPicked] = useState(null);
  const [custom, setCustom] = useState(() => {
    const d = new Date(Date.now() + 2 * 86400000);
    d.setHours(10, 0, 0, 0);
    return localInput(d);
  });
  const [bookedNow, setBooked] = useState(null);
  // Booked earlier (before a reload, or on another visit to this screen): show it, so the same call is not booked twice.
  const saved = c.appointment && new Date(c.appointment.at).getTime() > Date.now() ? c.appointment : null;
  const booked = bookedNow || saved;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const voice = useVoiceInput({
    task: 'schedule',
    maxMs: 6000,
    onResult: (out) => {
      if (out?.at) {
        setCustom(localInput(new Date(out.at)));
        setPicked('other');
      }
    },
  });

  const options = useMemo(() => {
    const list = (slotsRes.data?.slots || []).map((s) => ({ id: s.id, at: s.at, title: slotLabel(s.at), sub: s.sub }));
    const customDate = custom ? new Date(custom) : null;
    list.push({
      id: 'other', title: 'Another day',
      sub: picked === 'other' && customDate && !Number.isNaN(customDate.getTime()) ? `${formatDate(customDate)}, ${formatTime(customDate)}` : 'Pick a date and time',
    });
    return list;
  }, [slotsRes.data, custom, picked]);

  // Wireframe default: the "Tomorrow, 9:00 AM" card.
  useEffect(() => {
    if (picked || !slotsRes.data) return;
    setPicked(slotsRes.data.slots.find((s) => s.id === 'tmr-am')?.id || slotsRes.data.slots[0]?.id || 'other');
  }, [slotsRes.data, picked]);

  const chosenAt = () => {
    if (picked === 'other') {
      const d = new Date(custom);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const o = options.find((x) => x.id === picked);
    return o?.at ? new Date(o.at) : null;
  };

  const book = async () => {
    const at = chosenAt();
    if (!at) { setError('Pick a date and time'); return; }
    if (at.getTime() < Date.now()) { setError('Pick a time later than now'); return; }
    setBusy(true);
    setError(null);
    try {
      const a = await api.post(`/api/consults/${c.id}/schedule`, { at: at.toISOString() });
      setBooked(a);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };

  return (
    <Screen gap={12} testid="schedule-screen">
      <TopBar back={`/c/${c.id}`} title="Book an appointment" sub={`Call with ${doctor.name}`} />
      {slotsRes.error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText }}>{slotsRes.error.message}</div> : null}
      <ChoiceCards options={options} value={picked} onChange={(id) => { if (!booked) setPicked(id); }} testid="schedule-slot" />
      {picked === 'other' && !booked ? (
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14, color: C.muted }}>
          Date and time
          <input type="datetime-local" value={custom} min={localInput(new Date())} onChange={(e) => setCustom(e.target.value)} data-testid="schedule-datetime"
            style={{ height: 56, padding: '0 16px', border: `1px solid ${C.input}`, borderRadius: 12, fontFamily: 'inherit', fontSize: 17, color: C.text, background: '#FFFFFF' }} />
        </label>
      ) : null}
      <button type="button" onClick={voice.toggle} disabled={voice.thinking || !!booked} data-testid="schedule-say"
        aria-label={voice.listening ? 'Stop listening' : 'Say the time'}
        style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, background: C.tint, border: 0, fontFamily: 'inherit', textAlign: 'left', color: C.text, minHeight: 48 }}>
        {voice.listening ? <ListeningBars count={5} height={22} /> : <Icon name="mic" size={22} color={C.green} />}
        <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>
          {voice.listening ? 'Listening… tap when done' : voice.thinking ? 'Thinking…' : voice.result?.text ? `“${voice.result.text}”` : 'Or say it: “Day after tomorrow, evening”'}
        </div>
      </button>
      <Spacer />
      {error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>{error}</div> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {!booked ? (
          <>
            <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>The doctor calls you in the app at this time. I remind you 5 minutes before.</div>
            <PrimaryButton onClick={book} loading={busy} disabled={!picked} testid="schedule-book">Book this time</PrimaryButton>
          </>
        ) : (
          <>
            <div role="status" data-testid="schedule-booked" style={{ minHeight: 56, borderRadius: 12, background: C.tint2, color: C.dark, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 18, fontWeight: 600, padding: '0 12px', textAlign: 'center' }}>
              <DoneMark size={22} />Appointment booked
            </div>
            <div style={{ fontSize: 13, color: C.muted, textAlign: 'center' }}>{slotLabel(booked.at)}</div>
            <SecondaryButton to={`/c/${c.id}`} testid="schedule-back">Back to {doctor.name}</SecondaryButton>
          </>
        )}
      </div>
    </Screen>
  );
}

export default function Schedule() {
  const { cid } = useParams();
  const res = useConsult(cid, ['consult.updated']);
  return <Gate res={res} back={`/c/${cid}`}>{(c) => <ScheduleView c={c} />}</Gate>;
}
