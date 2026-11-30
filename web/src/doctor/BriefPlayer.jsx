// The hero of the doctor screen: hear the ~30 s brief. Big Play / Pause, a waveform that moves with the
// voice, time, speed, and the brief text beneath with the sentence being spoken highlighted.
// States: idle, loading the voice, playing, paused, finished (heard), voice unavailable (text still usable).
import { useEffect } from 'react';
import { Glyph } from '../ui/index.js';
import Waveform from './Waveform.jsx';
import { clock, languageEn } from './format.js';
import { estimateSeconds, splitSentences } from '../lib/useSpeaker.js';

export const SPEEDS = [1, 1.25, 1.5];

export function SpeedControl({ rate, onRate, className = '' }) {
  return (
    <div role="group" aria-label="Playback speed" className={`flex shrink-0 gap-0.5 rounded-[14px] bg-white/75 p-1 shadow-[0_0_0_1px_#D5EBDC] ${className}`}>
      {SPEEDS.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onRate(s)}
          aria-pressed={rate === s}
          className={`h-11 min-w-[3.25rem] rounded-[10px] px-2.5 font-ui text-[0.9375rem] font-extrabold transition-colors duration-fast ${
            rate === s ? 'bg-mari-ink text-white shadow-1' : 'text-ink-2 hover:bg-white'
          }`}
        >
          {s}×
        </button>
      ))}
    </div>
  );
}

function PlayButton({ state, onClick, label }) {
  const icon = state === 'playing' ? 'pause' : state === 'finished' ? 'refresh' : state === 'unavailable' ? 'volumeOff' : 'play';
  return (
    <button type="button" onClick={onClick} aria-label={label} disabled={state === 'unavailable'} className={`doc-play ${state === 'playing' ? 'is-playing' : ''}`}>
      {state === 'loading' ? <span className="doc-spin" aria-hidden /> : <Glyph name={icon} size={state === 'finished' ? 32 : 36} className={icon === 'play' ? 'translate-x-[2px]' : ''} />}
    </button>
  );
}

function Verification({ v }) {
  if (!v?.status) return null;
  if (v.status === 'checked') {
    const n = v.corrections?.length || 0;
    return (
      <span className="inline-flex items-center gap-1.5 text-caption text-leaf-ink">
        <Glyph name="check" size={16} />
        Checked against the conversation{n ? ` · ${n} correction${n > 1 ? 's' : ''} made` : ''}
      </span>
    );
  }
  if (v.status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1.5 text-caption text-mari-ink">
        <span className="anim-dot h-2 w-2 rounded-full bg-mari" aria-hidden />
        Being checked against the conversation…
      </span>
    );
  }
  return <span className="text-caption text-ink-3">Not yet checked against the conversation</span>;
}

