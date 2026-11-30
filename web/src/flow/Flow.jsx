// `/flow/<Screen>`: the journey after the nurse conversation (callback, the doctor's call, hospital visit,
// medicines) and the doctor's app.
// These screens show where the product goes next. They run on invented data and do not call the server:
// no real call is placed, nothing is booked and nothing is ordered.
import { useEffect, useMemo, useRef } from 'react';
import { navigate } from '../lib/router.js';
import { FACT_LABELS_EN } from '../ui/index.js';
import { SCREENS } from './screens.js';
import './flow.css';

export const FLOW_KEY = 'aarogya.flow';
const RING = 578.05; // circumference of the countdown ring

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** What the visit pass handed over: the doctor, the department and the facts the patient gave. */
function context() {
  try {
    // `?ctx=<json>` opens a screen with given details (used for screenshots); otherwise what the conversation handed over.
    const q = new URLSearchParams(location.search).get('ctx');
    if (q) return JSON.parse(q) || {};
    return JSON.parse(sessionStorage.getItem(FLOW_KEY) || 'null') || {};
  } catch {
    return {};
  }
}

/** Remember the pass details and open a demo screen. */
export function openFlow(screen, result, facts) {
  const r = result || {};
  const name = (facts || []).find((f) => f.kind === 'name')?.text;
  const rest = (facts || []).filter((f) => f.kind !== 'name' && f.kind !== 'phone').slice(0, 5).map((f) => ({ kind: f.kind, text: f.text }));
  try {
    sessionStorage.setItem(FLOW_KEY, JSON.stringify({ doctor: r.doctor?.name, dept: r.department, name, facts: rest }));
  } catch {
    // private mode: the screens fall back to their sample text
  }
  navigate(`/flow/${screen}`);
}

export default function Flow({ path }) {
  const name = SCREENS[path.split('/')[2]] ? path.split('/')[2] : 'Handoff';
  const ref = useRef(null);

  const html = useMemo(() => {
    let h = SCREENS[name];
    const c = context();
    if (c.doctor) {
      const initials = c.doctor.replace(/^Dr\.?\s*/i, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
      h = h.split('Dr. Suresh Rao').join(esc(c.doctor)).split('>SR<').join(`>${esc(initials)}<`);
    }
    if (c.dept) h = h.split('General Physician').join(esc(c.dept));
    return h;
  }, [name]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const c = context();
    const grid = el.querySelector('[data-facts]');
    if (grid && c.facts?.length) {
      grid.innerHTML = c.facts.map((f) => `<div style="color: #4B5F52">${esc(FACT_LABELS_EN[f.kind] || 'Note')}</div><div>${esc(f.text)}</div>`).join('');
    }
    if (c.name) el.querySelectorAll('[data-patient]').forEach((n) => (n.textContent = c.name));

    // Blocks that appear after an action (the reminder pill and its floating message).
    const flags = { showToast: false, isSet: false, notSet: true, sent: false, notSent: true };
    const paint = () => el.querySelectorAll('[data-if]').forEach((n) => (n.style.display = flags[n.dataset.if] ? 'contents' : 'none'));
    paint();
    let toast;
    const onClick = (e) => {
      const a = e.target.closest('a[href]');
      if (a) {
        const href = a.getAttribute('href');
        if (href.startsWith('/')) {
          e.preventDefault();
          navigate(href);
        } else if (href === '#') e.preventDefault();
        return;
      }
      if (e.target.closest('[data-action="reminders"]')) {
        Object.assign(flags, { isSet: true, notSet: false, showToast: true });
        paint();
        clearTimeout(toast);
        toast = setTimeout(() => {
          flags.showToast = false;
          paint();
        }, 3500);
        return;
      }
      if (e.target.closest('[data-action="send"]')) {
        Object.assign(flags, { sent: true, notSent: false });
        paint();
        return;
      }
      const tg = e.target.closest('[data-toggle]');
      if (tg) {
        const on = tg.dataset.on !== '1';
        tg.dataset.on = on ? '1' : '0';
        tg.style.background = on ? '#0B6B2B' : '#F3FAF5';
        tg.querySelector('svg')?.setAttribute('stroke', on ? '#FFFFFF' : '#0B6B2B');
      }
    };
    el.addEventListener('click', onClick);

    // Timers: the wait counts down 10 seconds and moves on; the call runs 5 seconds and ends.
    const time = el.querySelector('[data-time]');
    const ring = el.querySelector('[data-ring]');
    const next = el.querySelector('[data-next]');
    let id;
    const clock = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
    if (time && next) {
      const up = name === 'InCall' || name === 'DocCall';
      let n = up ? 0 : 10;
      const show = () => {
        time.textContent = up ? clock(n) : String(n);
        if (ring) ring.style.strokeDashoffset = (RING * (1 - n / 10)).toFixed(2);
      };
      show();
      id = setInterval(() => {
        if (up ? n >= 5 : n <= 0) {
          clearInterval(id);
          navigate(next.getAttribute('href'));
          return;
        }
        n += up ? 1 : -1;
        show();
      }, 1000);
    } else if (time) {
      // A running clock with nowhere to go next (the doctor's notes screen).
      let n = 0;
      time.textContent = clock(n);
      id = setInterval(() => {
        n += 1;
        time.textContent = clock(n);
      }, 1000);
    }
    return () => {
      el.removeEventListener('click', onClick);
      clearInterval(id);
      clearTimeout(toast);
    };
  }, [name, html]);

  return <div ref={ref} lang="en" className={`flow flow-${name} min-h-[100dvh] bg-white`} dangerouslySetInnerHTML={{ __html: html }} />;
}
