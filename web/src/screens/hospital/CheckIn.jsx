// CheckIn (wireframe CheckIn.dc.html): a real QR code of the check-in code (reception scans it at /desk).
// Advances live to Queue on visit.checked_in.
import React, { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { C, Screen, TopBar, NurseSays, SecondaryButton, slotLabel } from '../../ui/index.js';
import { useVisit, useAdvance, Frame, NoteRow, SCAN, firstName } from './common.jsx';

/** QR modules for `text` → one SVG path, plus the module count. High error correction so the logo can sit in the middle. */
export function qrPath(text) {
  const qr = QRCode.create(String(text), { errorCorrectionLevel: 'H' });
  const n = qr.modules.size;
  let d = '';
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (qr.modules.get(r, c)) d += `M${c} ${r}h1v1h-1z`;
    }
  }
  return { d, n };
}

export function CheckInQr({ code, size = 232 }) {
  const qr = useMemo(() => (code ? qrPath(code) : null), [code]);
  if (!qr) return null;
  const { d, n } = qr;
  const box = (n * 6) / 21; // logo plate, same share of the code as in the wireframe
  const at = (n - box) / 2;
  const logo = box * 0.75;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} aria-hidden="true" data-testid="checkin-qr-svg" data-code={code}>
      <path d={d} fill={C.dark} shapeRendering="crispEdges" />
      <rect x={at} y={at} width={box} height={box} rx={box / 4} fill="#FFFFFF" />
      <g transform={`translate(${(n - logo) / 2} ${(n - logo) / 2}) scale(${logo / 40})`}>
        <rect width="40" height="40" rx="10" fill="#0B9E3A" />
        <path d="M20 9c-7.2 0-13 4.5-13 10 0 3.1 1.8 5.8 4.7 7.7L10.5 32l5.6-3.3c1.2.3 2.5.4 3.9.4 7.2 0 13-4.5 13-10S27.2 9 20 9z" fill="#FFFFFF" />
        <path d="M12.5 19.5h3.5l2-4 3 8 2-4h4.5" fill="none" stroke="#0B9E3A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

export default function CheckIn() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, loading, refetch } = useVisit(cid);
  useAdvance(c, { checked_in: `/v/${cid}/queue`, turn: `/v/${cid}/turn`, in_room: `/v/${cid}/room` });

  if (!c) return <Frame bg={C.tint} loading={loading} error={error} refetch={refetch} />;

  return (
    <Screen bg={C.tint} testid="checkin">
      <TopBar back={() => navigate(`/v/${cid}`, { replace: true })} title="Check in" />
      <NurseSays k="CheckIn.show" />
      <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        {c.checkinCode ? (
          <div role="img" aria-label="Your check-in QR code" data-testid="checkin-qr"
            style={{ display: 'flex', padding: 20, borderRadius: 24, background: C.white, border: `2px solid ${C.green}`, boxShadow: '0 10px 30px rgba(11, 107, 43, 0.14)' }}>
            <CheckInQr code={c.checkinCode} />
          </div>
        ) : (
          <div style={{ padding: 20, borderRadius: 24, background: C.white, border: `1px solid ${C.border}`, fontSize: 15, color: C.muted, textAlign: 'center', maxWidth: 260 }}>
            The hospital has not confirmed your slot yet. Your code comes when they do.
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, textAlign: 'center' }}>
          <div style={{ fontSize: 20, fontWeight: 600 }}>{firstName(c.patient?.name)}</div>
          <div style={{ fontSize: 15, color: C.muted }}>{c.doctor?.name} · {slotLabel(c.slot)}</div>
          {c.checkinCode ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 14, color: C.muted }}>
              Check-in code{' '}
              <span data-testid="checkin-code" style={{ padding: '6px 14px', borderRadius: 16, background: C.dark, color: C.white, fontSize: 16, fontWeight: 600, letterSpacing: '0.08em' }}>{c.checkinCode}</span>
            </div>
          ) : null}
        </div>
      </div>
      <NoteRow icon={SCAN} white>Reception scans this. The doctor is told you are here.</NoteRow>
      <SecondaryButton to={`/v/${cid}/checkin-help`} replace testid="checkin-help">I can't find the reception</SecondaryButton>
    </Screen>
  );
}

