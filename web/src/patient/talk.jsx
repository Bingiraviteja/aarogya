// The conversation pieces shared by the patient intake and the follow-up check-in: top bar, journey strip,
// the conversation column (older line receding, "You said" bubble, the assistant's line large), the
// "What I understood" chip panel, and the dock (kolam + label pill).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LanguageChooser } from './LanguageChooser.jsx';
import { BrandMark, FactChip, Glyph, JourneyPicture, Kolam, KolamLabel, LanguageBadge, Button, Chip } from '../ui/index.js';
import { prefix, t, uiLang } from '../lib/i18n.js';

// ------------------------------------------------------------------------------------------------
export function TopBar({ language, children, subtitle, showNative = false, home = null, homeLang, onHome }) {
  const ul = uiLang(language);
  const hl = uiLang(homeLang || language);
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3">
      <span className="flex min-w-0 items-center gap-2">
        <BrandMark size={32} />
        <span lang={ul} className="font-display text-[1.375rem] font-bold leading-none text-teal-deep">{t('aarogya', ul)}</span>
        {showNative && <span lang="hi" className="font-display text-[0.9375rem] font-semibold leading-none text-ink-3">आरोग्य</span>}
        {subtitle && <span className="truncate font-ui text-[0.9375rem] font-bold text-ink-3">· {subtitle}</span>}
      </span>
      <span className="flex items-center gap-2">
        {children}
        {home && <HomeButton label={t(home === '/me' ? 'myHealth' : 'home', hl)} icon={home === '/me' ? 'heart' : 'home'} lang={hl} onClick={onHome} />}
        <LanguageChooser language={language} />
      </span>
    </header>
  );
}

/** The way back, always in the same place (top right): a house to the welcome screen, a heart to My health. */
export function HomeButton({ label, icon = 'home', lang, onClick }) {
  return (
    <button type="button" onClick={onClick} lang={lang} className="flex h-11 items-center gap-1.5 rounded-full bg-white/80 pl-2.5 pr-3.5 font-display text-[0.9375rem] font-bold text-teal-deep shadow-[0_0_0_1px_#D5EBDC] hover:bg-white">
      <Glyph name={icon} size={19} />
      <span className="max-w-[9rem] truncate">{label}</span>
    </button>
  );
}

// ------------------------------------------------------------------------------------------------
/** Tell → Check → Doctor, driven by `step` (1..3). Larger on a tablet kiosk, tighter on a short phone. */
export function Journey({ step = 1, language }) {
  const ul = uiLang(language);
  const steps = [1, 2, 3];
  const pct = step <= 1 ? 0 : step === 2 ? 0.5 : 1;
  return (
    <nav aria-label={t('progress', ul)} lang={ul} className="relative mx-1 mt-2 flex shrink-0 items-start justify-between short:mt-1 land:mx-auto land:w-full land:max-w-[44rem]" style={{ '--pct': pct }}>
      <div aria-hidden className="absolute left-[46px] right-[46px] top-[22px] border-t-[3px] border-dotted border-line-dash short:left-[40px] short:right-[40px] short:top-[18px] tall:left-[54px] tall:right-[54px] tall:top-[28px]" />
      <div aria-hidden className="absolute left-[46px] top-[21px] h-[5px] w-[calc((100%-92px)*var(--pct))] rounded-full bg-teal-mid transition-[width] duration-calm ease-standard short:left-[40px] short:top-[17px] short:w-[calc((100%-80px)*var(--pct))] tall:left-[54px] tall:top-[27px] tall:w-[calc((100%-108px)*var(--pct))]" />
      {steps.map((s) => {
        const on = s === step;
        const done = s < step;
        return (
          <div key={s} className="relative z-[1] flex w-[92px] flex-col items-center gap-0.5 short:w-[80px] tall:w-[108px]" aria-current={on ? 'step' : undefined}>
            <span
              className={`relative grid h-[46px] w-[46px] place-items-center rounded-full border-2 border-white transition-all duration-slow short:h-[38px] short:w-[38px] tall:h-[56px] tall:w-[56px] ${on ? 'bg-teal' : done ? 'bg-teal-soft' : 'bg-[#EEF6F0]'}`}
              style={{ boxShadow: on ? '0 0 0 5px rgba(11,158,58,.22), 0 8px 16px -8px #0A8431' : '0 4px 10px -6px rgba(18,38,26,.5)' }}
            >
              <span className={`scale-100 short:scale-[.82] tall:scale-[1.2] ${on ? '' : done ? 'opacity-90' : 'opacity-60'}`}><JourneyPicture step={s} size={30} /></span>
              {done && (
                <span className="absolute -bottom-1 -right-1 grid h-[20px] w-[20px] place-items-center rounded-full border-2 border-white bg-teal text-white">
                  <Glyph name="check" size={12} />
                </span>
              )}
            </span>
            <b className={`font-display text-[0.9375rem] leading-snug short:text-[0.875rem] tall:text-[1.0625rem] ${on ? 'font-bold text-teal-deep' : done ? 'font-semibold text-teal-deep' : 'font-semibold text-ink-3'}`}>
              {t(`step${s}`, ul)}
              {on && <span className="sr-only"> ({t('now', ul)})</span>}
            </b>
          </div>
        );
      })}
    </nav>
  );
}

