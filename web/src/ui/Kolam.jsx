// The voice presence: a green microphone that sends out waves. (The component keeps the name Kolam and
// the same props as the earlier kolam drawing, so every screen that uses it works unchanged.)
//
// States differ by more than motion: centre colour and icon change together, and the coloured label pill
// (<KolamLabel>) always sits under it.
//   idle        waves spread outward, inviting a tap
//   listening   rings swell with the microphone level (your turn)
//   thinking    amber centre with three dots
//   speaking    dark green centre with a speaker; waves ripple with the voice
//   done        tick
//   paused      white centre, waiting for a tap
//
// Performance: one requestAnimationFrame loop writes styles through refs (never React state);
// `levelRef.current` (0..1) is read each frame. prefers-reduced-motion (or `still`) renders one static frame.
import { useEffect, useRef } from 'react';
import { Glyph } from './pictures.jsx';

export const KOLAM_STATES = ['idle', 'listening', 'confirming', 'thinking', 'speaking', 'done', 'paused'];

const LOOK = {
  idle: { centre: '#0B9E3A', wave: '#0B9E3A', icon: 'mic', iconColor: '#fff' },
  listening: { centre: '#0B9E3A', wave: '#0B9E3A', icon: 'mic', iconColor: '#fff' },
  confirming: { centre: '#0B9E3A', wave: '#0B9E3A', icon: 'mic', iconColor: '#fff' },
  thinking: { centre: '#FFF4E0', wave: '#F2A93B', icon: 'dots', iconColor: '#8A5300', ring: '#F2A93B' },
  speaking: { centre: '#0B6B2B', wave: '#0B6B2B', icon: 'speaker', iconColor: '#fff' },
  done: { centre: '#0A8431', wave: '#0B9E3A', icon: 'check', iconColor: '#fff' },
  paused: { centre: '#FFFFFF', wave: '#0B9E3A', icon: 'mic', iconColor: '#0B6B2B', ring: '#8FD3A6' },
};

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * @param {object} p
 * @param {'idle'|'listening'|'confirming'|'thinking'|'speaking'|'done'|'paused'} p.state
 * @param {{current:number}} [p.levelRef]  live level 0..1 (mic while listening, voice while speaking)
 * @param {number} [p.size=176]            rendered width/height in px
 * @param {'voice'|'seal'} [p.variant]     'seal' = small static tick for the visit pass
 * @param {() => void} [p.onTap]           makes it a button
 * @param {string} [p.label]               accessible name (the visible label lives in <KolamLabel>)
 * @param {boolean} [p.still]              force a static frame (screenshots)
 */
