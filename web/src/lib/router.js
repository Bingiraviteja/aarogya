// Tiny client-side router: / (welcome), /me (My health), /me/talk, /doctor, /design. The server has SPA fallback.
import { useEffect, useState } from 'react';

export function navigate(to, { replace = false } = {}) {
  if (to === location.pathname + location.search) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** While `on`, the element behind a modal layer is inert: no focus, no clicks, hidden from screen readers. */
export function useInert(ref, on) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    el.inert = Boolean(on);
    return () => {
      el.inert = false;
    };
  }, [ref, on]);
}

export function useLocation() {
  const read = () => ({ path: location.pathname.replace(/\/+$/, '') || '/', search: new URLSearchParams(location.search) });
  const [loc, setLoc] = useState(read);
  useEffect(() => {
    const on = () => setLoc(read());
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return loc;
}
