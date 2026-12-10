// Helpers shared by the consult-request screens (Talk, TypeChat, AddReport, Handoff, MySummary, Consent,
// Waiting, CancelCallback, NewTime, Emergency).
import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api, useResource } from '../../api.js';
import { useLang } from '../../i18n/index.js';
import { Screen, TopBar, Loading, ErrorBox, C } from '../../ui/index.js';

/** The consult behind :cid, live-refreshed on every event that can change what these screens show. */
export function useConsult(cid, extra = []) {
  return useResource(cid ? `/api/consults/${cid}` : null, {
    live: ['consult.updated', 'call.ringing', 'call.answered', 'call.declined', 'call.ended', 'call.missed', 'rx.ready',
      'report.added', 'report.asked', 'time.suggested', ...extra],
  });
}

/** Loading / error frame for a data screen, keeping the wireframe's top bar so Back still works. */
export function Pending({ res, title, back }) {
  return (
    <Screen>
      <TopBar back={back} title={title} />
      {res.error ? <ErrorBox error={res.error} onRetry={res.refetch} /> : <Loading />}
    </Screen>
  );
}

/** After an intake (spoken or typed): create the call consultation, attach any reports added before it. */
export async function createConsultFromIntake(intake) {
  const c = await api.post('/api/consults', { type: 'call', intake });
  try {
    await api.post(`/api/consults/${c.id}/claim-reports`);
  } catch { /* no pending reports is fine */ }
  return c;
}

/** "Telugu · Change" chip → Language screen, coming back here afterwards. */
export function LangChip({ back, testid }) {
  const { name } = useLang();
  return (
    <Link
      to="/start"
      state={{ back }}
      data-testid={testid}
      style={{
        height: 48, padding: '0 14px', borderRadius: 24, border: `1px solid ${C.green}`, background: C.tint, fontFamily: 'inherit',
        fontSize: 15, fontWeight: 600, color: C.dark, display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box',
        textDecoration: 'none', flexShrink: 0,
      }}
    >
      {name} · Change
    </Link>
  );
}

/** Chat column: newest at the bottom (like the wireframe's flex-end list), scrolls when it overflows. */
export function ChatColumn({ children, testid }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  });
  return (
    <div ref={ref} data-testid={testid} style={{ flexGrow: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>{children}</div>
    </div>
  );
}

/** "Fever and cold" + "2 days" → "fever and cold, 2 days" (Handoff summary line). */
export function summaryLine(intake) {
  const i = intake || {};
  return [String(i.concern || '').toLowerCase(), i.since].filter(Boolean).join(', ');
}

/** ["Telugu","Hindi","English"] → "Telugu, Hindi and English". */
export function andList(xs = []) {
  const a = xs.filter(Boolean);
  if (a.length <= 1) return a.join('');
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
}

/** Relative "added just now" / "added 5 min ago" / "added at 6:30 PM". */
export function addedAgo(iso, now = Date.now()) {
  const m = Math.floor((now - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(m) || m < 1) return 'added just now';
  if (m < 60) return `added ${m} min ago`;
  return `added at ${new Date(iso).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })}`;
}
