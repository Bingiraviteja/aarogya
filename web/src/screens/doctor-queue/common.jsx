// Small helpers shared by the doctor-queue screens (owned by doctor-queue).
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { C, Icon, minutesSince, istParts, nextSlot, todayAt, tomorrowAt, slotLabel, isToday } from '../../ui/index.js';
import { langName } from '../../i18n/index.js';

/** Re-render every `ms` so wait times computed from timestamps stay live. */
export function useNow(ms = 15000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export const who = (p) => (p ? `${p.name || 'Patient'}${p.age ? `, ${p.age}` : ''}` : 'Patient');
export const firstName = (p) => String(p?.name || 'the patient').split(/\s+/)[0];
export const pronoun = (p) => (p?.sex === 'Male' ? 'his' : p?.sex === 'Female' ? 'her' : 'their');
export const subject = (p) => (p?.sex === 'Male' ? 'He' : p?.sex === 'Female' ? 'She' : 'They');
export const speaks = (code) => langName(code || 'en');

export function waitedFrom(c) {
  if (!c) return null;
  return c.type === 'visit' ? c.checkedInAt || c.createdAt : c.requestedAt || c.createdAt;
}

export function waitMin(from, now = new Date()) {
  return from ? minutesSince(from, now) : 0;
}

export function minutesWord(n) {
  return `${n} minute${n === 1 ? '' : 's'}`;
}

export function greeting(now = new Date()) {
  const h = istParts(now).hh;
  if (h < 4) return 'Good evening';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Queue row line for the list: "Callback · waiting 4 min" etc. (live from timestamps). */
export function queueKind(row, now = new Date()) {
  const w = waitMin(row.waitedFrom, now);
  if (row.type === 'visit') {
    if (row.status === 'turn') return 'At the hospital · called in';
    if (row.status === 'in_room') return 'At the hospital · in your room';
    return `At the hospital · checked in ${w < 2 ? 'just now' : `${w} min ago`}`;
  }
  if (row.status === 'suggested') return `Callback · you suggested ${slotLabel(row.suggestedTime, now).replace(/^Today, /, '')}`;
  if (row.status === 'missed') return 'Callback · missed your call';
  if (row.status === 'ringing') return 'Callback · ringing now';
  return `Callback · waiting ${w} min`;
}

/** "Fever and cold for 2 days" / "Headache and body ache, 3 days" (visits use the comma form, like the wireframe). */
export function concernLine(row) {
  if (!row.concern) return '';
  if (!row.since) return row.concern;
  return row.type === 'visit' ? `${row.concern}, ${row.since}` : `${row.concern} for ${row.since}`;
}

/**
 * DocSuggest slots computed from the real clock (wireframe: In 30 minutes / after your follow-up /
 * last slot today / first slot tomorrow).
 */
export function suggestSlots(now = new Date(), agenda = []) {
  const out = [];
  const add = (at, title, sub) => {
    if (!at || at <= now) return;
    if (out.some((x) => Math.abs(x.at - at) < 15 * 60000)) return;
    out.push({ id: at.toISOString(), at, title, sub });
  };
  // Slots keep to opening hours (nextSlot). Out of hours the first choice is the first slot of the morning.
  const a = nextSlot(30, now);
  const open = a.getTime() === nextSlot(30, now, { anyTime: true }).getTime();
  if (open) add(a, 'In 30 minutes', slotLabel(a, now));
  else add(a, slotLabel(a, now), isToday(a, now) ? 'First slot this morning' : 'First slot tomorrow');
  const follow = agenda
    .filter((x) => x.kind === 'reminder' && isToday(x.at, now) && new Date(x.at) > a)
    .sort((x, y) => new Date(x.at) - new Date(y.at))[0];
  if (follow) {
    const at = new Date(new Date(follow.at).getTime() + 15 * 60000);
    const name = String(follow.title || '').replace(/^.*?with\s+/i, '').replace(/,\s*\d+$/, '').replace(/^Call( back)?\s+/i, '');
    add(at, slotLabel(at, now), `After your follow-up with ${name || 'your patient'}`);
  } else if (open) {
    const b = nextSlot(90, now);
    if (isToday(b, now) && b.getTime() === nextSlot(90, now, { anyTime: true }).getTime()) add(b, slotLabel(b, now), 'In about an hour and a half');
  } else {
    const b = new Date(a.getTime() + 3600000);
    add(b, slotLabel(b, now), 'An hour after that');
  }
  const last = todayAt(21, 30, now);
  add(last, slotLabel(last, now), 'Last slot today');
  const tmr = tomorrowAt(9, 0, now);
  add(tmr, slotLabel(tmr, now), 'First slot tomorrow');
  if (out.length < 3) {
    const eve = tomorrowAt(18, 0, now);
    add(eve, slotLabel(eve, now), 'Tomorrow evening');
  }
  return out.sort((x, y) => x.at - y.at);
}

/** Bottom tab bar of the doctor app (DocHome). */
export function DocTabs({ current = 'home' }) {
  const tabs = [
    { id: 'home', to: '/doctor', label: 'Home', icon: 'home' },
    { id: 'requests', to: '/doctor/requests', label: 'Requests', icon: 'phone' },
    { id: 'reminders', to: '/doctor/reminders', label: 'Reminders', icon: 'bell' },
    { id: 'earnings', to: '/doctor/earnings', label: 'Earnings', icon: 'card' },
  ];
  return (
    <nav aria-label="Main" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', margin: '0 -24px', padding: '8px 12px calc(12px + env(safe-area-inset-bottom))', borderTop: `1px solid ${C.border}`, background: C.white, position: 'sticky', bottom: 0 }}>
      {tabs.map((t) => {
        const on = t.id === current;
        return (
          <Link key={t.id} to={t.to} aria-current={on ? 'page' : undefined} data-testid={`doctabs-${t.id}`}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '6px 0', fontSize: 12, fontWeight: on ? 600 : 400, color: on ? C.dark : C.muted, textDecoration: 'none', minHeight: 44 }}>
            <Icon name={t.icon} size={24} color={on ? C.dark : C.muted} strokeWidth={on ? 2 : 1.8} />
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** A tappable list row (Doctor: Past consultations / Reports). */
export function RowLink({ to, icon, children, testid }) {
  return (
    <Link to={to} data-testid={testid} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, padding: '10px 16px', border: `1px solid ${C.border}`, borderRadius: 12, background: C.white, color: C.text, boxSizing: 'border-box', textDecoration: 'none' }}>
      <Icon name={icon} size={22} color={C.green} />
      <span style={{ flexGrow: 1, fontSize: 15, fontWeight: 600 }}>{children}</span>
      <Icon name="chevron" size={20} />
    </Link>
  );
}

/** Tint info strip with an icon (Reminders "I ring you…", DocPast, DocReports "Asked."). */
export function InfoStrip({ icon, children, testid, border = false }) {
  return (
    <div data-testid={testid} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, background: border ? C.white : C.tint, border: border ? `1px solid ${C.border}` : 0 }}>
      <Icon name={icon} size={22} color={C.green} />
      <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>{children}</div>
    </div>
  );
}

export const note = { fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' };
