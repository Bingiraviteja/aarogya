// Dev index of every route with real demo data (POST /api/demo/fixtures), for reviewers and tests.
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from './routes.js';
import { api, auth } from './api.js';

const CALL_FOR = {
  '/c/:cid/doctor': 'intake', '/c/:cid/summary': 'intake', '/c/:cid/consent': 'intake', '/c/:cid/waiting': 'requested',
  '/c/:cid/cancel': 'requested', '/c/:cid/new-time': 'suggested', '/c/:cid/incoming': 'ringing', '/c/:cid/missed': 'missed',
  '/c/:cid/call': 'in_call', '/c/:cid/preparing': 'drafting', '/c/:cid': 'sent', '/c/:cid/transcript': 'sent', '/c/:cid/rx': 'sent',
  '/c/:cid/schedule': 'sent', '/doctor/c/:cid': 'requested', '/doctor/c/:cid/past': 'requested', '/doctor/c/:cid/reports': 'requested',
  '/doctor/c/:cid/suggest': 'requested', '/doctor/c/:cid/call': 'in_call', '/doctor/c/:cid/no-answer': 'missed', '/doctor/c/:cid/after': 'drafting',
  '/doctor/c/:cid/summary': 'drafting', '/doctor/c/:cid/type': 'drafting', '/doctor/c/:cid/no-rx': 'drafting', '/doctor/c/:cid/rx': 'drafting',
  '/doctor/c/:cid/rx/:idx': 'drafting', '/doctor/c/:cid/pdf': 'drafting',
};
const VISIT_FOR = {
  '/v/:cid/pending': 'pending', '/v/:cid': 'booked', '/v/:cid/cancel': 'booked', '/v/:cid/checkin': 'booked', '/v/:cid/checkin-help': 'booked',
  '/v/:cid/queue': 'checked_in', '/v/:cid/turn': 'turn', '/v/:cid/room': 'in_room', '/doctor/room/:cid': 'checked_in',
  '/doctor/room/:cid/live': 'in_room', '/doctor/room/:cid/pdf': 'drafting',
};
const ORDER_FOR = {
  '/o/:oid/finding': 'finding', '/o/:oid/stores': 'options', '/o/:oid/confirm': 'quoted', '/o/:oid/placed': 'placed', '/o/:oid/cancel': 'placed', '/o/:oid': 'on_way',
};

export function fillRoute(path, fx) {
  if (!fx) return null;
  const sent = fx.consults.call.sent;
  let p = path;
  if (CALL_FOR[path]) p = p.replace(':cid', fx.consults.call[CALL_FOR[path]]);
  if (VISIT_FOR[path]) p = p.replace(':cid', fx.consults.visit[VISIT_FOR[path]]);
  if (ORDER_FOR[path]) p = p.replace(':oid', fx.orders[ORDER_FOR[path]]);
  p = p.replace(':idx', '0');
  if (path === '/reports/add') p += `?cid=${fx.consults.call.requested}`;
  if (['/visit/location', '/visit/area', '/visit/hospitals', '/buy/location', '/buy/address', '/reminders'].includes(path)) p += `?cid=${sent}`;
  return p;
}

export default function ScreensIndex() {
  const [fx, setFx] = useState(null);
  const [err, setErr] = useState(null);
  const [asAnitha, setAsAnitha] = useState(false);
  useEffect(() => {
    api.post('/api/demo/fixtures', {}).then((f) => {
      // On the hosted app this page never replaces a real sign-in with the demo people.
      const mine = (role) => import.meta.env.PROD && auth.signedIn(role) && !Object.values(f.tokens).includes(auth.token(role));
      if (!mine('patient')) auth.set('patient', f.tokens.patient);
      if (!mine('doctor')) auth.set('doctor', f.tokens.suresh);
      if (!mine('desk')) auth.set('desk', f.tokens.desk);
      setFx(f);
    }).catch(setErr);
  }, []);
  const switchDoctor = () => {
    if (!fx) return;
    const next = !asAnitha;
    auth.set('doctor', next ? fx.tokens.anitha : fx.tokens.suresh);
    setAsAnitha(next);
  };
  return (
    <div style={{ maxWidth: 480, margin: '0 auto', padding: 24, fontSize: 15 }}>
      <h1 style={{ margin: '0 0 8px', fontSize: 22 }}>All screens</h1>
      <p style={{ color: '#4B5F52', marginTop: 0 }}>Signed in as Ravi (patient), {asAnitha ? 'Dr. Anitha Reddy' : 'Dr. Suresh Rao'} (doctor) and the desk, with one consult, visit and order in every status.</p>
      <button type="button" onClick={switchDoctor} style={{ height: 44, padding: '0 14px', borderRadius: 12, border: '1px solid #D5EBDC', background: '#fff', marginBottom: 12 }}>
        Doctor: switch to {asAnitha ? 'Dr. Suresh Rao' : 'Dr. Anitha Reddy (hospital room)'}
      </button>
      <button type="button" data-testid="reset-demo" onClick={async () => {
        if (!window.confirm('Reset the demo? Every consult, order and reminder goes back to the starting data. People stay signed in.')) return;
        const r = await fetch('/api/demo/reset', { method: 'POST' });
        if (!r.ok) { window.alert('Reset is switched off on this server.'); return; }
        window.location.href = '/';
      }} style={{ height: 44, padding: '0 14px', borderRadius: 12, border: '1px solid #B42318', color: '#B42318', background: '#fff', marginBottom: 12, marginLeft: 8 }}>
        Reset demo
      </button>
      {err ? <div role="alert">Could not load fixtures: {err.message}</div> : null}
      {!fx && !err ? <div>Loading…</div> : null}
      {fx ? (
        <ol data-testid="screen-index" style={{ paddingLeft: 20, lineHeight: 2 }}>
          {ROUTES.map((r) => {
            const to = fillRoute(r.path, fx);
            return <li key={r.path}><Link data-testid={`screen-link-${r.name}`} data-path={r.path} to={to}>{r.wireframes}</Link> <span style={{ color: '#4B5F52', fontSize: 12 }}>{to} · {r.owner}</span></li>;
          })}
        </ol>
      ) : null}
    </div>
  );
}
