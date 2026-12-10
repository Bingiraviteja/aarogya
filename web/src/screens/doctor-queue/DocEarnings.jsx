// DocEarnings (wireframe DocEarnings): today's total, latest consultations, monthly PDF from the server.
import React from 'react';
import { Screen, TopBar, Spacer, SecondaryButton, Loading, ErrorBox, C, rupees } from '../../ui/index.js';
import { useResource, auth } from '../../api.js';
import { InfoStrip } from './common.jsx';

export default function DocEarnings() {
  const { data, error, refetch } = useResource('/api/doctor/earnings', { live: ['rx.ready', 'consult.updated'] });
  const token = auth.token('doctor');
  const pdfHref = `/api/doctor/earnings/pdf?t=${encodeURIComponent(token || '')}`;
  return (
    <Screen testid="docearnings">
      <TopBar back="/doctor" title="Earnings" />
      {error && !data ? <ErrorBox error={error} onRetry={refetch} /> : null}
      {!data && !error ? <Loading /> : null}
      {data ? (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: 20, borderRadius: 20, background: C.tint, border: `1px solid ${C.border}` }}>
            <div style={{ fontSize: 14, color: C.muted }}>Today</div>
            <div data-testid="docearnings-today" style={{ fontSize: 34, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{rupees(data.today)}</div>
            <div data-testid="docearnings-count" style={{ fontSize: 15, color: C.muted }}>{data.count} consultation{data.count === 1 ? '' : 's'}</div>
          </div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>Latest</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {data.latest.length ? data.latest.map((x, i) => (
              <div key={`${x.consultId || x.name}-${x.at}`} data-testid={`docearnings-item-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', border: `1px solid ${C.border}`, borderRadius: 12 }}>
                <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{x.name}</div>
                  <div style={{ fontSize: 14, color: C.muted }}>{x.kind} · {x.time}</div>
                </div>
                <div style={{ fontSize: 16, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{rupees(x.fee)}</div>
              </div>
            )) : <div style={{ fontSize: 15, color: C.muted }}>No consultations yet.</div>}
          </div>
          <InfoStrip icon="clock" border>Paid to your bank account every {data.payoutDay || 'Monday'}.</InfoStrip>
        </>
      ) : null}
      <Spacer />
      <SecondaryButton href={pdfHref} download="earnings.pdf" testid="docearnings-pdf">Download this month as PDF</SecondaryButton>
    </Screen>
  );
}
