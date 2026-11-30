// The hands-free conversation loop shared by the patient screen and the follow-up check-in.
//
//   tap -> unlock audio + open mic -> [app speaks first if the adapter's begin() returns a reply]
//   listen (VAD) -> /api/stt -> adapter.send -> show + speak reply -> listen again ...
//
// `adapter` = { begin(): Promise<{reply?, language?}>, send({text, language, event}): Promise<turn> }
// where turn = { reply, language, stage: "asking"|"confirming"|"done"|"urgent", fallback?, ... }.
// Every async step carries a generation number; a tap, typed answer or reset bumps it so stale
// steps stop quietly instead of racing the new one.
//
// The microphone is open only while a conversation is live and listening for the patient. It is closed
// when the screen pauses (typing, an error, no connection, the tab going to the background, the patient
// walking away), when the conversation ends, and on reset or unmount. Nothing leaves the screen without a
// way forward: every pause is "tap to carry on".
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, isKeyMissing, isOffline } from '../api/index.js';
import { VoiceIO, canRecord, speakWithBrowser } from './audio.js';
import { StreamPlayer, openVoiceSocket, startPcm } from './voiceStream.js';
import { getChoice, onChoice } from './langChoice.js';
import { t, uiLang } from './i18n.js';

class Stale extends Error {}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isAssistant = (role) => ['assistant', 'ai', 'bot', 'model'].includes(role);
const MAX_SILENCES = 3; // quiet turns in a row before the screen stops listening and waits for a tap
const SLOW_MS = 6000; // thinking longer than this shows "still working" 