// ------------------------------------------------------------------------------------------------
/**
 * The assistant's line. While its audio plays, words light up in step with the audio (position estimated
 * from the clip's duration and the characters in that part); otherwise the whole line is shown.
 */
export function SpokenLine({ line, speechRef, className = '' }) {
  const ref = useRef(null);
  const words = useRef([]);
  const parts = splitWords(line.text);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const spans = [...el.querySelectorAll('[data-w]')];
    words.current = spans.map((s) => ({ s, at: Number(s.dataset.w) }));
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = '';
    const tick = () => {
      const sp = speechRef?.current;
      let pos = Infinity;
      if (sp && sp.id === line.id && !reduce) {
        const p = Math.min(1, Math.max(0, (performance.now() - sp.t0 + 150) / sp.dur));
        pos = sp.from + (sp.to - sp.from) * p;
      }
      const key = pos === Infinity ? 'all' : Math.floor(pos);
      if (key !== last) {
        last = key;
        for (const w of words.current) w.s.dataset.on = w.at <= pos ? '1' : '0';
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [line.id, line.text, speechRef]);

  return (
    <p ref={ref} lang={prefix(line.lang)} className={`spoken font-display text-ink ${className}`}>
      {parts.map(([w, at], i) => (
        <span key={i} data-w={at} data-on="1">{w}</span>
      ))}
    </p>
  );
}
function splitWords(text) {
  const out = [];
  const re = /\S+\s*/g;
  let m;
  while ((m = re.exec(text))) out.push([m[0], m.index]);
  return out;
}

// ------------------------------------------------------------------------------------------------
/** The patient's last line (C's labelled bubble). `data-clamp`: the conversation fit may clamp it to 2 or 1 lines. */
/** The round "you" picture that sits beside the patient's bubbles. */
function YouMark() {
  return (
    <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-teal-deep text-white">
      <Glyph name="person" size={18} />
    </span>
  );
}

export function YouSaid({ text, lang, uiLanguage, faded = false }) {
  const ul = uiLang(uiLanguage || lang);
  return (
    <div className={`anim-rise flex max-w-[92%] items-end gap-2 self-end ${faded ? 'opacity-90' : ''}`}>
      <div className="min-w-0 rounded-[20px] rounded-br-md bg-peach px-4 pb-2.5 pt-2 short:pb-2 short:pt-1.5">
        <div lang={ul} className="mb-0.5 text-right font-display text-[0.8125rem] font-bold leading-snug text-teal-deep tall:text-[0.9375rem]">{t('youSaid', ul)}</div>
        <p data-clamp lang={prefix(lang)} className="line-clamp-3 font-display text-[1.0625rem] font-medium leading-[1.55] text-ink tall:text-[1.5rem] land:text-[1.375rem]">{text}</p>
      </div>
      <YouMark />
    </div>
  );
}

/** Your turn: a waiting bubble whose bars follow the microphone level. */
export function ListeningBubble({ levelRef, uiLanguage }) {
  const ul = uiLang(uiLanguage);
  const bars = useRef([]);
  useEffect(() => {
    let raf = 0;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const tick = () => {
      const l = Math.max(0, Math.min(1, levelRef?.current || 0));
      const t0 = performance.now() / 1000;
      bars.current.forEach((b, i) => {
        if (!b) return;
        const w = reduce ? 0.5 : 0.35 + 0.65 * Math.abs(Math.sin(t0 * 7 + i * 1.3));
        b.style.transform = `scaleY(${(0.18 + l * 0.82 * w).toFixed(3)})`;
      });
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [levelRef]);
  return (
    <div className="anim-rise flex items-end gap-2 self-end">
      <div className="flex items-center gap-3 rounded-[20px] rounded-br-md border-[1.5px] border-dashed border-teal-light bg-white py-2 pl-4 pr-3">
        <span lang={ul} className="flex items-center gap-1.5 font-display text-[0.875rem] font-bold leading-snug text-teal-deep">
          <Glyph name="mic" size={16} />
          {t('you', ul)}
        </span>
        <span aria-hidden className="flex h-7 items-center gap-[3px]">
          {Array.from({ length: 9 }, (_, i) => (
            <i key={i} ref={(el) => (bars.current[i] = el)} className="block h-7 w-[4px] origin-center rounded-full bg-teal-mid" style={{ transform: 'scaleY(.2)' }} />
          ))}
        </span>
      </div>
      <YouMark />
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Type steps for the assistant's line, largest first. The largest only on big columns (tablet kiosk, laptop).
const SAY_SIZES = [
  ['4rem', '1.28'],
  ['3.625rem', '1.28'],
  ['3.25rem', '1.3'],
  ['2.75rem', '1.34'],
  ['2.375rem', '1.38'],
  ['2rem', '1.42'],
  ['1.75rem', '1.45'],
  ['1.5625rem', '1.45'],
  ['1.375rem', '1.5'],
  ['1.25rem', '1.5'],
  ['1.125rem', '1.5'],
];

/**
 * Chronological column, anchored to the bottom (next to the chips): an older line receding, the patient's
 * last answer ("You said"), the assistant's current line, and the live turn (listening bubble or "You said").
 * Every element keeps its place; when they do not fit, in this order: the older line goes, the assistant's
 * type steps down, the patient's line clamps to two lines and then one, and as a last resort the column
 * scrolls (newest at the bottom) rather than clipping. The patient's line is never removed.
 * Measured directly on the DOM (no React state), re-run on resize and font load.
 */
export function Conversation({ v, uiLanguage, tight = false, onTight }) {
  const col = useRef(null);
  const olderRef = useRef(null);
  const { aiLine, heard, history, orb, readOnScreen } = v;
  const lastPatient = !heard && history.length && history[history.length - 1].role === 'patient' ? history[history.length - 1] : null;
  const olderAi = [...history].reverse().find((h) => h.role === 'ai' && (!aiLine || h.text !== aiLine.text));
  const listening = (orb === 'listening' || orb === 'confirming') && !heard;
  const key = `${aiLine?.id}|${heard?.text}|${history.length}|${listening}|${readOnScreen}|${orb === 'thinking'}`;

  useLayoutEffect(() => {
    const el = col.current;
    if (!el) return undefined;
    const fit = () => {
      const o = olderRef.current;
      const ln = el.querySelector('.spoken');
      const clamps = [...el.querySelectorAll('[data-clamp]')];
      const set = (older, size, clamp) => {
        if (o) o.style.display = older ? '' : 'none';
        if (ln) {
          ln.style.fontSize = SAY_SIZES[size][0];
          ln.style.lineHeight = SAY_SIZES[size][1];
        }
        clamps.forEach((c) => (c.style.webkitLineClamp = String(clamp)));
      };
      const over = () => {
        const kids = [...el.children].filter((c) => c.style.display !== 'none');
        if (!kids.length) return false;
        const box = el.getBoundingClientRect();
        return kids[0].getBoundingClientRect().top < box.top + 1 || kids[kids.length - 1].getBoundingClientRect().bottom > box.bottom + 1;
      };
      el.style.justifyContent = '';
      el.style.overflowY = '';
      el.classList.remove('fade-top');
      const last = SAY_SIZES.length - 1;
      // Start as large as the column allows: tablet and laptop columns from the largest step, phones lower.
      const first = el.clientWidth > 560 ? 5 : el.clientHeight > 380 ? 7 : 8;
      const tries = [[1, first, 3], [1, first + 1, 3]];
      for (let i = first; i <= last; i += 1) tries.push([0, i, i >= last - 2 ? 2 : 3]);
      tries.push([0, last, 1]);
      for (const [older, size, clamp] of tries) {
        set(older, size, clamp);
        if (!over()) {
          // A lone short line on a big screen sits in the middle of the space rather than at its foot.
          const used = [...el.children].reduce((h, c) => h + (c.style.display === 'none' ? 0 : c.offsetHeight), 0);
          if (el.clientWidth > 560 && used < el.clientHeight * 0.4) el.style.justifyContent = 'center';
          return;
        }
      }
      // Still too long: first ask the screen for room (one row of chips), and only then scroll, newest at
      // the bottom.
      if (onTight && !tight) return onTight();
      el.style.justifyContent = 'flex-start';
      el.style.overflowY = 'auto';
      el.classList.add('fade-top');
      el.scrollTop = el.scrollHeight;
    };
    fit();
    let alive = true;
    document.fonts?.ready.then(() => alive && fit());
    const ro = window.ResizeObserver ? new ResizeObserver(() => fit()) : null;
    ro?.observe(el);
    return () => {
      alive = false;
      ro?.disconnect();
    };
  }, [key, tight]); // eslint-disable-line react-hooks/exhaustive-deps

  const ul = uiLang(uiLanguage);
  return (
    <div ref={col} className="flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-hidden px-0.5 pb-1 pt-2 short:gap-2 tall:gap-4 land:gap-4" aria-live="polite" aria-relevant="additions text">
      {olderAi && (
        <p ref={olderRef} aria-hidden lang={prefix(olderAi.lang)} className="recede line-clamp-2 shrink-0 font-display text-[1rem] font-medium leading-[1.55] text-ink-3 tall:text-[1.375rem] land:text-[1.25rem]">{olderAi.text}</p>
      )}
      {lastPatient && (
        <div className="flex shrink-0 flex-col" aria-hidden>
          <YouSaid text={lastPatient.text} lang={lastPatient.lang} uiLanguage={uiLanguage} faded />
        </div>
      )}
      {aiLine && (
        <div key={aiLine.id} className="anim-fade flex shrink-0 items-end gap-2">
          <span className="shrink-0"><BrandMark size={32} /></span>
          <div className="min-w-0 max-w-[88%] rounded-[20px] rounded-bl-md border-[1.5px] border-line bg-white px-4 pb-2.5 pt-2 short:pb-2 short:pt-1.5">
            <div lang={ul} className="mb-0.5 font-display text-[0.8125rem] font-bold leading-snug text-teal-deep tall:text-[0.9375rem]">{t('aarogya', ul)}</div>
            <SpokenLine line={aiLine} speechRef={v.speechRef} className={`font-semibold ${orb === 'thinking' && heard ? 'opacity-80' : ''}`} />
            {readOnScreen === 'note' && (
              <Chip tone="mari" icon="volumeOff" size="md" lang={ul} className="mt-2">{t('readOnScreen', ul)}</Chip>
            )}
          </div>
        </div>
      )}
      {heard && <div className="flex shrink-0 flex-col"><YouSaid text={heard.text} lang={heard.lang} uiLanguage={uiLanguage} /></div>}
      {listening && <div className="flex shrink-0 flex-col"><ListeningBubble levelRef={v.levelRef} uiLanguage={uiLanguage} /></div>}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
/**
 * "What I understood": chips from `facts`, newest highlighted, a shimmer placeholder while thinking.
 * When they would overflow `maxRows`, the oldest fold into a "+n" chip (tap to see all); the newest stay.
 */
export function Understood({ facts, fresh = [], thinking = false, language, maxRows = 3, hints = false }) {
  const ul = uiLang(language);
  const lp = prefix(language);
  const box = useRef(null);
  const more = useRef(null);
  const [open, setOpen] = useState(false);
  const freshSet = new Set(fresh);
  const sig = facts.map((f) => f.kind + f.text).join('|') + thinking + maxRows + open;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const fitNow = () => {
      const chips = [...el.querySelectorAll('[data-chip]')];
      chips.forEach((c) => (c.style.display = ''));
      el.style.flexWrap = '';
      if (more.current) more.current.style.display = 'none';
      if (open) {
        more.current.style.display = '';
        more.current.querySelector('b').textContent = '−';
        return;
      }
      const first = chips[0];
      const rowH = first ? first.offsetHeight + 8 : 54; // chip height + the flex gap
      const maxH = maxRows * rowH - 8 + 2;
      let hidden = 0;
      while (el.scrollHeight > maxH && hidden < chips.length - 1) {
        chips[hidden].style.display = 'none';
        hidden += 1;
        more.current.style.display = '';
        more.current.querySelector('b').textContent = `+${hidden}`;
      }
      // Down to the newest chip and still two rows: keep "+n" and that chip on one row (it ellipsizes).
      if (hidden && el.scrollHeight > maxH) el.style.flexWrap = 'nowrap';
    };
    fitNow();
    let alive = true;
    document.fonts?.ready.then(() => alive && fitNow());
    return () => {
      alive = false;
    };
  }, [sig]);

  return (
    <section className="card-soft shrink-0 px-3 pb-3 pt-2.5" aria-label={t('understood', ul)} onKeyDown={(e) => open && e.key === 'Escape' && setOpen(false)}>
      <h3 lang={ul} className="mx-1 mb-2 flex items-center gap-2 font-display text-[1rem] font-bold leading-snug text-ink-2 short:mb-1.5 tall:text-[1.125rem]">
        <span className="text-teal"><Glyph name="ear" size={22} /></span>
        {t('understood', ul)}
        {facts.length > 0 && <span className="ml-auto rounded-full bg-teal-soft px-2.5 py-0.5 font-ui text-[0.8125rem] font-extrabold text-teal-deep">{facts.length}</span>}
      </h3>
      <div ref={box} className={`flex flex-wrap gap-2 ${open ? 'max-h-[40dvh] overflow-y-auto' : 'chips-one-line'}`}>
        <button
          ref={more}
          type="button"
          onClick={() => setOpen((o) => !o)}
          style={{ display: 'none' }}
          className="fact-chip min-w-12 shrink-0 justify-center !pl-3.5 font-ui text-teal-deep"
          aria-label={t(open ? 'showLess' : 'showAll', ul)}
          aria-expanded={open}
        >
          <b className="font-extrabold">+0</b>
        </button>
        {facts.map((f) => (
          <span key={f.kind + f.text} data-chip className="flex min-w-0 max-w-full" title={f.text}>
            <FactChip kind={f.kind} text={f.text} lang={lp} isNew={freshSet.has(`${f.kind}|${f.text}`)} />
          </span>
        ))}
        {thinking && <FactChip shimmer />}
        {!facts.length && !thinking && hints && ['where', 'since', 'tried'].map((k) => <FactChip key={k} kind={k} ghost className="w-[7.5rem]" />)}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------------------------------
export const shownState = (v) => (v.orb === 'listening' && v.stage === 'confirming' ? 'confirming' : v.orb);

export function stateLabel(v, state, fallbackLang) {
  const ul = uiLang(v.language || fallbackLang);
  switch (state) {
    case 'idle': return t('tap', ul);
    case 'listening': return t(v.hint === 'takeTime' ? 'takeTime' : 'yourTurn', ul);
    case 'confirming': return t('yourTurn', ul);
    case 'thinking': return t(v.slow ? 'stillThinking' : 'moment', ul);
    case 'speaking': return t(v.readOnScreen === 'note' ? 'readOnScreen' : 'speakingNow', ul);
    case 'done': return t('done', ul);
    default: return t('tapToTalk', ul);
  }
}

/** Kolam + label pill (+ "Type instead" after two failed turns). */
export function Dock({ v, size = 150, idleLang, idleSub, onType, showType }) {
  const state = shownState(v);
  const lang = v.language || idleLang;
  const ul = uiLang(lang);
  return (
    <div className="flex shrink-0 flex-col items-center gap-1">
      <Kolam state={state} levelRef={v.levelRef} size={size} onTap={v.tap} label={stateLabel(v, state, idleLang)} still={v.still} />
      <KolamLabel state={state} lang={ul} live={Boolean(v.language)} sub={state === 'idle' && idleSub ? idleSub : undefined} className="-mt-1 short:min-h-[40px] short:text-[1.0625rem] tall:min-h-[54px] tall:text-[1.375rem]">
        <span key={state + ul} className="anim-fade">{stateLabel(v, state, idleLang)}</span>
      </KolamLabel>
      {showType && (
        <Button variant="secondary" size="sm" icon="keyboard" onClick={onType} className="anim-nudge mt-2" lang={ul}>
          {t('type', ul)}
        </Button>
      )}
    </div>
  );
}
