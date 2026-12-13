// Everything the app says aloud is Aarogya's own voice, in the listener's language (server: voice-clinic.js sayFor
// and the doctor's brief). The phone's built-in reading voice is used ONLY when the server has no voice backend
// (AI off: a laptop without Google sign-in, the tests). With voice on, a failure says so instead of switching
// to the other voice.
//
//   const say = useSay(`/api/doctor/consults/${cid}/brief-audio?speed=1.25`, { role: 'doctor', fallbackText, fallbackLang: 'en-IN' });
//   <button onClick={say.toggle} aria-pressed={say.playing}>{say.preparing ? 'Getting it ready…' : say.playing ? 'Stop' : 'Play'}</button>
import { useEffect, useRef, useState } from 'react';
import { auth, currentRole, useResource } from '../api.js';

export function useSay(url, { role, fallbackText = '', fallbackLang = 'en-IN' } = {}) {
  const voiceOn = !!useResource('/api/features').data?.voice;
  const [playing, setPlaying] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState(null);
  const audio = useRef(null);

  const stop = () => {
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    if (audio.current) { audio.current.pause(); audio.current = null; }
    setPlaying(false);
    setPreparing(false);
  };
  useEffect(() => stop, []); // eslint-disable-line react-hooks/exhaustive-deps

  const device = () => {
    if (!fallbackText || typeof window === 'undefined' || !('speechSynthesis' in window)) { setPlaying(false); return; }
    const u = new SpeechSynthesisUtterance(fallbackText);
    u.lang = fallbackLang;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const v = voices.find((x) => x.lang === fallbackLang) || voices.find((x) => x.lang?.startsWith(fallbackLang.slice(0, 2)));
    if (v) u.voice = v;
    u.rate = 0.95;
    u.onend = () => setPlaying(false);
    u.onerror = () => setPlaying(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    setPlaying(true);
  };

  const toggle = () => {
    setError(null);
    if (playing || preparing) return stop();
    if (!voiceOn || !url) return device();
    const t = auth.token(role || currentRole()) || '';
    const a = new Audio(`${url}${url.includes('?') ? '&' : '?'}t=${encodeURIComponent(t)}`);
    audio.current = a;
    setPreparing(true); // the first time, Aarogya has to say it once (about 15 seconds); after that it is instant
    const failed = () => { if (audio.current !== a) return; audio.current = null; setPreparing(false); setPlaying(false); setError('Could not play it just now. It is written below.'); };
    a.onplaying = () => { setPreparing(false); setPlaying(true); };
    a.onended = () => setPlaying(false);
    a.onerror = failed;
    a.play().catch(failed);
    return undefined;
  };

  return { playing, preparing, error, toggle, voiceOn };
}
