// The brief's waveform. Bar heights are drawn once from the brief text (a stable "voice print"); the
// played part turns teal and a terracotta playhead moves with playback. One requestAnimationFrame loop
// writes classes through refs while playing (no React re-render per frame). Click or arrow keys to seek.
import { useEffect, useMemo, useRef } from 'react';
import { clock } from './format.js';

function bars(text, n) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  const rnd = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  return Array.from({ length: n }, (_, i) => {
    const env = Math.sin((Math.PI * (i + 0.5)) / n) * 0.55 + 0.45;
    const v = env * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + rnd() * 2) * Math.cos(i * 0.43)) * (0.7 + rnd() * 0.3));
    return Math.max(0.14, Math.min(1, v));
  });
}

export default function Waveform({ text, progressRef, state, active, duration, onSeek, count = 64, compact = false }) {
  const heights = useMemo(() => bars(text || 'brief', count), [text, count]);
  const refs = useRef([]);
  const last = useRef(-2);

  const paint = (p) => {
    const at = p >= 1 ? count : Math.floor(p * count);
    if (at === last.current) return;
    last.current = at;
    refs.current.forEach((el, i) => {
      if (!el) return;
      el.dataset.s = i < at ? 'p' : i === at && p > 0 ? 'h' : '';
    });
  };

  useEffect(() => {
    last.current = -2;
    if (!active) return paint(0);
    if (state === 'finished') return paint(1);
    if (state !== 'playing') return paint(progressRef.current || 0);
    let id = 0;
    const tick = () => {
      paint(progressRef.current || 0);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [active, state, text]); // eslint-disable-line react-hooks/exhaustive-deps

  const seekAt = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    onSeek?.(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
  };
  const onKey = (e) => {
    const p = active ? progressRef.current || 0 : 0;
    if (e.key === 'ArrowRight') onSeek?.(Math.min(0.99, p + 0.1));
    else if (e.key === 'ArrowLeft') onSeek?.(Math.max(0, p - 0.1));
    else return;
    e.preventDefault();
  };
  const now = active ? Math.round((progressRef.current || 0) * duration) : 0;

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Brief position"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={now}
      aria-valuetext={`${clock(now)} of ${clock(duration)}`}
      onClick={seekAt}
      onKeyDown={onKey}
      className={`doc-wave ${compact ? 'h-11' : 'h-[3.75rem]'} ${state === 'loading' && active ? 'is-loading' : ''}`}
    >
      {heights.map((v, i) => (
        <i key={i} ref={(el) => (refs.current[i] = el)} style={{ height: `${Math.round(v * 100)}%`, animationDelay: `${(i % 16) * 60}ms` }} />
      ))}
    </div>
  );
}
