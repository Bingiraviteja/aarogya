// Room (/doctor/room/:cid): Dr. Anitha's view of the hospital patient who checked in. Hear the nurse's brief,
// facts, past consultations; Start notes → RoomLive (records the room), or see the patient without notes → DocType.
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Screen, Logo, FactsCard, PrimaryButton, SecondaryButton, ErrorBox, Loading, Icon, formatTime, C } from '../../ui/index.js';
import { api, useResource, fileUrl } from '../../api.js';
import { langName } from '../../i18n/index.js';

const LIVE = ['consult.updated', 'visit.checked_in', 'visit.turn', 'visit.confirmed'];

function pronoun(sex) {
  const s = String(sex || '').toLowerCase();
  if (s.startsWith('m')) return 'his';
  if (s.startsWith('f')) return 'her';
  return 'their';
}

/** Play the nurse's recorded brief, or read the brief aloud with the phone's voice. */
function useBrief(intake) {
  const [playing, setPlaying] = useState(false);
  const [secs, setSecs] = useState(null);
  const audio = useRef(null);
  const url = intake?.briefAudioUrl ? fileUrl(intake.briefAudioUrl) : null;
  const text = intake?.briefText || '';
  useEffect(() => {
    if (!url) {
      const words = text.split(/\s+/).filter(Boolean).length;
      setSecs(Math.max(5, Math.round(words / 2.4)));
      return undefined;
    }
    const a = new Audio(url);
    audio.current = a;
    a.preload = 'metadata';
    a.onloadedmetadata = () => { if (Number.isFinite(a.duration)) setSecs(Math.round(a.duration)); };
    a.onended = () => setPlaying(false);
    a.onpause = () => setPlaying(false);
    return () => { a.pause(); audio.current = null; };
  }, [url, text]);
  useEffect(() => () => { try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } }, []);
  const toggle = () => {
    if (playing) {
      audio.current?.pause();
      try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
      setPlaying(false);
      return;
    }
    if (audio.current) {
      audio.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
      return;
    }
    if (!text || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-IN';
    u.rate = 0.95;
    u.onend = () => setPlaying(false);
    u.onerror = () => setPlaying(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    setPlaying(true);
  };
  return { playing, toggle, secs, recorded: !!url, available: !!url || !!text };
}

export default function Room() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, refetch } = useResource(`/api/consults/${cid}`, { live: LIVE });
  const { data: pastRes } = useResource(`/api/doctor/consults/${cid}/past`, { live: ['consult.updated'] });
  const brief = useBrief(c?.intake);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);

  if (!c) {
    return (
      <Screen>
        {error ? <ErrorBox error={error} onRetry={refetch} /> : <Loading />}
      </Screen>
    );
  }

  const p = c.patient || {};
  const st = c.status;
  const here = ['checked_in', 'turn', 'in_room'].includes(st);
  const over = ['ended', 'drafting', 'sent'].includes(st);
  const header = { booked: 'Patient booked · not here yet', pending: 'Patient booked · not here yet', checked_in: 'Patient waiting', turn: 'Patient waiting',
    in_room: 'Patient in the room', ended: 'Visit over', drafting: 'Visit over', sent: 'Prescription sent', cancelled: 'Visit cancelled' }[st] || 'Patient';
  const lang = langName(c.intake?.language || p.language || 'te');
  const line = [
    c.checkedInAt ? `Checked in at ${formatTime(c.checkedInAt)}` : 'Not checked in yet',
    c.slot ? `slot ${formatTime(c.slot)}` : null,
    lang ? `speaks ${lang}` : null,
  ].filter(Boolean).join(' · ');
  const pastN = pastRes?.past?.length ?? 0;

  const start = async (notes) => {
    setBusy(notes ? 'notes' : 'plain');
    setErr(null);
    try {
      if (st !== 'in_room') await api.post(`/api/doctor/consults/${cid}/room-start`, { notes });
      navigate(notes ? `/doctor/room/${cid}/live` : `/doctor/c/${cid}/type?back=${encodeURIComponent(`/doctor/room/${cid}`)}`);
    } catch (e) {
      setErr(e);
      setBusy(null);
    }
  };

  return (
    <Screen testid="screen-room">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Logo size={32} />
        <div data-testid="room-header" style={{ fontSize: 15, fontWeight: 600, color: C.dark }}>Doctor's app · {header}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 style={{ margin: 0, fontSize: 26, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{p.name}{p.age ? `, ${p.age}` : ''}</h1>
        <div data-testid="room-line" style={{ fontSize: 15, color: C.muted }}>{line}</div>
      </div>
      <button type="button" data-testid="room-hear" onClick={brief.toggle} disabled={!brief.available} aria-pressed={brief.playing}
        style={{ display: 'flex', alignItems: 'center', gap: 14, minHeight: 72, padding: '12px 16px', border: `1px solid ${C.green}`, borderRadius: 14, background: C.tint,
          fontFamily: 'inherit', textAlign: 'left', color: C.text, cursor: 'pointer', width: '100%', boxSizing: 'border-box' }}>
        <span style={{ width: 48, height: 48, borderRadius: 24, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {brief.playing ? <Icon name="pause" size={20} color="#FFFFFF" /> : <svg width="20" height="20" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true"><path d="M8 5l11 7-11 7z" /></svg>}
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 17, fontWeight: 600 }}>{brief.playing ? 'Playing… tap to stop' : `Hear ${pronoun(p.sex)} concern`}</span>
          <span style={{ fontSize: 14, color: C.muted }}>{brief.recorded ? 'Recording from the Aarogya chat' : 'Summary from the Aarogya chat, read aloud'}{brief.secs ? ` · ${brief.secs} seconds` : ''}</span>
        </span>
      </button>
      <FactsCard intake={c.intake} title="Summary from Aarogya" />
      <Link to={`/doctor/c/${cid}/past`} data-testid="room-past" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, padding: '10px 16px', border: `1px solid ${C.border}`,
        borderRadius: 12, background: C.white, color: C.text, boxSizing: 'border-box', textDecoration: 'none' }}>
        <Icon name="clock" size={22} color={C.green} />
        <span style={{ flexGrow: 1, fontSize: 15, fontWeight: 600 }}>Past consultations ({pastN})</span>
        <Icon name="chevron" size={20} />
      </Link>
      {err ? <ErrorBox error={err} /> : null}
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {over ? (
          <PrimaryButton to={`/doctor/room/${cid}/pdf`} testid="room-pdf">Check the prescription</PrimaryButton>
        ) : (
          <>
            <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>
              {here ? 'Tell the patient before you start. Aarogya records the visit and takes notes for you.' : 'The reception checks the patient in when they arrive.'}
            </div>
            <PrimaryButton onClick={() => start(true)} loading={busy === 'notes'} disabled={!here || !!busy} testid="room-start-notes">
              <Icon name="mic" size={22} color="#FFFFFF" />
              {st === 'in_room' ? 'Back to notes' : 'Start notes'}
            </PrimaryButton>
            <SecondaryButton tone="muted" onClick={() => start(false)} loading={busy === 'plain'} disabled={!here || !!busy} testid="room-no-notes">See patient without notes</SecondaryButton>
          </>
        )}
      </div>
    </Screen>
  );
}