// Splits a reply into spoken chunks: the first sentence on its own (short, so its audio is ready soonest), then
// the rest in sentence-sized pieces. Very short sentences are joined to the next.
export function splitSpoken(text) {
  const parts = (text.match(/[^.!?।॥]+(?:[.!?।॥]+["'”’)]*\s*|$)/g) || [text]).map((p) => p.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    if (last && (last.length < 14 || (out.length > 1 && p.length < 14))) out[out.length - 1] = `${last} ${p}`;
    else out.push(p);
  }
  return out.length ? out : [text];
}

const debugOn = typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === '1';
const rememberLanguage = (l) => {
  try {
    if (l) localStorage.setItem('aarogya.lang', l);
  } catch {
    /* storage unavailable */
  }
};

function useMirror(initial) {
  const [value, setValue] = useState(initial);
  const ref = useRef(initial);
  const set = useCallback((v) => {
    ref.current = v;
    setValue(v);
  }, []);
  return [value, set, ref];
}

export function useVoiceLoop(adapter) {
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;
  const ioRef = useRef(null);
  if (!ioRef.current) ioRef.current = new VoiceIO();
  const io = ioRef.current;

  const gen = useRef(0);
  const rec = useRef(null);
  const skipRead = useRef(null);
  const cut = useRef(false); // the patient tapped to interrupt the current line
  const levelRef = useRef(0);
  const timing = useRef({});
  const lineRef = useRef(null);
  const heardRef = useRef(null);
  const pending = useRef(null); // the turn whose reply is about to be shown/spoken
  const factsRef = useRef([]);
  // Word highlighting: which part of the current line is playing, from when, for how long (see SpokenLine).
  const speechRef = useRef(null);
  const away = useRef(false); // the tab is in the background: do not listen or speak
  const silences = useRef(0);
  const retry = useRef(null); // the payload of a turn that failed for lack of connection, resent on tap
  // Streaming path (WebSocket /api/voice). `broken`: it failed once, so this conversation stays on REST.
  const sock = useRef(null);
  const pcmStop = useRef(null);
  const st = useRef(null); // the streamed turn in progress: { sentences, player, turn, lang }
  const streamBroken = useRef(false);
  const silenceTimer = useRef(null);

  const [orb, setOrb, orbRef] = useMirror('idle');
  const [stage, setStage, stageRef] = useMirror('asking');
  const [language, setLanguage, langRef] = useMirror(null);
  const [typing, setTypingState, typingRef] = useMirror(false);
  // A language picked on screen: labels switch at once and the server is told to answer in it.
  useEffect(() => onChoice(() => {
    const c = getChoice();
    if (c) setLanguage(c);
    try {
      if (sock.current?.readyState === 1) sock.current.send(JSON.stringify({ type: 'language', language: c }));
    } catch {
      /* the next turn carries it */
    }
  }), []);
  const [micBlocked, setMicBlocked, micBlockedRef] = useMirror(false);
  const [aiLine, setAiLine] = useState(null);
  const [heard, setHeard] = useState(null);
  const [history, setHistory] = useState([]);
  const [result, setResult] = useState(null);
  const [readOnScreen, setReadOnScreen] = useState(false);
  const [offerTyping, setOfferTyping] = useState(false);
  const [noKey, setNoKey] = useState(false);
  const [hint, setHint] = useState(null);
  const [started, setStarted] = useState(false);
  const [sample, setSample] = useState(false);
  const [facts, setFacts] = useState([]);
  const [freshFacts, setFreshFacts] = useState([]); // keys (kind|text) that arrived with the latest turn
  const [step, setStep] = useState(1);
  const [turn, setTurn] = useState(null); // latest /api/turn response (departmentLocal, token, readback…)
  const [ended, setEnded] = useState(false); // the server said the patient asked to stop
  const [slow, setSlow] = useState(false); // thinking for longer than SLOW_MS

  const guard = (g) => {
    if (g !== gen.current) throw new Stale();
  };
  const keyMissing = () => {
    setNoKey(true);
    return new Stale();
  };

  // ---------- what is on screen ----------
  // A turn's facts, step and fields appear together with its spoken line, so chips and voice stay in sync.
  function applyTurn(out) {
    if (!out) return;
    if (Array.isArray(out.facts)) {
      const key = (f) => `${f.kind}|${f.text}`;
      const before = new Set(factsRef.current.map(key));
      const fresh = out.facts.map(key).filter((k) => !before.has(k));
      factsRef.current = out.facts;
      setFacts(out.facts);
      setFreshFacts(fresh);
    }
    if (out.local) return; // a line the screen said itself (no connection, sorry): the turn's data stands
    if (out.step) setStep(out.step);
    else if (out.stage) setStep({ asking: 1, confirming: 2, done: 3, urgent: 3 }[out.stage] || 1);
    setTurn(out);
  }

  function showLine(text, lang) {
    if (pending.current) {
      applyTurn(pending.current);
      pending.current = null;
    }
    const older = [lineRef.current && { role: 'ai', ...lineRef.current }, heardRef.current && { role: 'patient', ...heardRef.current }];
    if (older.some(Boolean)) setHistory((h) => [...h, ...older.filter(Boolean)].slice(-30));
    lineRef.current = { text, lang, id: performance.now() };
    heardRef.current = null;
    setAiLine(lineRef.current);
    setHeard(null);
  }
  function showHeard(text, lang) {
    heardRef.current = { text, lang };
    setHeard(heardRef.current);
  }

  // Where the time goes, per turn: end-of-speech wait, speech recognition, the reply, first audio.
  // `speechEnd` is the last voiced frame (what the patient feels), not the moment the recorder stopped.
  function logTiming() {
    const tm = timing.current;
    if (!tm.voiceEnd) return;
    const now = performance.now();
    const entry = {
      at: Math.round(now),
      totalMs: Math.round(now - tm.voiceEnd),
      waitMs: Math.round(tm.end - tm.voiceEnd),
      sttMs: Math.round(tm.stt - tm.end),
      turnMs: Math.round(tm.turn - tm.stt),
      textShownMs: tm.shown ? Math.round(tm.shown - tm.voiceEnd) : null,
      ttsFirstMs: Math.round(now - tm.turn),
    };
    console.info('[voice] speech end -> first audio', JSON.stringify(entry));
    (window.__aarogyaTimings ||= []).push(entry);
    if (debugOn) window.dispatchEvent(new CustomEvent('aarogya:timing', { detail: entry }));
    timing.current = {};
  }


  // ---------- the microphone, and the streaming path ----------
  function stopPcm() {
    pcmStop.current?.();
    pcmStop.current = null;
    clearTimeout(silenceTimer.current);
  }
  function closeSocket() {
    const ws = sock.current;
    sock.current = null;
    if (ws) {
      ws.onmessage = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        /* closed */
      }
    }
    st.current?.player.stop();
    st.current = null;
  }
  // Releases the microphone. The socket stays open while a streamed reply is still arriving.
  function closeMic() {
    stopPcm();
    if (!st.current) closeSocket();
    io.closeMic();
  }

  const streamable = () => !streamBroken.current && Boolean(adapterRef.current.stream?.()) && typeof WebSocket !== 'undefined';

  function fallBackToRest(g, why) {
    console.warn('[voice] streaming off for this conversation:', why);
    streamBroken.current = true;
    stopPcm();
    closeSocket();
    if (g === gen.current && orbRef.current === 'listening') run(g, () => listen(g));
  }

  async function ensureSocket(g) {
    if (sock.current && sock.current.readyState === 1) {
      sock.current.gen = g;
      return true;
    }
    const info = adapterRef.current.stream();
    let ws;
    try {
      ws = await openVoiceSocket(info.sessionId, info.token);
    } catch (e) {
      if (e.message === 'key_not_set') throw keyMissing();
      streamBroken.current = true;
      console.warn('[voice] streaming unavailable, using REST:', e.message);
      return false;
    }
    if (g !== gen.current) {
      ws.close();
      throw new Stale();
    }
    ws.gen = g;
    sock.current = ws;
    if (getChoice()) ws.send(JSON.stringify({ type: 'language', language: getChoice() }));
    ws.onmessage = (e) => {
      if (ws.gen !== gen.current || typeof e.data !== 'string') return;
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      onStream(ws.gen, m);
    };
    ws.onclose = () => {
      if (sock.current !== ws) return;
      sock.current = null;
      fallBackToRest(ws.gen, 'socket closed');
    };
    return true;
  }

  function streamListen(g) {
    speechRef.current = null;
    setOrb('listening');
    window.__aarogyaListens = (window.__aarogyaListens || 0) + 1; // test hook: a new listening turn
    io.chime('open');
    if (!pcmStop.current) {
      pcmStop.current = startPcm(io, (buf) => sock.current?.readyState === 1 && sock.current.send(buf), {
        muted: () => orbRef.current !== 'listening',
        onLevel: (l) => orbRef.current === 'listening' && (levelRef.current = l),
      });
      if (!pcmStop.current) return fallBackToRest(g, 'no audio processing');
    }
    clearTimeout(silenceTimer.current);
    silenceTimer.current = setTimeout(() => {
      if (g !== gen.current || orbRef.current !== 'listening') return;
      silences.current += 1;
      setHint('takeTime');
      setOrb('thinking');
      sock.current?.send(JSON.stringify({ type: 'silence' }));
    }, 8000);
  }

  function streamTurn(g, lang) {
    if (!st.current) {
      const t = { sentences: [], lang, turn: null };
      t.player = new StreamPlayer(io, {
        onStart: () => {
          if (g !== gen.current) return;
          setOrb('speaking');
          logTiming();
        },
        onSentence: (k) => {
          if (g !== gen.current || !lineRef.current) return;
          const full = lineRef.current.text;
          const from = t.sentences.slice(0, k).join(' ').length + (k ? 1 : 0);
          const to = Math.min(full.length, from + (t.sentences[k] || '').length);
          speechRef.current = { id: lineRef.current.id, from, to, t0: performance.now(), dur: Math.max(600, (to - from) * 62) };
        },
        onLevel: (l) => (levelRef.current = l),
      });
      st.current = t;
    }
    return st.current;
  }

  function onStream(g, m) {
    switch (m.type) {
      case 'speech_start':
        clearTimeout(silenceTimer.current);
        break;
      case 'speech_end':
        if (orbRef.current === 'listening') {
          setOrb('thinking'); // the kolam catches the words the moment the recogniser hears the end
          timing.current = { voiceEnd: performance.now(), end: performance.now() };
        }
        break;
      case 'transcript': {
        timing.current.stt = performance.now();
        if (!m.text) {
          if (['thinking', 'listening'].includes(orbRef.current) && !st.current) streamListen(g);
          break;
        }
        silences.current = 0;
        setHint(null);
        if (!langRef.current && m.language) setLanguage(m.language);
        rememberLanguage(m.language || langRef.current);
        setOrb('thinking');
        showHeard(m.text, m.language || langRef.current);
        streamTurn(g, m.language || langRef.current);
        break;
      }
      case 'sentence': {
        const t = streamTurn(g, m.language);
        t.sentences[m.index] = m.text;
        t.lang = m.language || t.lang;
        const full = t.sentences.filter(Boolean).join(' ');
        if (m.index === 0) {
          if (!timing.current.turn) timing.current.turn = performance.now();
          showLine(full, t.lang);
          if (timing.current.voiceEnd && !timing.current.shown) timing.current.shown = performance.now();
        } else if (lineRef.current) {
          lineRef.current = { ...lineRef.current, text: full };
          setAiLine(lineRef.current);
        }
        break;
      }
      case 'audio':
        streamTurn(g).player.append(m.index, m.audio);
        break;
      case 'audio_end':
        streamTurn(g).player.end(m.index);
        break;
      case 'turn': {
        const t = streamTurn(g, m.language);
        t.turn = m;
        if (m.fallback) setOfferTyping(true);
        if (m.language) setLanguage(m.language);
        const next = m.stage || 'asking';
        setStage(next);
        if (next !== 'asking') setResult(m);
        applyTurn(m);
        if (lineRef.current && m.reply && lineRef.current.text !== m.reply && !t.sentences.length) showLine(m.reply, m.language);
        if (next === 'urgent' || next === 'done' || m.ended) {
          stopPcm();
          io.closeMic();
        }
        break;
      }
      case 'end': {
        const t = st.current;
        if (!t) break;
        t.player.finishInput();
        run(g, () => afterStream(g, t));
        break;
      }
      case 'error':
        if (m.error === 'key_not_set') {
          closeMic();
          setNoKey(true);
        } else if (m.fatal || m.error === 'turn_failed' || m.error === 'session_not_found') {
          const cur = st.current;
          st.current = null;
          cur?.player.stop();
          fallBackToRest(g, m.error);
          if (cur && !cur.turn) run(g, async () => respond(g, { reply: t('sorry', langRef.current), language: uiLang(langRef.current), stage: stageRef.current, local: true }));
        }
        break;
      default:
    }
  }

  async function afterStream(g, t) {
    const played = await t.player.done;
    guard(g);
    if (st.current === t) st.current = null;
    const out = t.turn || { stage: stageRef.current };
    const text = t.sentences.filter(Boolean).join(' ') || out.reply || '';
    // No server voice for this reply (a language it cannot speak, or the audio failed): the browser's voice,
    // else the line stays on screen with time to read.
    if (!played && !t.player.playedAny && !t.player.stopped && text && !cut.current) {
      const spoke = await speakWithBrowser(text, t.lang || langRef.current, { onStart: () => g === gen.current && setOrb('speaking') });
      guard(g);
      if (!spoke) {
        setOrb('speaking');
        setReadOnScreen('note');
        await new Promise((resolve) => {
          skipRead.current = resolve;
          setTimeout(resolve, Math.min(9000, 2500 + text.length * 50));
        });
        skipRead.current = null;
        guard(g);
      }
    }
    speechRef.current = null;
    const next = out.stage || 'asking';
    if (out.ended) {
      closeMic();
      closeSocket();
      setOrb('done');
      setEnded(true);
      return;
    }
    if (next === 'done') {
      closeMic();
      closeSocket();
      setOrb('done');
      io.chime('done');
      return;
    }
    if (next === 'urgent') {
      closeMic();
      closeSocket();
      return;
    }
    if (silences.current >= MAX_SILENCES) {
      silences.current = 0;
      return pause();
    }
    if (away.current || typingRef.current) return pause();
    streamListen(g);
  }

  // ---------- steps ----------
  async function run(g, fn) {
    try {
      await fn();
    } catch (e) {
      if (e instanceof Stale || g !== gen.current) return;
      closeMic();
      if (isKeyMissing(e)) return setNoKey(true);
      console.error('[voice]', e);
      showLine(t('sorry', langRef.current), uiLang(langRef.current));
      setOrb('paused');
    }
  }

  async function openMic() {
    if (!canRecord()) {
      setMicBlocked(true);
      return false;
    }
    try {
      await io.openMic();
      setMicBlocked(false);
      return true;
    } catch (e) {
      if (e?.message !== 'mic_closed') setMicBlocked(true); // mic_closed: reset while the prompt was up
      return false;
    }
  }

  // Server call with one retry; after that a friendly static line and the conversation carries on. With no
  // connection (or a server that took too long) the screen says so and waits for a tap, which resends.
  async function send(g, payload) {
    let offline = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const out = await adapterRef.current.send(payload);
        guard(g);
        retry.current = null;
        return out;
      } catch (e) {
        if (e instanceof Stale) throw e;
        if (isKeyMissing(e)) throw keyMissing();
        guard(g);
        offline = isOffline(e);
        if (offline && attempt === 0) await sleep(1200);
      }
    }
    const l = langRef.current;
    if (offline) {
      retry.current = payload.text ? payload : null;
      return { reply: t('offline', l), language: uiLang(l), stage: stageRef.current, offline: true, local: true };
    }
    return { reply: t('sorry', l), language: uiLang(l), stage: stageRef.current, local: true };
  }

  // Speak a line: server voice -> browser voice -> large text with time to read.
  // The text goes on screen the moment it arrives. Its sentences are synthesised in parallel; the first
  // (kept short) plays as soon as it is ready while the rest are fetched and decoded behind it.
  async function say(g, text, lang, { server = true } = {}) {
    setReadOnScreen(false);
    cut.current = false;
    showLine(text, lang);
    if (timing.current.voiceEnd && !timing.current.shown) timing.current.shown = performance.now();
    if (away.current) return; // in the background: on screen for when the patient comes back, no voice
    const chunks = server ? splitSpoken(text) : [text];
    const starts = [];
    let at = 0;
    for (const c of chunks) {
      const i = text.indexOf(c, at);
      starts.push(i < 0 ? at : i);
      at = (i < 0 ? at : i) + c.length;
    }
    const lineId = lineRef.current.id;
    const onLevel = (l) => (levelRef.current = l);
    const mark = (k) => (duration) => {
      if (g !== gen.current || !lineRef.current || lineRef.current.id !== lineId) return;
      const from = starts[k];
      const to = k + 1 < chunks.length ? starts[k + 1] : text.length;
      speechRef.current = duration ? { id: lineId, from, to, t0: performance.now(), dur: duration * 1000 } : null;
      if (k === 0) {
        setOrb('speaking');
        logTiming();
      }
    };
    if (server) {
      // All requests leave now; each resolves to a decoded buffer (or null).
      const pending = chunks.map((c) =>
        api.tts(c, lang).then(
          (a) => (a?.audio ? io.decode(a.audio).catch(() => null) : null),
          (e) => {
            if (isKeyMissing(e)) return 'nokey';
            return null;
          }
        )
      );
      const first = await pending[0];
      if (first === 'nokey') throw keyMissing();
      guard(g);
      if (first) {
        try {
          for (let k = 0; k < chunks.length; k++) {
            const buf = k === 0 ? first : await pending[k];
            guard(g);
            if (cut.current) return; // tapped to interrupt
            const played = buf && buf !== 'nokey' && (await io.play(buf, { onStart: mark(k), onLevel }).catch(() => false)) !== false;
            guard(g);
            if (cut.current) return;
            if (!played) {
              const rest = chunks.slice(k).join(' ');
              await speakWithBrowser(rest, lang);
              guard(g);
              return;
            }
          }
          return;
        } catch (e) {
          if (e instanceof Stale) throw e;
        }
      }
    }
    // Server voice failed (422 or error): the browser's voice reads the line if it has one; otherwise the
    // line stays on screen with "please read on screen" for as long as it takes to read.
    const onStart = () => {
      if (g !== gen.current) return;
      speechRef.current = null;
      setOrb('speaking');
      logTiming();
    };
    const spoke = await speakWithBrowser(text, lang, { onStart });
    guard(g);
    if (spoke) return;
    onStart();
    setReadOnScreen('note');
    await new Promise((resolve) => {
      skipRead.current = resolve;
      setTimeout(resolve, Math.min(9000, 2500 + text.length * 50));
    });
    skipRead.current = null;
    guard(g);
  }

  // Stop listening and wait for a tap (the mic is released while waiting).
  function pause() {
    rec.current?.cancel();
    closeMic();
    closeSocket();
    setOrb('paused');
  }

  async function listen(g) {
    speechRef.current = null;
    if (away.current || typingRef.current || micBlockedRef.current || !io.micOpen) return pause();
    if (streamable() && (await ensureSocket(g))) {
      guard(g);
      return streamListen(g);
    }
    setOrb('listening');
    io.chime('open');
    const r = io.record({
      onLevel: (l) => (levelRef.current = l),
      // The instant the patient stops: the kolam catches the words (thinking) before the clip is even sealed.
      onEnd: (o) => g === gen.current && o === 'speech' && setOrb('thinking'),
      expectShort: stageRef.current === 'confirming',
    });
    rec.current = r;
    const res = await r.done;
    if (rec.current === r) rec.current = null;
    if (res.cancelled) return;
    guard(g);
    setOrb('thinking');

    let out;
    if (res.silence) {
      silences.current += 1;
      out = await send(g, { text: '', language: langRef.current, event: 'silence' });
      setHint('takeTime');
    } else {
      silences.current = 0;
      timing.current = { end: res.endedAt, voiceEnd: res.lastVoiceAt || res.endedAt };
      let heardText = '';
      let heardLang = null;
      let confidence;
      try {
        ({ text: heardText, language: heardLang, confidence } = await api.stt(res.blob));
      } catch (e) {
        if (isKeyMissing(e)) throw keyMissing();
      }
      guard(g);
      timing.current.stt = performance.now();
      if (!heardText) {
        out = await send(g, { text: '', language: langRef.current, event: 'unclear' });
      } else {
        setHint(null);
        // First words: the labels switch to the language just detected, without waiting for the reply.
        if (!langRef.current && heardLang) setLanguage(heardLang);
        rememberLanguage(heardLang || langRef.current);
        showHeard(heardText, heardLang || langRef.current);
        out = await send(g, { text: heardText, language: heardLang || langRef.current, ...(confidence != null ? { confidence } : {}) });
      }
      timing.current.turn = performance.now();
    }
    await respond(g, out);
  }

  async function respond(g, out) {
    pending.current = out;
    if (out.fallback) setOfferTyping(true);
    const lang = out.language || langRef.current;
    if (lang && !out.offline) setLanguage(lang);
    const nextStage = out.stage || 'asking';
    setStage(nextStage);
    if (nextStage !== 'asking' && !out.local) setResult(out);
    // A turn that ends the conversation releases the microphone before its reply is spoken.
    if (nextStage === 'urgent' || nextStage === 'done' || out.ended) closeMic();
    await say(g, out.reply, lang, { server: !out.offline });
    speechRef.current = null;
    if (out.ended) {
      // The patient asked to stop: nothing was saved. After the goodbye the kolam settles and the screen
      // returns to the start (the screen owns that timing).
      closeMic();
      setOrb('done');
      setEnded(true);
      return;
    }
    if (out.offline || silences.current >= MAX_SILENCES) {
      silences.current = 0;
      return pause();
    }
    if (nextStage === 'done') {
      closeMic();
      setOrb('done');
      io.chime('done');
      return;
    }
    if (nextStage === 'urgent') return;
    await listen(g);
  }

  // ---------- actions ----------
  const start = () => {
    const g = ++gen.current;
    io.unlock();
    setStarted(true);
    setOrb('thinking');
    // Both start inside the tap: the mic prompt and the session request run in parallel.
    const micReady = openMic();
    const opening = adapterRef.current.begin();
    run(g, async () => {
      await micReady;
      const first = await opening;
      guard(g);
      if (first?.reply) await respond(g, first);
      else await listen(g);
    });
  };

  const interrupt = () => {
    cut.current = true;
    speechRef.current = null;
    st.current?.player.stop();
    io.stopPlayback();
    skipRead.current?.();
  };

  const resume = () => {
    const g = ++gen.current;
    io.unlock();
    setTypingState(false);
    const again = retry.current;
    retry.current = null;
    run(g, async () => {
      if (again) {
        // The last answer never reached the server: send it again rather than asking the patient to repeat.
        setOrb('thinking');
        await respond(g, await send(g, again));
        return;
      }
      if (!io.micOpen && !(await openMic())) return setOrb('paused');
      guard(g);
      await listen(g);
    });
  };

  const tap = () => {
    const o = orbRef.current;
    if (o === 'idle') start();
    else if (o === 'speaking') interrupt();
    else if (o === 'listening') rec.current?.stop();
    else if (o === 'paused' && ['asking', 'confirming'].includes(stageRef.current)) resume();
    // 'thinking' and 'done' ignore taps: a reply is on its way, or the conversation is over.
  };

  const submitText = (text) => {
    const clean = text.trim();
    if (!clean) return;
    const g = ++gen.current;
    rec.current?.cancel();
    interrupt();
    io.unlock();
    run(g, async () => {
      setOrb('thinking');
      setHint(null);
      showHeard(clean, langRef.current);
      await respond(g, await send(g, { text: clean, language: langRef.current }));
    });
  };

  const setTyping = (open) => {
    setTypingState(open);
    if (open) {
      rec.current?.cancel();
      closeMic(); // typing instead: the microphone is released until the sheet closes
      if (orbRef.current === 'listening' || orbRef.current === 'idle') setOrb('paused');
    } else if (orbRef.current === 'paused' && !micBlockedRef.current) {
      resume();
    }
  };

  const reset = useCallback(() => {
    gen.current++;
    rec.current?.cancel();
    stopPcm();
    closeSocket();
    streamBroken.current = false;
    ioRef.current.shutdown();
    skipRead.current?.();
    lineRef.current = null;
    heardRef.current = null;
    pending.current = null;
    factsRef.current = [];
    speechRef.current = null;
    timing.current = {};
    silences.current = 0;
    retry.current = null;
    setFacts([]);
    setFreshFacts([]);
    setStep(1);
    setTurn(null);
    setEnded(false);
    setOrb('idle');
    setStage('asking');
    setLanguage(null);
    setTypingState(false);
    setMicBlocked(false);
    setAiLine(null);
    setHeard(null);
    setHistory([]);
    setResult(null);
    setReadOnScreen(false);
    setOfferTyping(false);
    setHint(null);
    setStarted(false);
    setSample(false);
    setSlow(false);
  }, [setOrb, setStage, setLanguage, setTypingState, setMicBlocked]);

  // No-key demo: replays a seeded conversation through the same UI, voiced by the browser. Assistant
  // turns carry the /api/turn shape (stage, step, facts, readback), so chips, read-back and pass all show.
  const replay = (sampleData) => {
    const g = ++gen.current;
    io.unlock();
    setSample(true);
    setStarted(true);
    const lang = sampleData.language;
    run(g, async () => {
      for (const turn of sampleData.turns) {
        if (isAssistant(turn.role)) {
          setOrb('thinking');
          await sleep(900);
          guard(g);
          const out = { ...turn, reply: turn.text, language: turn.language || lang };
          setLanguage(out.language);
          if (out.stage) setStage(out.stage);
          if (out.stage && out.stage !== 'asking') setResult(out);
          pending.current = out;
          await say(g, turn.text, out.language, { server: false });
          speechRef.current = null;
        } else {
          setOrb('listening');
          const wobble = setInterval(() => (levelRef.current = 0.25 + 0.35 * Math.abs(Math.sin(performance.now() / 180))), 50);
          await sleep(1600);
          clearInterval(wobble);
          levelRef.current = 0;
          guard(g);
          setOrb('thinking');
          showHeard(turn.text, lang);
          await sleep(500);
        }
        guard(g);
      }
      const final = { ...sampleData.result, stage: 'done', step: 3 };
      applyTurn(final);
      setResult(final);
      setStage('done');
      setOrb('done');
      io.chime('done');
    });
  };

  // "Still working" after a long think.
  useEffect(() => {
    if (orb !== 'thinking') return setSlow(false);
    const id = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(id);
  }, [orb]);

  // No key: whatever was opened on the way is closed (the screen shows the sample instead).
  useEffect(() => {
    if (noKey) closeMic();
  }, [noKey]);

  // The tab goes to the background: stop speaking and listening, release the mic, and wait for a tap.
  // A reply already on its way is shown (not spoken) when it arrives.
  useEffect(() => {
    const onVis = () => {
      away.current = document.hidden;
      if (!document.hidden) return;
      const o = orbRef.current;
      if (o === 'listening' || o === 'speaking') {
        interrupt();
        rec.current?.cancel();
        closeMic();
        if (['asking', 'confirming'].includes(stageRef.current)) setOrb('paused');
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The microphone stops by itself (permission revoked, headset unplugged): pause; a tap tries again and
  // shows the "microphone is off" card if the browser now refuses.
  io.onMicLost = () => {
    if (!['listening', 'confirming'].includes(orbRef.current)) return;
    gen.current++;
    rec.current?.cancel();
    setOrb('paused');
  };

  useEffect(
    () => () => {
      gen.current++;
      rec.current?.cancel();
      stopPcm();
      closeSocket();
      ioRef.current.dispose();
    },
    []
  );

  return {
    orb, stage, language, aiLine, heard, history, result, readOnScreen, offerTyping, typing, micBlocked,
    noKey, setNoKey, hint, started, sample, levelRef, facts, freshFacts, step, turn, speechRef, ended, slow,
    tap, submitText, setTyping, retryMic: resume, reset, replay,
  };
}
