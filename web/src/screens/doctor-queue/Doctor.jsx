// Doctor (wireframe Doctor): callback request detail. Brief, nurse's facts, past + reports, place a call, suggest a time.
import React, { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { Screen, Spacer, BackButton, Logo, FactsGrid, Card, PrimaryButton, SecondaryButton, Loading, ErrorBox, C, T, formatTime } from '../../ui/index.js';
import { api, useResource, fileUrl } from '../../api.js';
import { doctorConsultLink } from '../../links.js';
import { RowLink, speaks, who, useNow, waitMin, waitedFrom, note } from './common.jsx';

const LIVE = ['consult.updated', 'report.added', 'call.ringing', 'call.answered', 'call.declined', 'call.ended', 'call.missed', 'time.suggested', 'doctor.queue'];

function briefSeconds(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean).length;
  return Math.max(5, Math.round(words / 2.5 / 5) * 5);
}

function useBrief(c) {
  const [playing, setPlaying] = useState(false);
  const audio = useRef(null);
  const stop = () => {
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    if (audio.current) { audio.current.pause(); audio.current = null; }
    setPlaying(false);
  };
  useEffect(() => stop, []);
  const play = () => {
    if (playing) return stop();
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
  return { playing, play };
}

function headline(c) {
  switch (c.status) {
    case 'suggested': return 'Callback · new time suggested';
    case 'missed': return 'Callback · missed your call';
    case 'ringing': return 'Callback · ringing now';
    case 'in_call': return 'Callback · on the call';
    case 'intake': return 'Talking to the nurse';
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
  const brief = useBrief(c);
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
          <span style={{ fontSize: 17, fontWeight: 600 }}>{brief.playing ? 'Playing the brief' : 'Play the brief'}</span>
          <span style={{ fontSize: 14, color: C.muted }}>{brief.playing ? 'Tap to stop' : `Spoken summary · ${briefSeconds(c.intake?.briefText)} seconds`}</span>
        </span>
      </button>
      <Card>
        <h2 style={T.h2}>Summary from the nurse</h2>
        <FactsGrid intake={c.intake} />
      </Card>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <RowLink to={`/doctor/c/${cid}/past`} icon="clock" testid="doctor-past">Past consultations{pastCount === undefined ? '' : ` (${pastCount})`}</RowLink>
        <RowLink to={`/doctor/c/${cid}/reports`} icon="file" testid="doctor-reports">Reports from the patient ({reports.length})</RowLink>
      </div>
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
