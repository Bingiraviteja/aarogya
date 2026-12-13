// Waiting (/c/:cid/waiting): callback requested. Wireframe: wireframes/Waiting.dc.html
// The countdown shows only while the auto-doctor drives (the server gives the ring time); with a real doctor it says
// "Doctor calls soon". Live: call.ringing → the Incoming overlay (consult-call) takes over; time.suggested → NewTime;
// report.asked → "Add a report" is highlighted.
import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Screen, DoneMark, DoctorRow, FactsCard, Icon, CountdownRing, SecondaryButton, formatTime, slotLabel, C } from '../../ui/index.js';
import { api, useLive, useCatchUp } from '../../api.js';
import { consultLink } from '../../links.js';
import { useConsult, Pending } from './shared.jsx';

const STAY = ['requested', 'ringing'];

function useEta(cid, status, version) {
  const [eta, setEta] = useState(null);
  useEffect(() => {
    if (status !== 'requested') { setEta(null); return undefined; }
    let alive = true;
    const t0 = Date.now();
    api.get(`/api/consults/${cid}/eta`).then((e) => {
      if (!alive) return;
      const skew = new Date(e.now).getTime() - (t0 + Date.now()) / 2;
      setEta({ ...e, ringAtLocal: e.ringAt ? new Date(e.ringAt).getTime() - skew : null });
    }).catch(() => alive && setEta(null));
    return () => { alive = false; };
  }, [cid, status, version]);
  return eta;
}

export default function Waiting() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const res = useConsult(cid);
  const c = res.data;
  const [version, setVersion] = useState(0);
  const [asked, setAsked] = useState(false);
  const [now, setNow] = useState(Date.now());
  const eta = useEta(cid, c?.status, version);

  useLive(['time.suggested'], () => navigate(`/c/${cid}/new-time`, { replace: true }), { consultId: cid });
  useLive(['report.asked'], () => setAsked(true), { consultId: cid });
  useLive(['consult.updated'], () => setVersion((v) => v + 1), { consultId: cid });
  // Back after a gap (screen off, connection dropped): the consult is re-read by useConsult; read the ring time again too.
  useCatchUp(() => setVersion((v) => v + 1), 'patient');

  // Follow the consultation when it moves on (missed, in call, new time, cancelled…). Ringing stays: the overlay shows.
  useEffect(() => {
    if (!c || STAY.includes(c.status)) return;
    navigate(c.status === 'cancelled' ? '/' : consultLink(c), { replace: true });
  }, [c?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const counting = !!(eta?.ringAtLocal && eta.ringAtLocal > now);
  useEffect(() => {
    if (!eta?.ringAtLocal) return undefined;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [eta?.ringAtLocal]);

  if (!c) return <Pending res={res} title="Callback requested" />;

  const reportAsked = asked || (c.reportAskedAt && !(c.reports || []).some((r) => new Date(r.addedAt) > new Date(c.reportAskedAt)));
  const left = counting ? Math.max(0, Math.ceil((eta.ringAtLocal - now) / 1000)) : 0;
  const total = eta?.total || 10;
  const slotLater = c.slot && new Date(c.slot).getTime() > now + 60000;

  return (
    <Screen testid="waiting">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <DoneMark size={28} />
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, color: C.text }}>Callback requested</h1>
      </div>
      <div style={{ alignSelf: 'center' }} role="timer" aria-label={counting ? `Doctor calls in ${left} seconds` : 'Doctor calls soon'}>
        <CountdownRing left={counting ? left : (eta?.ringAtLocal || c.status === 'ringing') ? 0 : total} total={total} size={200} stroke={8}>
          {counting ? (
            <div data-testid="waiting-countdown" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: C.muted }}>Doctor calls in</span>
              <span style={{ fontSize: 38, fontWeight: 600, lineHeight: 1.2, fontVariantNumeric: 'tabular-nums' }} data-testid="waiting-seconds">{left}</span>
              <span style={{ fontSize: 13, color: C.muted }}>seconds</span>
            </div>
          ) : c.status === 'ringing' || (eta?.ringAtLocal && !counting) ? (
            <div data-testid="waiting-now" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: C.muted }}>Doctor is</span>
              <span style={{ fontSize: 34, fontWeight: 600, lineHeight: 1.2 }}>calling</span>
              <span style={{ fontSize: 13, color: C.muted }}>now</span>
            </div>
          ) : slotLater ? (
            <div data-testid="waiting-slot" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: C.muted }}>Doctor calls at</span>
              <span style={{ fontSize: 30, fontWeight: 600, lineHeight: 1.2 }}>{formatTime(c.slot)}</span>
              <span style={{ fontSize: 13, color: C.muted }}>{slotLabel(c.slot).split(',')[0]}</span>
            </div>
          ) : (
            <div data-testid="waiting-soon" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: C.muted }}>Doctor calls</span>
              <span style={{ fontSize: 38, fontWeight: 600, lineHeight: 1.2 }}>soon</span>
              <span style={{ fontSize: 13, color: C.muted }}>{c.doctor?.callbackMins ? `within ${c.doctor.callbackMins} min` : ''}</span>
            </div>
          )}
        </CountdownRing>
      </div>
      <DoctorRow doctor={c.doctor} sub={`${c.doctor?.specialty || ''} · will call you here`} />
      <FactsCard
        intake={c.intake}
        action={(
          <Link to={`/c/${cid}/summary`} aria-label="Play summary" data-testid="waiting-summary"
            style={{ width: 48, height: 48, borderRadius: 24, border: `1px solid ${C.green}`, background: C.tint, display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: 0 }}>
            <Icon name="play" size={20} color={C.green} fill="none" />
          </Link>
        )}
      />
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {reportAsked ? (
          <div role="status" data-testid="waiting-report-asked" style={{ fontSize: 14, lineHeight: 1.5, color: C.dark, fontWeight: 600, textAlign: 'center' }}>
            {c.doctor?.name || 'The doctor'} asked for a report.
          </div>
        ) : null}
        <div style={{ fontSize: 14, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Keep this phone nearby. It will ring like a normal call.</div>
        <div style={{ display: 'flex', gap: 12 }}>
          <SecondaryButton to={`/reports/add?cid=${cid}&back=/c/${cid}/waiting`} testid="waiting-add-report"
            style={{ flex: 1, ...(reportAsked ? { border: `2px solid ${C.green}`, background: C.tint } : null) }}
            data-highlight={reportAsked ? 'true' : undefined}>
            Add a report
          </SecondaryButton>
          <SecondaryButton tone="muted" to={`/c/${cid}/cancel`} testid="waiting-cancel" style={{ flex: 1 }}>Cancel request</SecondaryButton>
        </div>
      </div>
    </Screen>
  );
}
