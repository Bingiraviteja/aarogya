// "Say it" inputs: record the mic, send to /api/ai/voice {task}, get a structured result back.
//
//   const v = useVoiceInput({ task: 'area' });          // tasks: area, address, language, aftercall, schedule,
//   <button onClick={v.toggle}>…</button>                //        report, concern, rx, summary
//   v.state: 'idle' | 'listening' | 'thinking' | 'done' | 'error';  v.result: {text, ...task fields}
//
// With no mic (denied, unsupported) or no AI, the server returns the task's sample result, so every flow
// still completes. `maxMs` stops recording automatically.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { getLang } from '../i18n/index.js';
import { recordMic } from '../call/rtc.js';

export function useVoiceInput({ task, maxMs = 12000, onResult, extra } = {}) {
  const [state, setState] = useState('idle');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const rec = useRef(null);
  const timer = useRef(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  const send = useCallback(async (blob) => {
    setState('thinking');
    try {
      const fields = { task, language: getLang().lang, ...(extra || {}) };
      const out = await api.upload('/api/ai/voice', { ...fields, audio: blob || undefined });
      setResult(out);
      setState('done');
      if (onResultRef.current) onResultRef.current(out);
      return out;
    } catch (e) {
      setError(e);
      setState('error');
      return null;
    }
  }, [task, extra]);

  const stop = useCallback(async () => {
    clearTimeout(timer.current);
    const r = rec.current;
    rec.current = null;
    if (!r) return null;
    const blob = await r.stop();
    return send(blob);
  }, [send]);

  const start = useCallback(async () => {
    setError(null);
    setResult(null);
    try {
      rec.current = await recordMic();
      setState('listening');
      timer.current = setTimeout(() => { stop(); }, maxMs);
    } catch {
      // No mic: fall back to the sample so the flow still works.
      return send(null);
    }
    return null;
  }, [maxMs, send, stop]);

  const toggle = useCallback(() => (rec.current ? stop() : start()), [start, stop]);

  useEffect(() => () => {
    clearTimeout(timer.current);
    if (rec.current) rec.current.stop();
  }, []);

  return { state, result, error, start, stop, toggle, listening: state === 'listening', thinking: state === 'thinking', reset: () => { setState('idle'); setResult(null); } };
}
