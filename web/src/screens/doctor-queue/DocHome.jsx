// DocHome (wireframe DocHome): Online/Offline toggle, live queue counts, reminders, earnings, bottom tabs.
import React, { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Screen, Spacer, DoctorPhoto, Loading, ErrorBox, Icon, C, rupees } from '../../ui/index.js';
import { api, useResource, enablePush } from '../../api.js';
import { DocTabs, useNow, greeting, waitMin, minutesWord } from './common.jsx';

const LIVE = ['doctor.queue', 'consult.updated', 'call.ringing', 'call.ended', 'call.missed', 'visit.checked_in', 'visit.turn', 'time.suggested', 'rx.ready'];

const ringCss = `
.dq-ring{position:absolute;left:0;top:0;right:0;bottom:0;border-radius:16px;background:#0B9E3A;opacity:0;animation:dqcta 2.2s ease-out infinite}
@keyframes dqcta{0%{transform:scale(1);opacity:.3}100%{transform:scale(1.06,1.3);opacity:0}}
@media (prefers-reduced-motion: reduce){.dq-ring{animation:none}}
`;

function MenuRow({ to, icon, title, sub, right, testid }) {
  return (
    <Link to={to} data-testid={testid} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 68, boxSizing: 'border-box', padding: '12px 16px', border: `1px solid ${C.border}`, borderRadius: 14, background: C.white, color: C.text, textDecoration: 'none' }}>
      <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 12, background: C.tint2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 20, fontWeight: 600, color: C.dark }}>
        {icon === 'rupee' ? '₹' : <Icon name={icon} size={22} />}
      </span>
      <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
        <span style={{ fontSize: 16, fontWeight: 600 }}>{title}</span>
        <span style={{ fontSize: 13, color: C.muted }}>{sub}</span>
      </span>
      {right}
    </Link>
  );
}

const badge = (dark) => ({
  minWidth: 28, height: 28, boxSizing: 'border-box', padding: '0 8px', borderRadius: 14, background: dark ? C.dark : C.tint2,
  color: dark ? C.white : C.dark, fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center',
});

