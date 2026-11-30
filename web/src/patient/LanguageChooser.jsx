import React, { useEffect, useRef, useState } from 'react';
import { Glyph } from '../ui/index.js';
import { endonym, prefix } from '../lib/i18n.js';
import { CHOICES, ENGLISH_NAMES, setChoice, useChoice } from '../lib/langChoice.js';

/** The language chip, top right. Shows the language in use; tap to pick another, or go back to "just speak". */
export function LanguageChooser({ language }) {
  const choice = useChoice();
  const [open, setOpen] = useState(false);
  const button = useRef(null);
  const shown = choice || language;

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      button.current?.focus();
    };
  }, [open]);

  const pick = (l) => {
    setChoice(l);
    setOpen(false);
  };
  const row = 'flex min-h-[3.5rem] w-full items-center justify-between gap-3 rounded-2xl px-4 py-2 text-left hover:bg-sand focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-deep';

  return (
    <>
      <button ref={button} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Change language" className="glass-pill inline-flex h-10 items-center gap-1.5 pl-2.5 pr-3 text-[1rem] font-semibold leading-tight text-ink-2 hover:bg-white">
        <Glyph name="talk" size={20} />
        <span lang={shown ? prefix(shown) : 'en'}>{shown ? endonym(shown) : 'A · अ · ಅ'}</span>
        <span aria-hidden className="text-[0.75rem] text-ink-3">▾</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/35 p-3 sm:items-center" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Choose a language" onClick={(e) => e.stopPropagation()} className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-[1.75rem] bg-cream p-3 shadow-2xl">
            <p className="px-4 pb-2 pt-2 font-display text-[1.25rem] font-bold text-ink">भाषा · ಭಾಷೆ · மொழி · Language</p>
            <button type="button" autoFocus onClick={() => pick(null)} className={`${row} ${!choice ? 'bg-teal-soft' : ''}`}>
              <span>
                <span className="block font-display text-[1.125rem] font-bold text-teal-deep">Auto · बस बोलिए</span>
                <span className="block text-[0.875rem] text-ink-3">Just speak. I will follow your language.</span>
              </span>
              {!choice && <Glyph name="check" size={22} />}
            </button>
            <div className="mt-1 grid grid-cols-2 gap-1">
              {CHOICES.map((l) => (
                <button key={l} type="button" onClick={() => pick(l)} aria-pressed={choice === l} className={`${row} ${choice === l ? 'bg-teal-soft' : ''}`}>
                  <span>
                    <span lang={prefix(l)} className="block font-display text-[1.25rem] font-bold text-ink">{endonym(l)}</span>
                    <span className="block text-[0.8125rem] text-ink-3">{ENGLISH_NAMES[prefix(l)]}</span>
                  </span>
                  {choice === l && <Glyph name="check" size={20} />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
