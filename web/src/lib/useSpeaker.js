// The one speaker for read-aloud text (the doctor's brief and the briefs of earlier visits). It knows
// roughly WHERE it is, so a waveform can move and the sentence being spoken can be highlighted.
// (The patient conversation has its own player in lib/audio.js: it shares the AudioContext with the mic.)
//
// - Server voice (/api/tts): an <audio> element; position = currentTime / duration, mapped to a
//   sentence by character weight (a close enough approximation for an even-paced voice).
// - Browser voice (no key, unsupported language, or the server failed): one SpeechSynthesisUtterance per
//   sentence, so the highlighted sentence is exact (each utterance's onstart) even though the position
//   inside a sentence is only estimated. Pause, resume and speed changes restart the current sentence,
//   which is more reliable across engines than speechSynthesis.pause().
// - No voice at all (no speechSynthesis, or it never starts): state "unavailable"; the UI shows the text.
//
// The fine-grained position lives in `progressRef` (0..1) for a requestAnimationFrame reader; React state
// only changes when the sentence or the whole second changes.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/index.js';
import { findBrowserVoice } from './audio.js';

const WORDS_PER_SECOND = 2.6;
const PAUSE_WEIGHT = 10; // characters' worth of pause after each sentence
const START_TIMEOUT = 3500; // browser voice that has not started by then is treated as unavailable
const ttsCache = new Map();
const players = new Set(); // only one brief plays at a time across the page

