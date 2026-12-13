// VisitBooked (wireframe VisitBooked.dc.html): the hospital confirmed. Directions (Google Maps), the 1-hour
// reminder (push from server/flows/hospital.js), play the summary the doctor has, "I have reached" → CheckIn.
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, enablePush, fileUrl } from '../../api.js';
import { useLang } from '../../i18n/index.js';
import { C, SHADOW, Screen, Spacer, PrimaryButton, SecondaryButton, slotLabel, formatTime, rupees } from '../../ui/index.js';
import { useVisit, useAdvance, Frame, NoteRow, BELL, HospitalTile, haversineKm, farLabel, concernShort, mapsUrl } from './common.jsx';

const HOUR = 3600000;
const SPEECH_LANG = { te: 'te-IN', hi: 'hi-IN', en: 'en-IN', ta: 'ta-IN', kn: 'kn-IN', bn: 'bn-IN', mr: 'mr-IN' };

/** Play the patient's summary: the recorded brief if there is one, else read the brief text aloud. */
function useSummaryPlayer(c) {
  const [playing, setPlaying] = useState(false);
  const audio = useRef(null);
  const { lang } = useLang();
  useEffect(() => () => {
    audio.current?.pause();
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
  }, []);
  const stop = () => {
    audio.current?.pause();
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    setPlaying(false);
  };
  const play = () => {
    if (playing) return stop();
    const url = c?.intake?.briefAudioUrl;
    if (url) {
      const a = new Audio(fileUrl(url));
      audio.current = a;
      a.onended = () => setPlaying(false);
      a.onerror = () => setPlaying(false);
      a.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
      return undefined;
    }
    const text = c?.intake?.briefText || `The doctor has your summary: ${concernShort(c?.intake)}`;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = SPEECH_LANG[lang] || 'en-IN';
      u.onend = () => setPlaying(false);
      u.onerror = () => setPlaying(false);
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
    return undefined;
  };
  return { playing, play };
}

export default function VisitBooked() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, loading, refetch } = useVisit(cid);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const player = useSummaryPlayer(c);
  useAdvance(c, { pending: `/v/${cid}/pending`, checked_in: `/v/${cid}/queue`, turn: `/v/${cid}/turn`, in_room: `/v/${cid}/room` });
  useEffect(() => { enablePush(); }, []);

  if (!c) return <Frame loading={loading} error={error} refetch={refetch} />;

  const h = c.hospital || {};
  const loc = c.patient?.location;
  const km = loc && Number.isFinite(loc.lat) && Number.isFinite(h.lat) ? haversineKm(loc, h) : h.distanceKm;
  const remindAt = c.slot ? new Date(new Date(c.slot).getTime() - HOUR) : null;
  const cancelled = c.status === 'cancelled';
  const summary = concernShort(c.intake);

  const reached = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.post(`/api/visits/${cid}/arrived`);
      navigate(`/v/${cid}/checkin`, { replace: true });
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <Screen gap={14} testid="visit-booked">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {cancelled ? null : (
          <svg width="28" height="28" viewBox="0 0 24 24" role="img" aria-label="Done" style={{ flexShrink: 0 }}>
            <circle cx="12" cy="12" r="10" fill="#0B9E3A" /><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{cancelled ? 'This visit was cancelled' : 'Your visit is booked'}</h1>
          <div style={{ fontSize: 13, color: C.muted }}>{cancelled ? 'The hospital knows. The slot went to someone else.' : 'Confirmed by the hospital'}</div>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white, boxShadow: SHADOW.bar }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <HospitalTile />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: C.text }}>{h.name}</h2>
            <div style={{ fontSize: 13, color: C.muted }}>{farLabel(km)}</div>
          </div>
        </div>
        <div style={{ padding: 12, borderRadius: 12, background: C.tint, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ fontSize: 13, color: C.muted }}>Your slot</div>
          <div data-testid="visit-booked-slot" style={{ fontSize: 22, fontWeight: 600 }}>{slotLabel(c.slot)}</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '96px 1fr', gap: '6px 12px', fontSize: 15, lineHeight: 1.5 }}>
          <div style={{ color: C.muted }}>Doctor</div><div>{c.doctor?.name}, {c.doctor?.specialty}</div>
          <div style={{ color: C.muted }}>Booked for</div><div>{c.patient?.name}</div>
          <div style={{ color: C.muted }}>Fee</div><div>{rupees(c.fee ?? h.fee)}, pay at the hospital</div>
        </div>
        <a
          href={mapsUrl(h)} target="_blank" rel="noreferrer" data-testid="visit-booked-maps"
          style={{ height: 52, borderRadius: 12, border: `1px solid ${C.green}`, background: C.white, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            fontSize: 16, fontWeight: 600, color: C.dark, textDecoration: 'none', boxSizing: 'border-box' }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={C.dark} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
          Show the way in Google Maps
        </a>
      </div>
      {cancelled ? null : (
        <NoteRow icon={BELL} tint testid="visit-booked-reminder">
          {remindAt && remindAt.getTime() > Date.now()
            ? `Reminder set for ${formatTime(remindAt)}, one hour before`
            : 'Your slot is within the hour. Leave now to reach on time.'}
        </NoteRow>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', border: `1px solid ${C.border}`, borderRadius: 12 }}>
        <button
          type="button" onClick={player.play} aria-label={player.playing ? 'Stop your summary' : 'Play your summary'} aria-pressed={player.playing} data-testid="visit-booked-play"
          style={{ width: 44, height: 44, borderRadius: 22, border: 0, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0, cursor: 'pointer' }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true">
            {player.playing ? <><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></> : <path d="M8 5l11 7-11 7z" />}
          </svg>
        </button>
        <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>{summary ? `The doctor has your summary: ${summary}` : 'The doctor has your summary'}</div>
      </div>
      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {err ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>{err}</div> : null}
        {cancelled ? (
          <PrimaryButton to="/" testid="visit-booked-home">Go home</PrimaryButton>
        ) : (
          <>
            <PrimaryButton onClick={reached} loading={busy} testid="visit-booked-reached">I have reached the hospital</PrimaryButton>
            <SecondaryButton tone="muted" to={`/v/${cid}/cancel`} replace testid="visit-booked-cancel">Cancel visit</SecondaryButton>
          </>
        )}
      </div>
    </Screen>
  );
}
