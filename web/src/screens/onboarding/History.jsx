// History (/history): what is ongoing + every doctor you have consulted, each opening its result.
// Wireframe: wireframes/History.dc.html
import React from 'react';
import { Link } from 'react-router-dom';
import { Screen, Spacer, BackButton, Icon, DoctorPhoto, Loading, ErrorBox, PrimaryButton, C, T, isToday } from '../../ui/index.js';
import { useResource } from '../../api.js';
import { startFreshIntake } from '../consult-request/intakeStore.js';

const KIND_ICON = { visit: 'building', order: 'cart', call: 'phone' };

function OngoingRow({ item }) {
  return (
    <Link to={item.to} data-testid={`history-ongoing-${item.kind}`}
      style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, boxSizing: 'border-box', padding: '10px 16px', border: `2px solid ${C.green}`,
        background: C.tint, borderRadius: 12, color: C.text, textDecoration: 'none' }}>
      <Icon name={KIND_ICON[item.kind] || 'clock'} size={22} color={C.green} />
      <span style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 16, fontWeight: 600 }}>{item.title}</span>
        <span style={{ fontSize: 14, color: C.muted }}>{item.sub}</span>
      </span>
      <Icon name="chevron" size={20} />
    </Link>
  );
}

function consultLine(c) {
  const when = c.type === 'visit'
    ? (isToday(c.at) ? 'Hospital visit today' : `Hospital visit on ${c.date}`)
    : (isToday(c.at) ? 'Call today' : `Call on ${c.date}`);
  const concern = String(c.concern || '').trim().toLowerCase();
  return concern ? `${when} · ${concern}` : when;
}

function DoctorCard({ entry, index }) {
  const d = entry.doctor || {};
  const latest = entry.consults[0];
  const hospital = entry.consults.find((c) => c.hospital)?.hospital;
  const what = ['Summary', 'recording', latest.hasRx ? 'prescription' : null].filter(Boolean).join(', ');
  return (
    <Link to={latest.to} data-testid={`history-doctor-${index}`} data-type={latest.type}
      style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white,
        color: C.text, textDecoration: 'none' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {d.photo ? <DoctorPhoto doctor={d} size={52} bg={C.tint} /> : (
          <span aria-hidden="true" style={{ width: 52, height: 52, borderRadius: 26, background: C.tint2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Icon name="user" size={26} />
          </span>
        )}
        <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
          <span style={{ fontSize: 17, fontWeight: 600 }}>{d.name}</span>
          <span style={{ fontSize: 14, color: C.muted }}>{[d.specialty, hospital].filter(Boolean).join(' · ')}</span>
        </span>
        <Icon name="chevron" size={20} />
      </span>
      <span style={{ fontSize: 15, lineHeight: 1.4 }}>{consultLine(latest)}</span>
      {entry.consults.length > 1 ? (
        <span style={{ fontSize: 13, color: C.muted, marginTop: -6 }}>
          {entry.consults.length - 1} earlier {entry.consults.length - 1 === 1 ? 'consultation' : 'consultations'}
        </span>
      ) : null}
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 10, borderTop: `1px solid ${C.border}`, fontSize: 13, color: C.muted }}>
        <Icon name="file" size={16} color={C.green} />{what}
      </span>
    </Link>
  );
}

export default function History() {
  const { data, error, loading, refetch } = useResource('/api/patient/history', {
    live: ['consult.updated', 'order.updated', 'visit.confirmed', 'rx.ready'],
  });

  if (!data && loading) return <Screen testid="history-loading"><Loading /></Screen>;
  if (!data && error) return <Screen testid="history-error"><ErrorBox error={error} onRetry={refetch} /></Screen>;

  const ongoing = data.ongoing || [];
  const doctors = data.doctors || [];

  return (
    <Screen testid="history-screen" gap={12}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <BackButton to="/" testid="history-back" />
        <h1 style={T.h1}>Your history</h1>
      </div>
      {ongoing.length ? (
        <>
          <h2 style={T.h2}>Ongoing</h2>
          {ongoing.map((o) => <OngoingRow key={`${o.kind}${o.id}`} item={o} />)}
        </>
      ) : null}
      <h2 style={T.h2}>Your doctors</h2>
      {doctors.length ? doctors.map((e, i) => <DoctorCard key={e.doctor?.id || i} entry={e} index={i} />) : (
        <div data-testid="history-empty" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 15, lineHeight: 1.5, color: C.muted }}>No consultations yet. Tell Aarogya what is bothering you and it will find you a doctor.</div>
          <PrimaryButton to="/talk" onClick={startFreshIntake} icon="mic" size="md" testid="history-talk">Talk to Aarogya</PrimaryButton>
        </div>
      )}
      <Spacer />
      <div style={T.note}>Everything from a consultation stays with that doctor.</div>
    </Screen>
  );
}
