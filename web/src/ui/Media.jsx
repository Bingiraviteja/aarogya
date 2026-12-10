// AudioPlayer, ListeningBars, CountdownRing, Stars, Toast, Spinner — shared by many screens.
import React, { useEffect, useRef, useState } from 'react';
import { C, SHADOW } from './tokens.js';
import { Icon, DoneMark } from './Icon.jsx';
import { mmss } from './format.js';

/**
 * <AudioPlayer src={url} label="Call recording" fallbackSec={492} />
 * Wireframe: tint row, 44 px green play button, title + progress bar, mm:ss on the right.
 * With no src the button is disabled and shows fallbackSec (or "Not recorded").
 */
export function AudioPlayer({ src, label = 'Call recording', fallbackSec, bg = C.tint, testid = 'audio-play', style }) {
  const ref = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(fallbackSec || 0);
  useEffect(() => { setPlaying(false); setPos(0); }, [src]);
  const toggle = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => setPlaying(false)); else a.pause();
  };
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 12, background: bg, ...style }}>
      {src ? (
        <audio ref={ref} src={src} preload="metadata"
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setPos(0); }}
          onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setDur(d); }} />
      ) : null}
      <button type="button" data-testid={testid} aria-label={playing ? `Pause ${label.toLowerCase()}` : `Play ${label.toLowerCase()}`}
        onClick={toggle} disabled={!src}
        style={{ width: 44, height: 44, borderRadius: 22, border: 0, background: src ? C.green : C.border, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0 }}>
        {playing ? <Icon name="pause" size={18} color="#FFFFFF" fill="#FFFFFF" /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true"><path d="M8 5l11 7-11 7z" /></svg>}
      </button>
      <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{label}{!src ? <span style={{ fontWeight: 400, color: C.muted }}> · {fallbackSec ? 'not available on this device' : 'not recorded'}</span> : null}</div>
        <div aria-hidden="true" style={{ height: 4, borderRadius: 2, background: C.border, overflow: 'hidden' }}>
          <div style={{ width: `${pct}%`, height: '100%', background: C.green }} />
        </div>
      </div>
      <div style={{ fontSize: 13, color: C.muted, fontVariantNumeric: 'tabular-nums' }}>{playing || pos ? mmss(pos) : mmss(dur)}</div>
    </div>
  );
}

/** Animated listening bars (7 bars, wireframe .bar class in index.html). */
export function ListeningBars({ count = 7, height = 28, color }) {
  return (
    <span aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 4, height }}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="bar" style={{ animationDelay: `${(i * 0.15).toFixed(2)}s`, height, ...(color ? { background: color } : null) }} />
      ))}
    </span>
  );
}

/** Ring that empties as `left` goes from `total` to 0 (Waiting, Queue). Children sit in the middle. */
export function CountdownRing({ left, total = 10, size = 200, stroke = 10, color = C.green, track = C.tint2, children }) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const frac = total ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={circ} strokeDashoffset={circ * (1 - frac)} style={{ transition: 'stroke-dashoffset 1s linear' }} />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
        {children}
      </div>
    </div>
  );
}

/** Five tappable stars (Preparing). */
export function Stars({ value = 0, onChange, size = 40, testid = 'rate' }) {
  return (
    <div role="radiogroup" aria-label="Rating" style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = n <= value;
        return (
          <button key={n} type="button" role="radio" aria-checked={n === value} aria-label={`Rate ${n} out of 5`} data-testid={`${testid}-${n}`}
            onClick={() => onChange && onChange(n)}
            style={{ width: 48, height: 48, border: 0, background: 'transparent', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill={on ? C.star : '#FFFFFF'} stroke={on ? C.star : C.starLine} strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Dark toast pinned near the top (AfterCall "Reminders set").
 * <Toast show={x} title="Reminders set" sub="8 AM, 2 PM and 9 PM · for 3 days" onHide={() => setX(false)} ms={3500} />
 */
export function Toast({ show, title, sub, onHide, ms = 3500, top = 84 }) {
  useEffect(() => {
    if (!show || !onHide) return undefined;
    const t = setTimeout(onHide, ms);
    return () => clearTimeout(t);
  }, [show, onHide, ms]);
  if (!show) return null;
  return (
    <div role="status" style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', width: 'min(432px, calc(100% - 48px))', top, zIndex: 50, display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 14, background: C.text, color: '#FFFFFF', boxShadow: SHADOW.toast, animation: 'fadeUp .2s ease-out' }}>
      <DoneMark size={28} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
        {sub ? <div style={{ fontSize: 13 }}>{sub}</div> : null}
      </div>
    </div>
  );
}

export function Spinner({ size = 22, color = C.green }) {
  return <span role="progressbar" aria-label="Loading" style={{ width: size, height: size, borderRadius: '50%', border: `3px solid ${C.tint2}`, borderTopColor: color, display: 'inline-block', animation: 'spin .9s linear infinite', flexShrink: 0 }} />;
}

/** Full-screen loading / error states every data screen uses while its resource loads. */
export function Loading({ label = 'Loading…' }) {
  return (
    <div style={{ minHeight: '60dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: C.muted, fontSize: 15 }}>
      <Spinner size={32} />{label}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div role="alert" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16, borderRadius: 14, background: C.dangerTint, color: C.dangerText, fontSize: 15 }}>
      <div style={{ fontWeight: 600 }}>Something went wrong</div>
      <div>{(error && error.message) || String(error || '')}</div>
      {onRetry ? <button type="button" onClick={onRetry} style={{ alignSelf: 'flex-start', height: 44, padding: '0 16px', borderRadius: 12, border: `1px solid ${C.dangerText}`, background: '#FFFFFF', color: C.dangerText, fontWeight: 600 }}>Try again</button> : null}
    </div>
  );
}