export default function Kolam({ state = 'idle', levelRef, size = 176, variant = 'voice', onTap, label, still = false, className = '' }) {
  const seal = variant === 'seal';
  const st = seal ? 'done' : LOOK[state] ? state : 'idle';
  const look = LOOK[st];
  const rings = useRef([]);
  const core = useRef(null);
  const stateRef = useRef(st);
  stateRef.current = st;
  const fallbackLevel = useRef(0);
  const lvlRef = levelRef || fallbackLevel;
  const isStill = still || seal;
  const frozen = isStill || reducedMotion();

  useEffect(() => {
    const paint = (t, lvl, stillFrame) => {
      const s = stateRef.current;
      rings.current.forEach((el, i) => {
        if (!el) return;
        let scale = 1;
        let op = 0;
        if (s === 'idle') {
          const ph = stillFrame ? (i + 1) / 4 : (t * 0.42 + i / 3) % 1;
          scale = 1 + ph * 0.64;
          op = (1 - ph) * 0.34;
        } else if (s === 'listening' || s === 'confirming') {
          scale = 1 + 0.13 * (i + 1) + lvl * 0.14 * (i + 1);
          op = 0.3 - i * 0.08 + lvl * 0.14;
        } else if (s === 'speaking') {
          const ph = stillFrame ? (i + 1) / 4 : (t * 0.6 + i / 3) % 1;
          scale = 1 + ph * 0.55;
          op = (1 - ph) * (0.22 + 0.25 * lvl);
        } else if (s === 'thinking') {
          if (i === 0) {
            scale = 1.16 + (stillFrame ? 0 : Math.sin(t * 3) * 0.04);
            op = 0.22;
          }
        } else if (s === 'done') {
          if (i === 0) {
            scale = 1.2;
            op = 0.18;
          }
        }
        el.style.transform = `scale(${scale.toFixed(3)})`;
        el.style.opacity = String(clamp01(op));
      });
      if (core.current) core.current.style.transform = `scale(${(s === 'listening' || s === 'confirming' ? 1 + 0.06 * lvl : 1).toFixed(3)})`;
    };
    if (frozen) {
      paint(0, stateRef.current === 'idle' || stateRef.current === 'done' ? 0 : 0.5, true);
      return undefined;
    }
    let raf = 0;
    let lvl = 0;
    const t0 = performance.now();
    const frame = (now) => {
      const s = stateRef.current;
      const live = s === 'listening' || s === 'confirming' || s === 'speaking' ? clamp01(lvlRef.current || 0) : 0;
      lvl += (live - lvl) * (live > lvl ? 0.3 : 0.12);
      paint((now - t0) / 1000, lvl, false);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [frozen, lvlRef, frozen ? st : null]); // eslint-disable-line react-hooks/exhaustive-deps

  const Tag = onTap ? 'button' : 'div';
  const px = typeof size === 'number' ? `${size}px` : size;
  const n = typeof size === 'number' ? size : 176;
  const coreSize = seal ? n : n * 0.6;
  const dot = Math.max(5, Math.round(coreSize * 0.11));
  return (
    <Tag
      type={onTap ? 'button' : undefined}
      onClick={onTap}
      aria-label={label}
      role={onTap ? undefined : 'img'}
      aria-hidden={!onTap && !label ? true : undefined}
      className={`relative grid shrink-0 place-items-center rounded-full outline-offset-4 ${onTap ? 'cursor-pointer touch-manipulation' : ''} ${className}`}
      style={{ width: px, height: px }}
      data-state={st}
    >
      {!seal && [0, 1, 2].map((i) => (
        <span key={i} ref={(el) => (rings.current[i] = el)} aria-hidden className="absolute inset-0 m-auto rounded-full" style={{ width: '60%', height: '60%', background: look.wave, opacity: 0 }} />
      ))}
      <span
        ref={core}
        className="relative grid place-items-center rounded-full"
        style={{
          width: seal ? '100%' : '60%',
          height: seal ? '100%' : '60%',
          background: look.centre,
          color: look.iconColor,
          boxShadow: `${look.ring ? `0 0 0 3px ${look.ring} inset, ` : ''}0 14px 26px -14px rgba(11,107,43,.55)`,
          transition: 'background 300ms',
        }}
      >
        {st === 'thinking' ? (
          <span aria-hidden className="flex items-center" style={{ gap: Math.round(dot * 0.7) }}>
            {[0, 1, 2].map((i) => (
              <i key={i} className="anim-dot block rounded-full" style={{ width: dot, height: dot, background: look.iconColor, animationDelay: `${i * 160}ms` }} />
            ))}
          </span>
        ) : (
          <Glyph name={look.icon} size={Math.round(coreSize * 0.44)} />
        )}
      </span>
    </Tag>
  );
}

// ----------------------------------------------------------------------------------------------
// Label pill under the mic: icon + words + a coloured dot, in the state's colour.
const PILL = {
  idle: { fg: 'text-teal-deep', ring: '#D5EBDC', dot: '#0B9E3A', icon: 'mic' },
  listening: { fg: 'text-teal-deep', ring: '#D5EBDC', dot: '#0B9E3A', icon: null },
  confirming: { fg: 'text-teal-deep', ring: '#D5EBDC', dot: '#0B9E3A', icon: null },
  thinking: { fg: 'text-mari-ink', ring: '#FCE2AE', dot: '#F2A93B', icon: null },
  speaking: { fg: 'text-coral-ink', ring: '#CFE5D6', dot: '#0B6B2B', icon: null },
  done: { fg: 'text-leaf-ink', ring: '#D2EFDD', dot: '#2E9A63', icon: null },
  paused: { fg: 'text-teal-deep', ring: '#D5EBDC', dot: '#9BB5A4', icon: 'mic' },
};

/**
 * The coloured label pill paired with the mic. `sub` = a small Latin gloss (e.g. "· Tap to talk").
 * `live` announces state changes to screen readers; turn it off where the text cycles through languages.
 */
export function KolamLabel({ state = 'idle', children, sub, lang, live = true, className = '' }) {
  const p = PILL[state] || PILL.idle;
  return (
    <p
      lang={lang}
      aria-live={live ? 'polite' : undefined}
      className={`inline-flex min-h-[46px] max-w-full items-center gap-2.5 rounded-full bg-white px-5 font-display text-[1.1875rem] font-bold leading-tight ${p.fg} ${className}`}
      style={{ boxShadow: `0 8px 18px -12px rgba(18,38,26,.35), 0 0 0 2px ${p.ring} inset` }}
    >
      {p.icon ? (
        <Glyph name={p.icon} size={22} className="text-teal" />
      ) : (
        <i className="block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.dot, boxShadow: `0 0 0 4px ${p.ring}` }} />
      )}
      <span className="py-1.5">{children}</span>
      {sub && <span lang="en" className="font-ui text-[0.9375rem] font-bold text-ink-3" aria-hidden>· {sub}</span>}
    </p>
  );
}
