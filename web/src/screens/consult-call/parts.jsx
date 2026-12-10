// Shared bits for the consult-call screens: wireframe animations, consult loader, ringtone, local reminders.
import React, { useEffect, useRef } from 'react';
import { Navigate } from 'react-router-dom';
import { useResource } from '../../api.js';
import { consultLink } from '../../links.js';
import { C, Loading, ErrorBox, Screen, BackButton, formatDate, formatTime, durationWords, isToday, hhmmShort } from '../../ui/index.js';

/** CSS from the wireframes (halo rings, answer pulse, dots, listening bars, rec blink). */
export function CallStyles() {
  return (
    <style>{`
.cc-halo{position:absolute;left:50%;top:50%;width:220px;height:220px;margin:-110px 0 0 -110px;border-radius:50%;background:#0B9E3A;opacity:0;animation:cchalo 2.4s ease-out infinite}
.cc-halo2{animation-delay:.8s}.cc-halo3{animation-delay:1.6s}
@keyframes cchalo{0%{transform:scale(1);opacity:.28}100%{transform:scale(1.38);opacity:0}}
.cc-answer{animation:ccanswer 1.6s ease-out infinite}
@keyframes ccanswer{0%{box-shadow:0 0 0 0 rgba(11,158,58,.45)}100%{box-shadow:0 0 0 22px rgba(11,158,58,0)}}
.cc-dot{display:inline-block;width:6px;height:6px;border-radius:3px;background:#0B6B2B;animation:ccdot 1.2s ease-in-out infinite}
@keyframes ccdot{0%,100%{opacity:.25}50%{opacity:1}}
.cc-bar{width:4px;height:20px;border-radius:2px;background:#0B9E3A;animation:listen 1s ease-in-out infinite}
.cc-rec{animation:ccrec 1.4s ease-in-out infinite}
@keyframes ccrec{0%,100%{opacity:1}50%{opacity:.3}}
@media (prefers-reduced-motion: reduce){.cc-halo,.cc-answer,.cc-dot,.cc-bar,.cc-rec{animation:none}}
`}</style>
  );
}

export function Dots() {
  return (
    <span aria-hidden="true" style={{ display: 'flex', gap: 4 }}>
      <span className="cc-dot" style={{ animationDelay: '0s' }} />
      <span className="cc-dot" style={{ animationDelay: '0.2s' }} />
      <span className="cc-dot" style={{ animationDelay: '0.4s' }} />
    </span>
  );
}

