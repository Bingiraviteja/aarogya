// DocSuggest (wireframe DocSuggest): pick a computed slot → patient gets NewTime. ?reminder=<id> also moves that reminder.
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Screen, TopBar, Spacer, ChoiceCards, PrimaryButton, Loading, ErrorBox } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import { who, firstName, subject, suggestSlots, waitMin, waitedFrom, useNow, note } from './common.jsx';

const ACTIVE = ['requested', 'suggested', 'missed'];

export default function DocSuggest() {
  const { cid } = useParams();
  const [sp] = useSearchParams();
  const reminderId = sp.get('reminder');
  const navigate = useNavigate();
  const now = useNow(30000);
  const { data: c, error, refetch } = useResource(`/api/consults/${cid}`, { live: ['consult.updated'] });
  const agenda = useResource('/api/doctor/agenda');
  const [slotsAt] = useState(() => new Date());
  // Moving a reminder never offers the time it already has.
  const current = reminderId ? (agenda.data?.reminders || []).find((x) => x.id === reminderId)?.at : null;
  const slots = useMemo(() => suggestSlots(slotsAt, (agenda.data?.reminders || []).filter((x) => x.consultId !== cid))
    .filter((x) => !current || Math.abs(x.at - new Date(current)) >= 15 * 60000), [slotsAt, agenda.data, cid, current]);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sendErr, setSendErr] = useState(null);

  const agendaReady = agenda.data !== undefined || !!agenda.error;
  useEffect(() => {
    if (agendaReady && picked === null && slots.length) setPicked(slots[Math.min(1, slots.length - 1)].id);
  }, [slots, picked, agendaReady]);

  if (error && !c) return <Screen><TopBar back={`/doctor/c/${cid}`} title="Suggest another time" /><ErrorBox error={error} onRetry={refetch} /></Screen>;
  if (!c || !agendaReady) return <Screen><Loading /></Screen>;

  const p = c.patient;
  const name = firstName(p);
  const w = waitMin(waitedFrom(c), now);
  const active = ACTIVE.includes(c.status);
  const back = reminderId ? '/doctor/reminders' : `/doctor/c/${cid}`;

  const send = async () => {
    const slot = slots.find((s) => s.id === picked);
    if (!slot) return;
    setBusy(true);
    setSendErr(null);
    try {
      if (active) await api.post(`/api/doctor/consults/${cid}/suggest`, { at: slot.at.toISOString() });
      if (reminderId && !reminderId.startsWith('cb_')) await api.post(`/api/doctor/reminders/${reminderId}/move`, { at: slot.at.toISOString() });
      navigate(reminderId ? '/doctor/reminders' : '/doctor/requests');
    } catch (e) {
      setSendErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen gap={12} testid="docsuggest">
      <TopBar back={back} title="Suggest another time" sub={`${who(p)}${active && c.status !== 'suggested' ? ` · waiting ${w} min` : ''}`} />
      <ChoiceCards options={slots} value={picked} onChange={setPicked} icon="clock" testid="docsuggest-slot" />
      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {sendErr ? <ErrorBox error={sendErr} /> : null}
        <div style={note}>
          {active
            ? `The nurse tells ${name}. ${subject(p)} can accept, or ask for another doctor now.`
            : `This moves your reminder. ${name} is not asked again.`}
        </div>
        <PrimaryButton onClick={send} loading={busy} disabled={!picked} testid="docsuggest-send">{active ? `Send to ${name}` : 'Move the reminder'}</PrimaryButton>
      </div>
    </Screen>
  );
}
