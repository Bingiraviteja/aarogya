// Shared bits for the hospital-visit screens (owner: hospital builder).
import React, { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useResource } from '../../api.js';
import { C, Screen, Loading, ErrorBox, TopBar } from '../../ui/index.js';

/** The visit consult, live: refetches on every event the visit can move on. */
export function useVisit(cid) {
  return useResource(cid ? `/api/consults/${cid}` : null, {
    live: ['consult.updated', 'visit.confirmed', 'visit.checked_in', 'visit.turn'],
  });
}

/**
 * When the visit moves on (sim hospital confirms, desk checks in, doctor ready), go to the matching screen.
 * moves: { booked: '/v/x', checked_in: '/v/x/queue', ... } — only statuses listed here navigate.
 */
export function useAdvance(consult, moves) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const status = consult?.status;
  let target = status ? moves[status] : null;
  // The doctor started the visit: the patient's phone goes straight into it. Recording stays off there until they
  // agree (InVisit), so a question nobody answered never holds the patient's phone outside the visit.
  if (target === pathname) target = null;
  useEffect(() => {
    // replace: the visit is one history entry, so Back leaves it instead of landing on a step that bounces forward.
    if (target) navigate(target, { replace: true });
  }, [target, navigate]);
}

/** True once the patient answered the recording question for this visit (Turn, or the InVisit toggle). */
export function consentAnswered(c) {
  return !!c?.consent && c.consent.record !== null && c.consent.record !== undefined && !!c.consent.at;
}

/** Loading / error frame with the screen's own background so nothing flashes. */
export function Frame({ loading, error, refetch, bg = C.white, back, title }) {
  return (
    <Screen bg={bg}>
      {back || title ? <TopBar back={back} title={title} /> : null}
      {error ? <ErrorBox error={error} onRetry={refetch} /> : null}
      {loading && !error ? <Loading /> : null}
    </Screen>
  );
}

/** Great-circle distance in km. */
export function haversineKm(a, b) {
  if (!a || !b) return null;
  const R = 6371;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** 1.234 → "1.2 km away"; 0.4 → "400 m away" */
export function farLabel(km) {
  if (km === null || km === undefined || !Number.isFinite(km)) return '';
  if (km < 1) return `${Math.max(100, Math.round((km * 1000) / 100) * 100)} m away`;
  return `${km.toFixed(1)} km away`;
}

/** "fever and cold, 2 days" from the intake. */
export function concernShort(intake) {
  const concern = String(intake?.concern || '').trim();
  const since = String(intake?.since || '').trim();
  if (!concern) return '';
  const c = concern.charAt(0).toLowerCase() + concern.slice(1);
  return since ? `${c}, ${since}` : c;
}

/** Google Maps directions to the hospital. */
export function mapsUrl(h) {
  if (!h) return 'https://www.google.com/maps';
  const dest = h.lat && h.lng ? `${h.lat},${h.lng}` : `${h.name} Hyderabad`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&travelmode=driving`;
}

export function firstName(name) {
  return String(name || '').trim().split(/\s+/)[0] || '';
}

/** Hospital building icon in the green tile (Hospital list, VisitBooked). */
export function HospitalTile() {
  return (
    <span aria-hidden="true" style={{ width: 48, height: 48, borderRadius: 12, background: C.tint2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke={C.dark} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 10h18v11H3z" /><path d="M8 10V4h8v6" /><path d="M12 5.5v3M10.5 7h3" /><path d="M6.5 13.5h2M6.5 17h2M15.5 13.5h2M15.5 17h2M10.5 21v-3.5h3V21" />
      </svg>
    </span>
  );
}

/** Icon + one line in a rounded row (VisitPending, VisitBooked, Queue, CheckIn notes). */
export function NoteRow({ icon, children, tint = false, white = false, testid }) {
  return (
    <div data-testid={testid} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12,
      background: tint ? C.tint : white ? C.white : undefined, border: tint ? 0 : `1px solid ${C.border}` }}>
      {icon}
      <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>{children}</div>
    </div>
  );
}

export function StrokeIcon({ d, children, size = 22, color = C.green }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      {d ? <path d={d} /> : children}
    </svg>
  );
}

export const BELL = <StrokeIcon><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" /><path d="M10 20a2 2 0 0 0 4 0" /></StrokeIcon>;
export const CLOCK = <StrokeIcon><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></StrokeIcon>;
export const PHONE = <StrokeIcon d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />;
export const SCAN = <StrokeIcon d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16" />;

/** The three pulsing dots (VisitPending header + "Waiting for the hospital"). */
export function PulseDots({ box = 28 }) {
  return (
    <span style={{ width: box, height: box, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <span aria-hidden="true" style={{ display: 'flex', gap: 4 }}>
        {[0, 0.2, 0.4].map((d) => (
          <span key={d} className="hv-dot" style={{ animationDelay: `${d}s` }} />
        ))}
      </span>
    </span>
  );
}

/** Keyframes used by the hospital screens (dots, room bars, recording blink). */
export function HospitalStyles() {
  return (
    <style>{`
.hv-dot{display:inline-block;width:6px;height:6px;border-radius:3px;background:#0B6B2B;animation:hvdot 1.2s ease-in-out infinite}
@keyframes hvdot{0%,100%{opacity:.25}50%{opacity:1}}
.hv-bar{width:4px;height:20px;border-radius:2px;background:#0B9E3A;animation:hvlisten 1s ease-in-out infinite}
@keyframes hvlisten{0%,100%{transform:scaleY(.25)}50%{transform:scaleY(1)}}
.hv-rec{animation:hvrec 1.4s ease-in-out infinite}
@keyframes hvrec{0%,100%{opacity:1}50%{opacity:.3}}
@media (prefers-reduced-motion: reduce){.hv-dot,.hv-bar,.hv-rec{animation:none}}
`}</style>
  );
}

/** "/visit/hospitals" + {cid, lat, lng} → "/visit/hospitals?cid=…&lat=…" (empty values dropped). */
export function withQuery(path, params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