/** Green verified tick after the specialty (Incoming). */
export function Verified({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Verified doctor">
      <circle cx="12" cy="12" r="10" fill={C.green} />
      <path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Load a consult with live refetch. Renders loading / error screens until it is there. */
export function useConsult(cid, live = ['consult.updated', 'call.ringing', 'call.answered', 'call.declined', 'call.ended', 'call.missed', 'rx.ready']) {
  return useResource(cid ? `/api/consults/${cid}` : null, { live });
}

/**
 * The result screens (AfterCall / VisitDone, Prescription, Transcript) show only what the doctor signed. Before
 * that the patient goes to the consult's own screen (Preparing, Waiting, InCall…): an unapproved draft never
 * reaches the patient. Statuses whose own screen is the result route (cancelled) render as they are.
 */
export function SignedOnly({ c, children }) {
  const to = consultLink(c);
  if (c.status !== 'sent' && to !== `/c/${c.id}`) return <Navigate to={to} replace />;
  return children;
}

export function Gate({ res, back = '/', children }) {
  if (res.data) return children(res.data);
  if (res.error) {
    return (
      <Screen>
        <BackButton to={back} />
        <ErrorBox error={res.error} onRetry={res.refetch} />
      </Screen>
    );
  }
  return <Screen><Loading /></Screen>;
}

/** "fever and cold" from "Fever and cold". */
export function lowerFirst(s) {
  const t = String(s || '').trim();
  return t ? t[0].toLowerCase() + t.slice(1) : '';
}

/** "Call · 30 Nov 2026 · 7:42 PM · 8 min 12 sec" / "Hospital visit · today · 6:31 PM · Room 204" */
export function whenLine(c) {
  if (c.type === 'visit') {
    const t = c.inRoomAt || c.call?.startedAt || c.checkedInAt || c.createdAt;
    const day = isToday(t) ? 'today' : formatDate(t);
    const room = c.room || c.hospital?.room;
    return ['Hospital visit', day, formatTime(t), room ? `Room ${room}` : null].filter(Boolean).join(' · ');
  }
  const t = c.call?.startedAt || c.createdAt;
  return ['Call', formatDate(t), formatTime(t), c.call?.durationSec ? durationWords(c.call.durationSec) : null].filter(Boolean).join(' · ');
}

/** "8 AM, 2 PM and 9 PM" */
export function timesWords(times = []) {
  const l = times.map(hhmmShort);
  if (l.length <= 1) return l[0] || '';
  return `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`;
}

/** navigator.vibrate only after the person has tapped the page (Chrome logs an error otherwise). */
export function buzz(pattern) {
  try {
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    navigator.vibrate?.(pattern);
  } catch { /* ignore */ }
}

// ---------------------------------------------------------------- ringtone + vibration (WebAudio)
export function useRingtone(on) {
  useEffect(() => {
    if (!on) return undefined;
    let ctx = null;
    let stopped = false;
    let timer = null;
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    const ring = () => {
      if (stopped) return;
      try {
        if (AC) {
          ctx = ctx || new AC();
          if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          const t0 = ctx.currentTime;
          // Two short double-beeps, like a phone ring.
          [0, 0.4].forEach((off) => {
            const osc = ctx.createOscillator();
            const osc2 = ctx.createOscillator();
            const g = ctx.createGain();
            osc.frequency.value = 440;
            osc2.frequency.value = 480;
            g.gain.setValueAtTime(0.0001, t0 + off);
            g.gain.exponentialRampToValueAtTime(0.18, t0 + off + 0.02);
            g.gain.setValueAtTime(0.18, t0 + off + 0.3);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.35);
            osc.connect(g); osc2.connect(g); g.connect(ctx.destination);
            osc.start(t0 + off); osc2.start(t0 + off);
            osc.stop(t0 + off + 0.36); osc2.stop(t0 + off + 0.36);
          });
        }
      } catch { /* no audio */ }
      buzz([400, 200, 400]);
      timer = setTimeout(ring, 2400);
    };
    ring();
    // Browsers keep audio suspended until a tap: resume on the first touch anywhere.
    const resume = () => { try { ctx?.resume(); } catch { /* ignore */ } };
    window.addEventListener('pointerdown', resume, { once: true });
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('pointerdown', resume);
      buzz(0);
      try { ctx?.close(); } catch { /* ignore */ }
    };
  }, [on]);
}

// ---------------------------------------------------------------- local reminders while the app is open
async function notify(title, body, url) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const reg = navigator.serviceWorker ? await Promise.race([navigator.serviceWorker.getRegistration(), new Promise((r) => setTimeout(() => r(null), 1000))]) : null;
    if (reg && reg.showNotification) await reg.showNotification(title, { body, tag: `local-${title}-${body}`, data: { url } });
    else new Notification(title, { body }); // eslint-disable-line no-new
  } catch { /* ignore */ }
}

/** While a screen is open, fire a local notification at each of today's remaining reminder times. */
export function useLocalReminders(reminder) {
  const key = reminder && reminder.on ? JSON.stringify([reminder.id, reminder.slots, reminder.until]) : '';
  const ref = useRef(reminder);
  ref.current = reminder;
  useEffect(() => {
    const r = ref.current;
    if (!key || !r) return undefined;
    const now = new Date();
    if (r.until && new Date(r.until) < now) return undefined;
    const timers = [];
    for (const s of r.slots || []) {
      const [hh, mm] = String(s.time).split(':').map(Number);
      // India time today at hh:mm
      const p = new Date(now.getTime() + 330 * 60000);
      const at = new Date(Date.UTC(p.getUTCFullYear(), p.getUTCMonth(), p.getUTCDate(), hh, mm) - 330 * 60000);
      const ms = at.getTime() - now.getTime();
      if (ms > 0 && ms < 24 * 3600000) {
        timers.push(setTimeout(() => notify('Time for your medicines', (s.items || []).join(' and '), `/reminders?cid=${r.consultId}`), ms));
      }
    }
    return () => timers.forEach(clearTimeout);
  }, [key]);
}
