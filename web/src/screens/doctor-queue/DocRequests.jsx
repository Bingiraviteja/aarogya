// DocRequests (wireframe DocRequests): live queue, longest wait first. Calls → Doctor, hospital patients → Room.
import React from 'react';
import { Link } from 'react-router-dom';
import { Screen, TopBar, Spacer, Loading, ErrorBox, Icon, C } from '../../ui/index.js';
import { useResource } from '../../api.js';
import { useNow, queueKind, concernLine, note } from './common.jsx';

const LIVE = ['doctor.queue', 'consult.updated', 'call.ringing', 'call.ended', 'call.missed', 'call.answered', 'call.declined', 'visit.checked_in', 'visit.turn', 'time.suggested'];

function Row({ row, next, now, i }) {
  return (
    <Link to={row.to} data-testid={`docrequests-row-${i}`} data-cid={row.id}
      style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 14, border: next ? `2px solid ${C.green}` : `1px solid ${C.border}`, borderRadius: 16, background: next ? C.tint : C.white, color: C.text, textDecoration: 'none', boxSizing: 'border-box' }}>
      <span role="img" aria-label={row.name} style={{ width: 52, height: 52, borderRadius: 26, background: next ? C.dark : C.tint2, color: next ? C.white : C.dark, fontSize: 22, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {(row.name || '?')[0].toUpperCase()}
      </span>
      <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 17, fontWeight: 600 }}>{row.who}</span>
          {next ? <span style={{ padding: '2px 8px', borderRadius: 10, background: C.dark, color: C.white, fontSize: 12, fontWeight: 600 }}>Next</span> : null}
        </span>
        <span style={{ fontSize: 15, lineHeight: 1.4 }}>{concernLine(row)}</span>
        <span data-testid={`docrequests-kind-${i}`} style={{ fontSize: 13, color: C.muted }}>{queueKind(row, now)}</span>
      </span>
      <Icon name="chevron" size={20} />
    </Link>
  );
}

export default function DocRequests() {
  const now = useNow(15000);
  const { data, error, refetch } = useResource('/api/doctor/queue', { live: LIVE, poll: 30000 });
  const rows = data?.requests || [];
  return (
    <Screen gap={12} testid="docrequests">
      <TopBar back="/doctor" title="Patients waiting"
        sub={data ? (rows.length ? `${rows.length} request${rows.length === 1 ? '' : 's'} · longest wait first` : 'No requests right now') : ' '} />
      {error && !data ? <ErrorBox error={error} onRetry={refetch} /> : null}
      {!data && !error ? <Loading /> : null}
      {rows.map((r, i) => <Row key={r.id} row={r} i={i} next={i === 0} now={now} />)}
      {data && !rows.length ? (
        <div data-testid="docrequests-empty" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '48px 0', textAlign: 'center' }}>
          <div aria-hidden="true" style={{ width: 112, height: 112, borderRadius: 56, background: C.tint, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="phone" size={48} color={C.green} strokeWidth={1.5} />
          </div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>Nobody is waiting</h2>
          <div style={{ fontSize: 15, lineHeight: 1.5, color: C.muted, maxWidth: 280 }}>New callback requests and checked-in patients show here at once.</div>
        </div>
      ) : null}
      <Spacer />
      <div style={note}>Tap a patient to hear their concern before you call.</div>
    </Screen>
  );
}
