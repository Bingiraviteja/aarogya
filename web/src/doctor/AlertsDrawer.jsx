// Right-side drawer of medicine alerts raised by voice check-ins: open the patient or mark resolved.
import { useEffect, useRef } from 'react';
import { Glyph } from '../ui/index.js';
import { prefix } from '../lib/i18n.js';
import { AlertRow } from './Prescriptions.jsx';
import { shownName } from './format.js';

function PatientLine({ a }) {
  const p = a.patient || {};
  return (
    <p className="mb-1.5 flex flex-wrap items-baseline gap-x-2 px-1 text-label text-ink">
      {shownName(p)}
      {p.nameNative && p.nameNative !== p.name && (
        <span lang={a.language ? prefix(a.language) : undefined} className="font-display text-[1rem] font-semibold text-ink-2">
          {p.nameNative}
        </span>
      )}
      {p.age != null && <span className="text-caption text-ink-3">{p.age} yrs</span>}
    </p>
  );
}

export default function AlertsDrawer({ alerts, onClose, onOpen, onResolve }) {
  const open = alerts.filter((a) => !a.resolved);
  const resolved = alerts.filter((a) => a.resolved);
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onCloseRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <button type="button" aria-label="Close alerts" tabIndex={-1} onClick={onClose} className="anim-fade absolute inset-0 bg-ink/30" />
      <aside role="dialog" aria-modal="true" aria-label="Medicine alerts" className="anim-rise world relative flex h-full w-full flex-col shadow-lift md:w-[26rem]">
        <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-[#D5EBDC] bg-paper/80 px-4">
          <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-mari-soft text-mari-ink">
            <Glyph name="bell" size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-heading text-ink">Medicine alerts</h2>
            <p className="text-caption text-ink-2">Raised by Aarogya’s voice check-ins</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close alerts" className="grid h-12 w-12 place-items-center rounded-full text-ink hover:bg-white">
            <Glyph name="close" size={22} />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-4 pb-24">
          {open.length ? (
            <ul className="flex flex-col gap-4">
              {open.map((a) => (
                <li key={a.id}>
                  <PatientLine a={a} />
                  <AlertRow alert={a} onOpen={() => onOpen(a)} onResolve={() => onResolve(a)} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-center rounded-xl bg-white/85 px-5 py-8 text-center shadow-[0_0_0_1px_#D5EBDC]">
              <span className="grid h-16 w-16 place-items-center rounded-full bg-leaf-soft text-leaf-ink">
                <Glyph name="check" size={32} />
              </span>
              <h3 className="mt-3 text-heading text-ink">No open alerts</h3>
              <p className="mt-1 max-w-[18rem] text-body-sm text-ink-2">Missed doses, feeling worse or a side effect reported on a check-in call will show up here.</p>
            </div>
          )}
          {resolved.length > 0 && (
            <details className="group mt-6">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-1 font-ui text-[0.8125rem] font-extrabold uppercase tracking-[.08em] text-ink-3">
                Resolved
                <span className="rounded-full bg-sand px-2 py-0.5 text-caption normal-case tracking-normal text-ink-2">{resolved.length}</span>
                <Glyph name="arrow" size={18} className="ml-auto transition-transform group-open:rotate-90" />
              </summary>
              <ul className="mt-2 flex flex-col gap-3">
                {resolved.map((a) => (
                  <li key={a.id}>
                    <PatientLine a={a} />
                    <AlertRow alert={a} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </aside>
    </div>
  );
}