/** Text split into sentences (kept with their punctuation), for highlighting while it plays. */
export function splitSentences(text) {
  const t = String(text || '').trim();
  if (!t) return [];
  const parts = t.match(/[^.!?।]+(?:[.!?।]+["”’)]*|$)/g) || [t];
  return parts.map((s) => s.trim()).filter(Boolean);
}

const words = (t) => (String(t || '').trim() ? String(t).trim().split(/\s+/).length : 0);
export const estimateSeconds = (text) => Math.max(3, Math.round(words(text) / WORDS_PER_SECOND));

function makePlan(text) {
  const sentences = splitSentences(text);
  const weights = sentences.map((s) => s.length + PAUSE_WEIGHT);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  const starts = weights.map((w) => {
    const s = acc / total;
    acc += w;
    return s;
  });
  const ends = starts.map((s, i) => (i + 1 < starts.length ? starts[i + 1] : 1));
  const secs = sentences.map((s) => Math.max(0.8, words(s) / WORDS_PER_SECOND + 0.35));
  return { sentences, starts, ends, secs, totalSecs: secs.reduce((a, b) => a + b, 0) || 3 };
}
const indexAt = (p, starts) => {
  let i = 0;
  while (i + 1 < starts.length && starts[i + 1] <= p + 1e-6) i += 1;
  return i;
};

const RATE_KEY = 'aarogya.doctor.rate';
const savedRate = () => {
  try {
    const r = Number(localStorage.getItem(RATE_KEY));
    return [1, 1.25, 1.5].includes(r) ? r : 1;
  } catch {
    return 1;
  }
};

/**
 * state: idle | loading | playing | paused | finished | unavailable
 * source: 'server' | 'browser' | null; note: why the browser voice is used (or why there is no voice).
 */
export function useSpeaker({ serverVoice }) {
  const [state, setStateRaw] = useState('idle');
  const [activeId, setActiveId] = useState(null);
  const [sentence, setSentence] = useState(-1);
  const [seconds, setSeconds] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRateState] = useState(savedRate);
  const [source, setSource] = useState(null);
  const [note, setNote] = useState(null);
  const progressRef = useRef(0);
  const stateRef = useRef('idle');
  const rateRef = useRef(rate);
  const cur = useRef(null); // { id, plan, lang, onEnded, audio?, synth?, voice?, everStarted? }
  const raf = useRef(0);
  const serverRef = useRef(serverVoice);
  serverRef.current = serverVoice;

  const setState = (s) => {
    stateRef.current = s;
    setStateRaw(s);
  };

  const teardown = (c) => {
    if (!c) return;
    cancelAnimationFrame(raf.current);
    clearTimeout(c.watchdog);
    if (c.audio) {
      c.audio.onended = null;
      c.audio.pause();
    }
    if (c.synth) {
      c.synth = null;
      window.speechSynthesis?.cancel();
    }
  };

  const stop = () => {
    const c = cur.current;
    cur.current = null;
    teardown(c);
    progressRef.current = 0;
    setState('idle');
    setActiveId(null);
    setSentence(-1);
    setSeconds(0);
    setSource(null);
    setNote(null);
  };

  useEffect(() => {
    players.add(stop);
    return () => {
      players.delete(stop);
      stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const durationOf = (c) => (c.audio && Number.isFinite(c.audio.duration) && c.audio.duration > 0 ? c.audio.duration : c.plan.totalSecs);

  const finish = (c) => {
    if (cur.current !== c) return;
    cancelAnimationFrame(raf.current);
    clearTimeout(c.watchdog);
    if (c.synth) c.synth = null;
    progressRef.current = 1;
    setSeconds(Math.round(durationOf(c)));
    setSentence(-1);
    setState('finished');
    c.onEnded?.();
  };

  const unavailable = (c, why) => {
    if (cur.current !== c) return;
    teardown(c);
    progressRef.current = 0;
    setSentence(-1);
    setSource(null);
    setNote(why || 'This browser has no voice for the brief.');
    setState('unavailable');
  };

  const loop = () => {
    cancelAnimationFrame(raf.current);
    const tick = () => {
      const c = cur.current;
      if (!c || stateRef.current !== 'playing') return;
      let p = progressRef.current;
      let idx;
      if (c.audio) {
        const d = c.audio.duration;
        if (d && Number.isFinite(d)) p = c.audio.currentTime / d;
        idx = indexAt(p, c.plan.starts);
      } else if (c.synth) {
        const s = c.synth;
        idx = s.idx;
        if (s.startedAt != null) {
          const P = c.plan;
          const est = (((performance.now() - s.startedAt) / 1000) * rateRef.current) / P.secs[s.idx];
          const frac = s.boundary != null ? Math.max(s.boundary, Math.min(est, s.boundary + 0.2)) : est;
          p = P.starts[s.idx] + (P.ends[s.idx] - P.starts[s.idx]) * Math.min(0.97, frac);
          // Some engines never fire the last onend: if nothing is speaking or queued any more, it is done.
          const synth = window.speechSynthesis;
          if (synth && !synth.speaking && !synth.pending && performance.now() - s.startedAt > 1200) return finish(c);
          // ...and some never end a sentence at all: move on after a generous multiple of its estimate.
          const overdue = (performance.now() - s.startedAt) / 1000 > (P.secs[s.idx] / rateRef.current) * 3 + 4;
          if (overdue) {
            if (s.idx >= P.sentences.length - 1) return finish(c);
            speakFrom(c, s.idx + 1);
          }
        }
      }
      progressRef.current = Math.min(1, Math.max(0, p));
      if (idx != null) setSentence(idx);
      setSeconds(Math.floor(progressRef.current * durationOf(c)));
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  // ---- browser voice, one utterance per sentence from sentence i ----
  function speakFrom(c, i) {
    const synth = window.speechSynthesis;
    const P = c.plan;
    synth.cancel();
    clearTimeout(c.watchdog);
    const s = { idx: i, startedAt: null, boundary: null };
    c.synth = s;
    progressRef.current = P.starts[i] || 0;
    setSentence(i);
    if (!c.everStarted) setState('loading');
    c.watchdog = setTimeout(() => {
      if (cur.current === c && c.synth === s && s.startedAt == null) unavailable(c, 'The browser voice did not start on this device.');
    }, START_TIMEOUT);
    for (let j = i; j < P.sentences.length; j += 1) {
      const u = new SpeechSynthesisUtterance(P.sentences[j]);
      if (c.voice) u.voice = c.voice;
      u.lang = c.voice?.lang || c.lang;
      u.rate = rateRef.current;
      u.onstart = () => {
        if (c.synth !== s) return;
        clearTimeout(c.watchdog);
        s.idx = j;
        s.startedAt = performance.now();
        s.boundary = null;
        c.everStarted = true;
        setSentence(j);
        if (stateRef.current !== 'playing') {
          setState('playing');
          loop();
        }
      };
      u.onboundary = (e) => {
        if (c.synth === s && s.idx === j && typeof e.charIndex === 'number') s.boundary = e.charIndex / Math.max(1, P.sentences[j].length);
      };
      u.onend = () => {
        if (c.synth === s && j === P.sentences.length - 1) finish(c);
      };
      u.onerror = (e) => {
        if (c.synth !== s || e.error === 'interrupted' || e.error === 'canceled') return;
        if (!c.everStarted) unavailable(c, 'The browser voice could not speak here.');
        else if (j === P.sentences.length - 1) finish(c);
      };
      synth.speak(u);
    }
  }

  async function startBrowser(c, from, why) {
    if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance === 'undefined') return unavailable(c, why ? `${why}, and this browser has no voice.` : 'This browser has no voice.');
    setState('loading');
    c.voice = (await findBrowserVoice(c.lang)) || (await findBrowserVoice('en-IN'));
    if (cur.current !== c) return;
    setSource('browser');
    setNote(why || null);
    setDuration(c.plan.totalSecs);
    speakFrom(c, from);
  }

  async function play(id, text, lang, onEnded, from = 0) {
    players.forEach((p) => p !== stop && p());
    teardown(cur.current);
    const plan = makePlan(text);
    if (!plan.sentences.length) return;
    const c = { id, plan, lang, onEnded };
    cur.current = c;
    setActiveId(id);
    setDuration(plan.totalSecs);
    setSeconds(0);
    progressRef.current = plan.starts[from] || 0;
    setSentence(from);
    setNote(null);
    if (!serverRef.current) return startBrowser(c, from, null);

    // Create the element inside the tap so later playback is allowed.
    const audio = new Audio();
    c.audio = audio;
    setState('loading');
    try {
      const key = `${lang}\n${text}`;
      if (!ttsCache.has(key)) ttsCache.set(key, api.tts(text, lang));
      const res = await ttsCache.get(key).catch((e) => {
        ttsCache.delete(key);
        throw e;
      });
      if (cur.current !== c) return;
      audio.src = `data:${res.mime || 'audio/mpeg'};base64,${res.audio}`;
      audio.playbackRate = rateRef.current;
      audio.onended = () => finish(c);
      await new Promise((resolve, reject) => {
        audio.onloadedmetadata = resolve;
        audio.onerror = () => reject(new Error('audio_error'));
      });
      if (cur.current !== c) return;
      if (Number.isFinite(audio.duration)) setDuration(audio.duration);
      if (from > 0) audio.currentTime = plan.starts[from] * audio.duration;
      await audio.play();
      if (cur.current !== c) return;
      setSource('server');
      setState('playing');
      loop();
    } catch (e) {
      if (cur.current !== c) return;
      audio.onended = null;
      c.audio = null;
      const why = e?.code === 'tts_unsupported' ? 'No server voice for this language' : e?.code === 'key_not_set' ? 'Voice service not set up' : 'The server voice did not load';
      startBrowser(c, from, why);
    }
  }

  const pause = (c) => {
    cancelAnimationFrame(raf.current);
    if (c.audio) c.audio.pause();
    else if (c.synth) {
      const idx = c.synth.idx;
      c.synth = null;
      clearTimeout(c.watchdog);
      window.speechSynthesis?.cancel();
      c.pausedAt = idx;
    }
    setState('paused');
  };

  const resume = (c) => {
    if (c.audio) {
      c.audio.playbackRate = rateRef.current;
      c.audio.play().then(() => {
        if (cur.current !== c) return;
        setState('playing');
        loop();
      }).catch(() => {});
    } else {
      speakFrom(c, c.pausedAt ?? 0);
    }
  };

  /** Play / pause / resume / replay this brief. */
  const toggle = (id, text, lang, onEnded) => {
    const c = cur.current;
    if (!c || c.id !== id) return play(id, text, lang, onEnded);
    const s = stateRef.current;
    if (s === 'playing') return pause(c);
    if (s === 'paused') return resume(c);
    if (s === 'loading') return stop();
    if (s === 'finished' || s === 'idle') return play(id, text, lang, onEnded);
    return undefined; // unavailable: nothing to do
  };

  /** Jump to a position (0..1) of this brief; starts it if it is not the active one. */
  const seek = (id, text, lang, onEnded, frac) => {
    const c = cur.current;
    const plan = c?.id === id ? c.plan : makePlan(text);
    const idx = indexAt(Math.min(0.999, Math.max(0, frac)), plan.starts);
    if (!c || c.id !== id || ['idle', 'finished', 'unavailable'].includes(stateRef.current)) {
      if (c?.id === id && stateRef.current === 'unavailable') return;
      return play(id, text, lang, onEnded, idx);
    }
    if (c.audio && Number.isFinite(c.audio.duration)) {
      c.audio.currentTime = frac * c.audio.duration;
      progressRef.current = frac;
      setSentence(indexAt(frac, plan.starts));
      setSeconds(Math.floor(frac * c.audio.duration));
      return;
    }
    if (stateRef.current === 'paused') {
      c.pausedAt = idx;
      progressRef.current = plan.starts[idx];
      setSentence(idx);
      setSeconds(Math.floor(plan.starts[idx] * plan.totalSecs));
      return;
    }
    if (c.synth || stateRef.current === 'playing') speakFrom(c, idx);
  };

  const setRate = (r) => {
    rateRef.current = r;
    setRateState(r);
    try {
      localStorage.setItem(RATE_KEY, String(r));
    } catch {
      /* private mode */
    }
    const c = cur.current;
    if (c?.audio) c.audio.playbackRate = r;
    else if (c?.synth && stateRef.current === 'playing') speakFrom(c, c.synth.idx);
  };

  return { state, activeId, sentence, seconds, duration, rate, source, note, progressRef, toggle, seek, setRate, stop };
}