export default function DocHome() {
  const features = useResource('/api/features').data || {};
  const now = useNow(15000);
  const home = useResource('/api/doctor/home', { live: LIVE });
  const queue = useResource('/api/doctor/queue', { live: LIVE });
  const agenda = useResource('/api/doctor/agenda', { live: LIVE });
  const past = useResource('/api/doctor/past?limit=5', { live: ['rx.ready', 'consult.updated'] }).data;
  const [busy, setBusy] = useState(false);
  const [toggleErr, setToggleErr] = useState(null);

  if (home.error && !home.data) return <Screen><ErrorBox error={home.error} onRetry={home.refetch} /></Screen>;
  if (!home.data) return <Screen><Loading /></Screen>;

  const d = home.data.doctor;
  if (d && !d.name) return <Navigate to="/doctor/login?step=profile" replace />;
  const online = !!d?.online;
  const rows = queue.data?.requests || [];
  const waiting = queue.data ? rows.length : home.data.waiting;
  const longest = queue.data ? rows.reduce((m, r) => Math.max(m, waitMin(r.waitedFrom, now)), 0) : home.data.longestWaitMin;
  const callbacks = queue.data ? rows.filter((r) => r.type === 'call').length : home.data.callbacks;
  const atHospital = queue.data ? rows.filter((r) => r.type === 'visit').length : home.data.atHospital;
  const today = (agenda.data?.reminders || []).filter((x) => x.today);
  const nextRem = today[0];
  const earn = home.data.earnings || { today: 0, count: 0 };

  const toggle = async () => {
    setBusy(true);
    setToggleErr(null);
    try {
      await api.put('/api/doctor/online', { online: !online });
      home.setData((h) => ({ ...h, doctor: { ...h.doctor, online: !online } }));
      if (!online) enablePush('doctor');
      home.refetch();
    } catch (e) {
      setToggleErr(e);
    } finally {
      setBusy(false);
    }
  };

  const reqSub = [callbacks ? `${callbacks} callback${callbacks === 1 ? '' : 's'}` : null, atHospital ? `${atHospital} at the hospital` : null].filter(Boolean).join(' · ') || 'No requests right now';
  const remSub = nextRem ? `${nextRem.title.replace(/,\s*\d+$/, '')} at ${nextRem.time}` : 'Nothing for today';

  return (
    <Screen pad={24} style={{ paddingBottom: 0 }} testid="dochome">
      <style>{ringCss}</style>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <DoctorPhoto doctor={d} size={48} bg={C.tint} />
        <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <div style={{ fontSize: 13, color: C.muted }}>{greeting(now)}</div>
          <h1 style={{ margin: 0, fontSize: 19, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{d?.name}</h1>
        </div>
        <button type="button" aria-pressed={online} onClick={toggle} disabled={busy} data-testid="dochome-online"
          aria-label={online ? 'You are online. Tap to go offline' : 'You are offline. Tap to go online'}
          style={{ display: 'flex', alignItems: 'center', gap: 6, height: 48, padding: '0 14px', borderRadius: 24, border: `1px solid ${online ? C.green : C.offline}`, background: online ? C.tint : C.white, fontFamily: 'inherit', fontSize: 14, fontWeight: 600, color: online ? C.dark : C.muted, cursor: 'pointer', flexShrink: 0 }}>
          <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, background: online ? C.green : C.offline }} />
          {online ? 'Online' : 'Offline'}
        </button>
      </div>
      {!online ? (
        <div role="status" data-testid="dochome-offline-note" style={{ fontSize: 15, lineHeight: 1.5, color: C.text, fontWeight: 600 }}>
          You are offline. Patients are not sent to you until you go online.
        </div>
      ) : null}
      {toggleErr ? <ErrorBox error={toggleErr} /> : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: 20, borderRadius: 20, background: C.tint, border: `1px solid ${C.border}` }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div data-testid="dochome-waiting" style={{ fontSize: 26, fontWeight: 600, lineHeight: 1.3 }}>
            {waiting ? `${waiting} patient${waiting === 1 ? '' : 's'} waiting` : 'No patients waiting'}
          </div>
          <div data-testid="dochome-longest" style={{ fontSize: 15, color: C.muted }}>
            {waiting ? (longest ? `Longest wait is ${minutesWord(longest)}` : 'Longest wait is under a minute') : 'New requests show here at once.'}
          </div>
        </div>
        <div style={{ position: 'relative' }}>
          {waiting ? <div className="dq-ring" aria-hidden="true" /> : null}
          <Link to="/doctor/requests" data-testid="dochome-start"
            style={{ position: 'relative', height: 64, borderRadius: 16, background: C.primary, color: C.white, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, fontSize: 20, fontWeight: 600, textDecoration: 'none' }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true"><path d="M8 5l11 7-11 7z" /></svg>
            Start consultation
          </Link>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <MenuRow to="/doctor/requests" icon="phone" title="Call requests" sub={reqSub} testid="dochome-requests"
          right={<span data-testid="dochome-requests-count" style={badge(true)}>{waiting}</span>} />
        <MenuRow to="/doctor/reminders" icon="bell" title="Reminders" sub={remSub} testid="dochome-reminders"
          right={today.length ? <span data-testid="dochome-reminders-count" style={badge(false)}>{today.length}</span> : null} />
        <MenuRow to="/doctor/earnings" icon="rupee" title="Earnings" sub={`${earn.count} consultation${earn.count === 1 ? '' : 's'} today`} testid="dochome-earnings"
          right={<span data-testid="dochome-earnings-total" style={{ fontSize: 17, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{rupees(earn.today)}</span>} />
      </div>
      {past?.past?.length ? (
        <div data-testid="dochome-past" style={{ display: 'flex', flexDirection: 'column', gap: 10, flexShrink: 0 }}>
          <h2 style={{ margin: '4px 0 0', fontSize: 17, fontWeight: 600, color: C.text }}>Previous consultations</h2>
          {past.past.map((x, i) => (
            <MenuRow key={x.id} to={`/doctor/c/${x.id}/past?from=home`} icon={x.type === 'visit' ? 'building' : 'phone'} testid={`dochome-past-${i}`}
              title={`${x.name}${x.age ? `, ${x.age}` : ''}`}
              sub={[x.date, x.concern, x.medicines.length ? x.medicines.join(', ') : x.noMedicines ? 'no medicines' : ''].filter(Boolean).join(' · ')} />
          ))}
        </div>
      ) : null}
      <Spacer />
      <DocTabs current="home" />
      {features.doctorPick ? <Link to="/doctor/login" data-testid="dochome-switch" style={{ minHeight: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 600, color: C.dark }}>Join as another doctor</Link> : null}
    </Screen>
  );
}