export default function BriefPlayer({ visit, player, serverVoice, heard, onHeard }) {
  const id = `brief:${visit.id}`;
  const text = visit.brief || '';
  const lang = visit.briefLanguage || 'en-IN';
  const active = player.activeId === id;
  const state = active ? player.state : 'idle';
  const duration = active && player.duration ? player.duration : estimateSeconds(text);
  const sentences = splitSentences(text);
  const cur = active && ['playing', 'paused', 'loading'].includes(state) ? player.sentence : -1;

  const toggle = () => player.toggle(id, text, lang, onHeard);
  const seek = (frac) => player.seek(id, text, lang, onHeard, frac);
  const seekSentence = (i) => {
    const total = sentences.reduce((a, s) => a + s.length + 10, 0) || 1;
    const before = sentences.slice(0, i).reduce((a, s) => a + s.length + 10, 0);
    seek(before / total + 0.0005);
  };

  // Space plays / pauses when the focus is not on a control or a text field.
  useEffect(() => {
    const onKey = (e) => {
      if (e.code !== 'Space' || e.repeat) return;
      if (e.target.closest?.('input, textarea, select, button, a, [role="slider"], [contenteditable="true"]')) return;
      e.preventDefault();
      if (text) player.toggle(id, text, lang, onHeard);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const fromLang = visit.language && !String(visit.language).startsWith('en') ? ` · from ${languageEn(visit.language)}` : '';
  const title =
    state === 'loading' ? 'Loading the voice…' : state === 'playing' ? 'Playing brief' : state === 'paused' ? 'Paused' : state === 'finished' ? 'Brief heard' : state === 'unavailable' ? 'Voice unavailable' : heard ? 'Play again' : 'Play brief';
  const sub =
    state === 'unavailable'
      ? `${player.note || 'No voice on this device.'} The text below is the same brief.`
      : `${Math.round(duration)} sec · in ${languageEn(lang)}${fromLang}`;
  const sourceLabel = active && player.source === 'server' ? 'Aarogya’s voice' : active && player.source === 'browser' ? `This browser’s voice${player.note ? ` · ${player.note.toLowerCase()}` : ''}` : serverVoice ? 'Aarogya’s voice' : 'This browser’s voice';
  const label = state === 'playing' ? 'Pause brief' : state === 'loading' ? 'Cancel loading' : state === 'finished' ? 'Play brief again' : state === 'paused' ? 'Resume brief' : 'Play brief';

  if (!text) {
    return (
      <section className="doc-player p-5">
        <h3 className="text-heading text-ink">No brief for this visit</h3>
        <p className="mt-1 text-body-sm text-ink-2">The visit was saved without a spoken brief. The facts and the patient’s own words are still below.</p>
      </section>
    );
  }

  return (
    <section className={`doc-player p-4 sm:p-5 ${state === 'playing' ? 'is-live' : ''}`} aria-label="Spoken brief">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <PlayButton state={state} onClick={toggle} label={label} />
        <div className="min-w-0 flex-1">
          <h3 className="flex flex-wrap items-center gap-2 font-ui text-[1.375rem] font-extrabold leading-tight text-ink" aria-live="polite">
            {title}
            {(state === 'finished' || (heard && state === 'idle')) && (
              <span className="inline-flex h-7 items-center gap-1 rounded-full bg-leaf-soft px-2.5 text-caption font-extrabold text-leaf-ink">
                <Glyph name="check" size={15} />
                Heard
              </span>
            )}
          </h3>
          <p className="mt-1 text-[0.9375rem] font-semibold leading-snug text-ink-2">{sub}</p>
        </div>
        {state !== 'unavailable' && <SpeedControl rate={player.rate} onRate={player.setRate} className="max-lg:order-last max-lg:w-full max-lg:[&>button]:flex-1" />}
      </div>

      {state === 'unavailable' ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {!heard && (
            <button type="button" onClick={onHeard} className="btn btn-secondary btn-sm">
              <Glyph name="check" size={20} />
              Mark as read
            </button>
          )}
          <button type="button" onClick={toggle} className="btn btn-quiet btn-sm" onClickCapture={() => player.stop()}>
            <Glyph name="refresh" size={20} />
            Try the voice again
          </button>
        </div>
      ) : (
        <>
          <div className="mt-4">
            <Waveform text={text} progressRef={player.progressRef} state={state} active={active} duration={duration} onSeek={seek} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-ui text-caption font-bold text-ink-2">
            <span className="tabular-nums">
              {clock(active ? player.seconds : 0)} / {clock(duration)}
            </span>
            <span className="flex items-center gap-1.5 text-ink-3">
              <Glyph name={active && player.source === 'browser' ? 'speaker' : 'ear'} size={16} />
              {sourceLabel}
              <span className="hidden lg:inline"> · Space to {state === 'playing' ? 'pause' : 'play'}</span>
            </span>
          </div>
        </>
      )}

      <div className={`mt-3 rounded-lg bg-white/75 px-4 py-3 shadow-[0_0_0_1px_#D5EBDC] ${state === 'unavailable' ? 'text-lead' : 'text-[1.0625rem] leading-[1.7]'}`}>
        <p lang="en" className="font-ui font-medium">
          {sentences.map((s, i) => (
            <span key={i}>
              <span
                role="button"
                tabIndex={-1}
                onClick={() => state !== 'unavailable' && seekSentence(i)}
                className={`doc-sent ${cur === -1 ? 'text-ink' : i < cur ? 'text-ink' : i === cur ? 'is-now' : 'text-ink-2'} ${state === 'unavailable' ? 'cursor-text' : 'cursor-pointer'}`}
                aria-current={i === cur ? 'true' : undefined}
              >
                {s}
              </span>{' '}
            </span>
          ))}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-line-dash pt-2">
          <Verification v={visit.verification} />
          {state !== 'unavailable' && <span className="hidden text-caption text-ink-3 sm:inline">Tap a sentence to hear it from there</span>}
        </div>
      </div>
    </section>
  );
}
