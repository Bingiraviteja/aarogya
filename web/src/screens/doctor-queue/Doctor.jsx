// Doctor (wireframe Doctor): callback request detail. Brief, nurse's facts, past + reports, place a call, suggest a time.
import React, { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Screen, Spacer, BackButton, Logo, FactsGrid, Card, PrimaryButton, SecondaryButton, Loading, ErrorBox, C, T, formatTime } from '../../ui/index.js';
import { api, auth, useResource, fileUrl } from '../../api.js';
import { doctorConsultLink } from '../../links.js';
import { RowLink, speaks, who, useNow, waitMin, waitedFrom, note } from './common.jsx';

const LIVE = ['consult.updated', 'report.added', 'call.ringing', 'call.answered', 'call.declined', 'call.ended', 'call.missed', 'time.suggested', 'doctor.queue'];

function briefSeconds(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean).length;
  return Math.max(5, Math.round(words / 2.5 / 5) * 5);
}

const BRIEF_LANGS = ['English', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati'];

// The brief is spoken by Aarogya's own voice, in the language the doctor chose, a quarter faster than speech
// (GET /api/doctor/consults/:id/brief-audio). It is made the first time it is asked for (about 15 seconds) and
// kept. Without the voice backend, or if that fails, the phone's own reading voice reads the English text.
function useBrief(c, kase) {
  const [playing, setPlaying] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const audio = useRef(null);
  const stop = () => {
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    if (audio.current) { audio.current.pause(); audio.current = null; }
    setPlaying(false);
    setPreparing(false);
  };
  useEffect(() => stop, []);
  const speakText = () => {
    const text = c?.intake?.briefText;
    if (!text || !('speechSynthesis' in window)) { setPlaying(false); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-IN';
    const voices = window.speechSynthesis.getVoices?.() || [];
    const v = voices.find((x) => x.lang === 'en-IN') || voices.find((x) => /^en/i.test(x.lang));
    if (v) u.voice = v;
    u.onend = () => setPlaying(false);
    u.onerror = () => setPlaying(false);
    window.speechSynthesis.cancel();
    setPlaying(true);
    window.speechSynthesis.speak(u);
  };
  const play = () => {
    if (playing || preparing) return stop();
    if (kase?.on && kase.case?.consultation && c?.id) {
      const q = new URLSearchParams({ speed: '1.25', lang: kase.language || 'English', t: auth.token('doctor') || '' });
      const a = new Audio(`/api/doctor/consults/${c.id}/brief-audio?${q}`);
      audio.current = a;
      setPreparing(true);
      a.onplaying = () => { setPreparing(false); setPlaying(true); };
      a.onended = () => setPlaying(false);
      a.onerror = () => { if (audio.current !== a) return; audio.current = null; setPreparing(false); speakText(); };
      a.play().catch(() => { if (audio.current === a) { audio.current = null; setPreparing(false); speakText(); } });
      return undefined;
    }
    const url = c?.intake?.briefAudioUrl;
    if (url) {
      const a = new Audio(fileUrl(url));
      audio.current = a;
      a.onended = () => setPlaying(false);
      a.onerror = () => setPlaying(false);
      setPlaying(true);
      a.play().catch(() => setPlaying(false));
      return undefined;
    }
    const text = c?.intake?.briefText;
    if (!text || !('speechSynthesis' in window)) return undefined;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-IN';
    u.rate = 1;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const v = voices.find((x) => x.lang === 'en-IN') || voices.find((x) => /^en/i.test(x.lang));
    if (v) u.voice = v;
    u.onend = () => setPlaying(false);
    u.onerror = () => setPlaying(false);
    window.speechSynthesis.cancel();
    setPlaying(true);
    window.speechSynthesis.speak(u);
    return undefined;
  };
  return { playing, preparing, play };
}

function headline(c) {
  switch (c.status) {
    case 'suggested': return 'Callback · new time suggested';
    case 'missed': return 'Callback · missed your call';
    case 'ringing': return 'Callback · ringing now';
    case 'in_call': return 'Callback · on the call';
    case 'intake': return 'Talking to Aarogya';
    case 'cancelled': return 'Request cancelled';
    case 'ended': case 'drafting': case 'sent': return 'Consultation done';
    default: return 'New callback request';
  }
}

function waitingLine(c, now) {
  const lang = `speaks ${speaks(c.intake?.language || c.patient?.language)}`;
  if (c.status === 'suggested') return `You suggested ${formatTime(c.suggestedTime)} · ${lang}`;
  if (c.status === 'requested' && c.slot && c.acceptedTimeAt) return `Said yes to ${formatTime(c.slot)} · ${lang}`;
  if (c.status === 'missed') return `Did not pick up · ${lang}`;
  if (c.status === 'cancelled') return `Cancelled the request · ${lang}`;
  if (['ended', 'drafting', 'sent'].includes(c.status)) return `Call done · ${lang}`;
  const w = waitMin(waitedFrom(c), now);
  return `Waiting for your call${w ? ` · ${w} min` : ''} · ${lang}`;
}

export default function Doctor() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const now = useNow(15000);
  const { data: c, error, refetch } = useResource(`/api/consults/${cid}`, { live: LIVE });
  const past = useResource(`/api/doctor/consults/${cid}/past`, { live: ['consult.updated'] });
  // What Aarogya's memory holds for this patient: the brief in this doctor's language, what was not asked, the record.
  const kaseRes = useResource(`/api/doctor/consults/${cid}/case`);
  const kase = kaseRes.data;
  const brief = useBrief(c, kase);
  const k = kase?.on ? kase.case : null;
  const setLang = async (language) => {
    try { await api.put('/api/doctor/brief-language', { language }); kaseRes.refetch(); } catch { /* keeps the old one */ }
  };
  const [busy, setBusy] = useState(false);
  const [actErr, setActErr] = useState(null);

  if (error && !c) return <Screen><BackButton to="/doctor/requests" /><ErrorBox error={error} onRetry={refetch} /></Screen>;
  if (!c) return <Screen><Loading /></Screen>;
  if (c.type === 'visit') return <Navigate to={`/doctor/room/${cid}`} replace />;

  const callable = ['requested', 'suggested', 'missed', 'intake'].includes(c.status);
  const inCall = ['ringing', 'in_call'].includes(c.status);
  const done = ['ended', 'drafting', 'sent'].includes(c.status);
  const reports = c.reports || [];
  const pastCount = past.data?.past?.length;

  const placeCall = async () => {
    setBusy(true);
    setActErr(null);
    try {
      await api.post(`/api/doctor/consults/${cid}/call`);
      navigate(`/doctor/c/${cid}/call`);
    } catch (e) {
      setActErr(e);
      refetch();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testid="doctor">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <BackButton to="/doctor/requests" />
        <Logo size={32} />
        <div data-testid="doctor-headline" style={{ fontSize: 15, fontWeight: 600, color: C.dark }}>Doctor view · {headline(c)}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 style={T.h1Big}>{who(c.patient)}</h1>
        <div data-testid="doctor-sub" style={{ fontSize: 15, color: C.muted }}>{waitingLine(c, now)}</div>
      </div>
      <button type="button" onClick={brief.play} aria-pressed={brief.playing} data-testid="doctor-brief" disabled={!c.intake?.briefText && !c.intake?.briefAudioUrl}
        style={{ display: 'flex', alignItems: 'center', gap: 14, minHeight: 72, padding: '12px 16px', border: `1px solid ${C.green}`, borderRadius: 14, background: C.tint, fontFamily: 'inherit', textAlign: 'left', color: C.text, cursor: 'pointer' }}>
        <span style={{ width: 48, height: 48, borderRadius: 24, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {brief.playing
            ? <svg width="20" height="20" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
            : <svg width="20" height="20" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true"><path d="M8 5l11 7-11 7z" /></svg>}
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 17, fontWeight: 600 }}>{brief.preparing ? 'Getting the brief ready…' : brief.playing ? 'Playing the brief' : 'Play the brief'}</span>
          <span style={{ fontSize: 14, color: C.muted }}>{brief.preparing ? 'About 15 seconds the first time' : brief.playing ? 'Tap to stop'
            : `Spoken summary${k?.consultation ? ` in ${kase.language}` : ''} · ${briefSeconds(c.intake?.briefText)} seconds`}</span>
        </span>
      </button>
      {k ? (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: C.muted }}>
          Brief language
          <select value={kase.language} onChange={(e) => setLang(e.target.value)} data-testid="doctor-brief-lang"
            style={{ minHeight: 44, padding: '0 10px', borderRadius: 10, border: `1px solid ${C.border}`, background: C.white, fontFamily: 'inherit', fontSize: 15, color: C.text }}>
            {[...new Set([kase.language, ...BRIEF_LANGS])].map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>
      ) : null}
      {k?.consultation ? (
        <Card>
          <h2 style={T.h2}>Brief{k.consultation.urgency === 'emergency' || k.consultation.urgency === 'today' ? ` · ${k.consultation.urgency === 'today' ? 'see today' : 'emergency'}` : ''}</h2>
          <div data-testid="doctor-brief-text" style={{ fontSize: 15, lineHeight: 1.6 }}>{k.consultation.brief_in_language || k.consultation.brief}</div>
          {k.consultation.in_their_words ? <div style={{ fontSize: 14, lineHeight: 1.5, color: C.muted }}>In their words: “{k.consultation.in_their_words}”</div> : null}
          {k.consultation.their_worry ? <div style={{ fontSize: 14, lineHeight: 1.5, color: C.muted }}>Their worry: {k.consultation.their_worry}</div> : null}
          {k.consultation.not_covered?.length ? (
            <div data-testid="doctor-not-covered" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 12, borderRadius: 12, background: C.tint }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>Aarogya did not ask about</div>
              {k.consultation.not_covered.map((t) => <div key={t} style={{ fontSize: 14, lineHeight: 1.5 }}>{t}</div>)}
            </div>
          ) : null}
        </Card>
      ) : null}
      <Card>
        <h2 style={T.h2}>Summary from Aarogya</h2>
        <FactsGrid intake={c.intake} />
      </Card>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <RowLink to={`/doctor/c/${cid}/past`} icon="clock" testid="doctor-past">Past consultations{pastCount === undefined ? '' : ` (${pastCount})`}</RowLink>
        <RowLink to={`/doctor/c/${cid}/reports`} icon="file" testid="doctor-reports">Reports from the patient ({reports.length})</RowLink>
      </div>
      {k ? (
        <details data-testid="doctor-record" style={{ border: `1px solid ${C.border}`, borderRadius: 14, padding: '0 14px' }}>
          <summary style={{ minHeight: 52, display: 'flex', alignItems: 'center', fontSize: 16, fontWeight: 600, color: C.dark, cursor: 'pointer' }}>Patient record, from Aarogya's memory</summary>
          {k.open?.length ? <div style={{ fontSize: 14, lineHeight: 1.5, paddingBottom: 8 }}><b>Still open:</b> {k.open.join(' · ')}</div> : null}
          {k.upcoming?.length ? <div style={{ fontSize: 14, lineHeight: 1.5, paddingBottom: 8 }}><b>Coming up:</b> {k.upcoming.join(' · ')}</div> : null}
          <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap', paddingBottom: 14 }}>{String(k.record || '').replace(/^# .*\n/, '').replace(/^## /gm, '\n').replace(/^- /gm, '• ')}</div>
        </details>
      ) : null}
      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {actErr ? <ErrorBox error={actErr} /> : null}
        <div style={note}>Aarogya joins the call, records it, and drafts the summary and prescription for you to approve.</div>
        {callable ? (
          <PrimaryButton icon="phone" onClick={placeCall} loading={busy} testid="doctor-call">Place a call now</PrimaryButton>
        ) : inCall ? (
          <PrimaryButton icon="phone" to={`/doctor/c/${cid}/call`} testid="doctor-call">Back to the call</PrimaryButton>
        ) : done ? (
          <PrimaryButton to={doctorConsultLink(c)} testid="doctor-open">Open the consultation</PrimaryButton>
        ) : (
          <PrimaryButton disabled testid="doctor-call">{c.status === 'cancelled' ? 'The patient cancelled' : 'Place a call now'}</PrimaryButton>
        )}
        {callable ? <SecondaryButton to={`/doctor/c/${cid}/suggest`} testid="doctor-suggest">Suggest another time</SecondaryButton> : null}
      </div>
    </Screen>
  );
}
