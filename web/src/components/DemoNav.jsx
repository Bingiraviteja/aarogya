// Demo-only switcher: a slim tab high on the right edge, clear of every screen's content. Alt+1..4 jump between
// screens; Escape closes the menu. Not shown in kiosk mode (?kiosk=1). On My health it can also ring a check-in.
import { useEffect, useRef, useState } from 'react';
import { navigate } from '../lib/router.js';
import { api } from '../api/index.js';
import { auth } from '../api/auth.js';
import { Glyph } from '../ui/pictures.jsx';

// The demo's two people: a patient with a medicine course and the stomach doctor (seeded, PIN 1234).
export const DEMO_PATIENT = { phone: '9000000102', name: 'Sunita' };
export const DEMO_DOCTOR = { id: 'd_gastro', name: 'Dr Rao' };

// Overlays (emergency screen, typing sheet) hide the demo tab while they are open.
export function useHideDemoNav() {
  useEffect(() => {
    const data = document.body.dataset; // a count, since a typed red flag can open one over the other
    data.overlay = String(Number(data.overlay || 0) + 1);
    return () => {
      const left = Number(data.overlay) - 1;
      if (left > 0) data.overlay = String(left);
      else delete data.overlay;
    };
  }, []);
}

const ROUTES = [
  { label: 'Welcome', sub: 'Talk, no sign-in', to: '/', icon: 'home', match: (p) => p === '/' },
  { label: 'Patient kiosk', sub: 'Front desk, resets itself', to: '/?kiosk=1', icon: 'clinic', match: () => false },
  { label: 'My health', sub: `as ${DEMO_PATIENT.name}`, to: `/me?as=${DEMO_PATIENT.phone}`, icon: 'heart', match: (p) => p.startsWith('/me') },
  { label: 'Doctor', sub: `as ${DEMO_DOCTOR.name}`, to: `/doctor?as=${DEMO_DOCTOR.id}`, icon: 'person', match: (p) => p === '/doctor' },
];

export default function DemoNav({ path }) {
  const [open, setOpen] = useState(false);
  const [rang, setRang] = useState(null);
  const ref = useRef(null);
  const toggle = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (open && e.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
        return;
      }
      if (!e.altKey) return;
      const r = ROUTES[Number(e.code?.replace('Digit', '')) - 1];
      if (r) {
        e.preventDefault();
        navigate(r.to);
      }
    };
    const onDown = (e) => open && !ref.current?.contains(e.target) && setOpen(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const go = (to) => {
    setOpen(false);
    navigate(to);
  };
  const rows = ROUTES.map((r) => ({ ...r, current: r.match(path) }));
  const phone = path.startsWith('/me') && auth.patient()?.phone;
  const ring = async () => {
    setRang('…');
    try {
      await api.ring(phone);
      setRang('Ringing');
      window.dispatchEvent(new Event('aarogya:refresh-me'));
      setTimeout(() => setOpen(false), 500);
    } catch {
      setRang('No medicine to ring about');
    }
    setTimeout(() => setRang(null), 2500);
  };

  return (
    <div ref={ref} className="demo-nav fixed right-0 top-[70px] z-40">
      <button
        ref={toggle}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Demo screens (Alt+1 to 4)"
        className="flex h-12 w-5 items-center justify-center rounded-l-[12px] bg-white/70 text-ink-3 shadow-1 transition-opacity hover:opacity-100"
        style={{ opacity: open ? 1 : 0.7 }}
      >
        <span className="rotate-90"><Glyph name="menu" size={14} /></span>
      </button>
      {open && (
        <ul className="anim-rise absolute right-8 top-0 w-60 overflow-hidden rounded-md bg-paper py-1 shadow-3" role="menu" aria-label="Demo screens">
          <li aria-hidden className="px-4 pb-1 pt-2 font-ui text-[0.6875rem] font-extrabold uppercase tracking-[.1em] text-ink-3">Demo</li>
          {rows.map((r, i) => (
            <li key={r.label}>
              <button type="button" role="menuitem" autoFocus={i === 0} aria-current={r.current || undefined} onClick={() => go(r.to)} className="flex min-h-12 w-full items-center gap-3 px-4 py-1.5 text-left font-ui hover:bg-teal-wash">
                <span className="text-teal-deep"><Glyph name={r.icon} size={18} /></span>
                <span className="min-w-0 flex-1 leading-tight">
                  <b className="block text-[0.9375rem] font-bold text-ink">{r.label}</b>
                  <span className="text-[0.75rem] font-semibold text-ink-3">{r.sub}</span>
                </span>
                {r.current && <span className="text-teal"><Glyph name="check" size={18} /></span>}
              </button>
            </li>
          ))}
          {phone && (
            <li className="mt-1 border-t border-line px-2 pt-1">
              <button type="button" role="menuitem" onClick={ring} disabled={Boolean(rang)} className="flex min-h-12 w-full items-center gap-3 rounded-[12px] px-2 text-left font-ui text-[0.9375rem] font-bold text-coral-ink hover:bg-coral-wash">
                <Glyph name="phone" size={18} />
                {rang || 'Ring a check-in now'}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
