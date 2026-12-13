// Queue (wireframe Queue.dc.html): checked in at the desk. Countdown ring until the doctor is ready; advances
// live to Turn on visit.turn. "Ahead of you" from GET /api/visits/:id/queue.
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useResource } from '../../api.js';
import { C, Screen, Spacer, SecondaryButton, formatTime } from '../../ui/index.js';
import { useVisit, useAdvance, Frame, NoteRow, BELL, withQuery } from './common.jsx';

const TOTAL = 10; // seconds the wireframe counts down (the hospital's queue at normal speed)
const CIRC = 578.05; // 2π·92

function useSecondsLeft(since) {
  const calc = () => (since ? Math.max(0, Math.ceil(TOTAL - (Date.now() - new Date(since).getTime()) / 1000)) : TOTAL);
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    const t = setInterval(() => setLeft(calc()), 1000);
    return () => clearInterval(t);
  }, [since]); // eslint-disable-line react-hooks/exhaustive-deps
  return left;
}

function Tile({ label, value, sub, testid }) {
  return (
    <div data-testid={testid} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '12px 14px', borderRadius: 12, background: C.tint }}>
      <div style={{ fontSize: 13, color: C.muted }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 600 }}>{value}</div>
      <div style={{ fontSize: 13, color: C.muted }}>{sub}</div>
    </div>
  );
}

export default function Queue() {
  const { cid } = useParams();
  const { data: c, error, loading, refetch } = useVisit(cid);
  const q = useResource(`/api/visits/${cid}/queue`, { live: ['visit.checked_in', 'visit.turn', 'consult.updated', 'doctor.queue'] });
  useAdvance(c, { booked: `/v/${cid}/checkin`, turn: `/v/${cid}/turn`, in_room: `/v/${cid}/room` });
  const left = useSecondsLeft(c?.checkedInAt);
  const features = useResource('/api/features').data || {}; // before any early return: hooks must run every time

  if (!c) return <Frame loading={loading} error={error} refetch={refetch} />;

  const ahead = q.data?.ahead ?? 0;
  const noDesk = features.desk === false; // the doctor calls the patient in; there is no timer to count down
  const soon = left <= 0 || noDesk;
  return (
    <Screen testid="queue">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <svg width="28" height="28" viewBox="0 0 24 24" role="img" aria-label="Done" style={{ flexShrink: 0 }}>
          <circle cx="12" cy="12" r="10" fill="#0B9E3A" /><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{noDesk ? 'The doctor knows you are here' : 'You are checked in'}</h1>
          <div style={{ fontSize: 13, color: C.muted }}>{c.hospital?.name}{c.checkedInAt ? ` · ${noDesk ? 'reached' : 'scanned'} at ${formatTime(c.checkedInAt)}` : ''}</div>
        </div>
      </div>
      <div role="timer" aria-label="Time until the doctor sees you" data-testid="queue-ring"
        style={{ alignSelf: 'center', position: 'relative', width: 200, height: 200, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: C.text }}>
        <svg width="200" height="200" viewBox="0 0 200 200" aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0 }}>
          <circle cx="100" cy="100" r="92" fill="none" stroke={C.tint2} strokeWidth="8" />
          <circle cx="100" cy="100" r="92" fill="none" stroke={C.green} strokeWidth="8" strokeLinecap="round" transform="rotate(-90 100 100)"
            style={{ strokeDasharray: CIRC, strokeDashoffset: (CIRC * (1 - left / TOTAL)).toFixed(2), transition: 'stroke-dashoffset 1s linear' }} />
        </svg>
        <span style={{ position: 'relative', fontSize: 13, color: C.muted }}>Doctor sees you {soon ? '' : 'in'}</span>
        <span data-testid="queue-time" style={{ position: 'relative', fontSize: soon ? 28 : 38, fontWeight: 600, lineHeight: 1.2, fontVariantNumeric: 'tabular-nums' }}>{noDesk ? 'when ready' : soon ? 'very soon' : String(left)}</span>
        <span style={{ position: 'relative', fontSize: 13, color: C.muted }}>{soon ? 'stay close to the room' : 'seconds'}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
        <Tile label="Go to" value={`Room ${c.room || c.hospital?.room || ''}`} sub={c.hospital?.floor || ''} />
        <Tile testid="queue-ahead" label="Ahead of you" value={ahead === 0 ? 'No one' : `${ahead} patient${ahead === 1 ? '' : 's'}`} sub={ahead <= 1 ? 'You are next' : `About ${ahead * 10} minutes`} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', border: `1px solid ${C.border}`, borderRadius: 12 }}>
        <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 22, background: C.tint2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={C.dark} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
        </span>
        <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>{c.doctor?.name}</div>
          <div style={{ fontSize: 14, color: C.muted }}>Knows you are here · has your summary</div>
        </div>
      </div>
      <NoteRow icon={BELL} tint>{noDesk ? 'This screen moves on by itself when the doctor calls you in.' : 'I will ring your phone when it is your turn.'}</NoteRow>
      <Spacer />
      <SecondaryButton to={withQuery('/reports/add', { cid, back: `/v/${cid}/queue` })} testid="queue-add-report">Add a report for the doctor</SecondaryButton>
    </Screen>
  );
}
