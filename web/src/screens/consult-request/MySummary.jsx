// MySummary (/c/:cid/summary): what the doctor will know, read aloud on request. Wireframe: wireframes/MySummary.dc.html
// "Hear it in <language>": the recorded brief when the server has one, else the browser's speech synthesis.
import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Screen, TopBar, NurseSays, FactsCard, PrimaryButton, SecondaryButton, Icon, C } from '../../ui/index.js';
import { fileUrl } from '../../api.js';
import { useLang, nurse } from '../../i18n/index.js';
import { useConsult, Pending } from './shared.jsx';

const BCP47 = { te: 'te-IN', hi: 'hi-IN', ta: 'ta-IN', kn: 'kn-IN', bn: 'bn-IN', mr: 'mr-IN', en: 'en-IN' };

/** What is read aloud: the nurse's line, then the facts. */
function spokenText(intake) {
  const i = intake || {};
  const facts = [
    i.concern && `${i.concern}${i.since ? `, ${i.since}` : ''}.`,
    i.fever && `Fever: ${i.fever}.`,
    i.also && `Also: ${i.also}.`,
    i.bpSugar && `BP or sugar: ${i.bpSugar}.`,
  ].filter(Boolean).join(' ');
  return `${nurse('MySummary.check')} ${facts || i.briefText || ''}`.trim();
}

function seconds(text) {
  const words = String(text).split(/\s+/).filter(Boolean).length;
  return Math.max(5, Math.round(words / 2.4 / 5) * 5);
}

export default function MySummary() {
  const { cid } = useParams();
  const res = useConsult(cid);
  const { lang, name: langName } = useLang();
  const [playing, setPlaying] = useState(false);
  const [note, setNote] = useState(null);
  const audio = useRef(null);

  useEffect(() => () => {
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    audio.current?.pause();
  }, []);

  if (!res.data) return <Pending res={res} title="Your summary" back={`/c/${cid}/doctor`} />;
  const c = res.data;
  const text = spokenText(c.intake);
  const reports = c.reports || [];

  const stop = () => {
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    audio.current?.pause();
    setPlaying(false);
  };

  const speak = () => {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
      setNote('This phone cannot read aloud. The summary is written below.');
      setPlaying(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = BCP47[lang] || 'en-IN';
    const v = synth.getVoices().find((x) => x.lang === u.lang) || synth.getVoices().find((x) => x.lang?.startsWith(lang));
    if (v) u.voice = v;
    u.rate = 0.95;
    u.onend = () => setPlaying(false);
    u.onerror = () => setPlaying(false);
    synth.cancel();
    synth.speak(u);
    setPlaying(true);
  };

  const hear = () => {
    setNote(null);
    if (playing) return stop();
    if (c.intake?.briefAudioUrl) {
      const a = new Audio(fileUrl(c.intake.briefAudioUrl));
      audio.current = a;
      a.onended = () => setPlaying(false);
      a.play().then(() => setPlaying(true)).catch(() => speak());
      return undefined;
    }
    speak();
    return undefined;
  };

  return (
    <Screen testid="mysummary">
      <TopBar back={`/c/${cid}/doctor`} title="Your summary" />
      <NurseSays k="MySummary.check" />
      <button type="button" onClick={hear} data-testid="summary-hear" aria-pressed={playing}
        style={{ display: 'flex', alignItems: 'center', gap: 14, minHeight: 72, padding: '12px 16px', border: `1px solid ${C.green}`, borderRadius: 14, background: C.tint,
          fontFamily: 'inherit', textAlign: 'left', color: C.text, cursor: 'pointer' }}>
        <span style={{ width: 48, height: 48, borderRadius: 24, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {playing ? <Icon name="pause" size={18} color="#FFFFFF" fill="#FFFFFF" /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true"><path d="M8 5l11 7-11 7z" /></svg>}
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 17, fontWeight: 600 }}>{playing ? 'Playing…' : `Hear it in ${langName}`}</span>
          <span style={{ fontSize: 14, color: C.muted }}>{playing ? 'Tap to stop' : `${seconds(text)} seconds`}</span>
        </span>
      </button>
      {note ? <div role="status" style={{ fontSize: 14, color: C.muted }}>{note}</div> : null}
      <FactsCard intake={c.intake} />
      <Link to={`/reports/add?cid=${cid}&back=/c/${cid}/summary`} data-testid="summary-reports"
        style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, boxSizing: 'border-box', padding: '10px 16px', border: `1px solid ${C.border}`, background: C.white,
          borderRadius: 12, color: C.text, textDecoration: 'none' }}>
        <Icon name="file" size={22} color={C.green} />
        <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>Reports</span>
          <span style={{ fontSize: 14, color: C.muted }} data-testid="summary-reports-count">
            {reports.length ? `${reports.length} added · add more` : 'None added · add one'}
          </span>
        </span>
        <Icon name="chevron" size={20} color={C.dark} />
      </Link>
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <PrimaryButton to={`/c/${cid}/doctor`} testid="summary-ok">Yes, this is right</PrimaryButton>
        <SecondaryButton to={`/${c.intake?.via === 'type' ? 'type' : 'talk'}?cid=${cid}`} testid="summary-wrong">Something is wrong, tell Aarogya</SecondaryButton>
      </div>
    </Screen>
  );
}
