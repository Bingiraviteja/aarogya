// Room (/doctor/room/:cid): Dr. Anitha's view of the hospital patient who checked in. Hear the nurse's brief,
// facts, past consultations; Start notes → RoomLive (records the room), or see the patient without notes → DocType.
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Screen, Logo, FactsCard, PrimaryButton, SecondaryButton, ErrorBox, Loading, Icon, formatTime, C } from '../../ui/index.js';
import { api, useResource, fileUrl } from '../../api.js';
import { useSay } from '../../voice/say.js';
import { DoctorLanguage } from '../../voice/ClinicInterpret.jsx';
import { langName } from '../../i18n/index.js';

const LIVE = ['consult.updated', 'visit.checked_in', 'visit.turn', 'visit.confirmed'];

function pronoun(sex) {
  const s = String(sex || '').toLowerCase();
  if (s.startsWith('m')) return 'his';
  if (s.startsWith('f')) return 'her';
  return 'their';
}

export default function Room() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, refetch } = useResource(`/api/consults/${cid}`, { live: LIVE });
  const { data: pastRes } = useResource(`/api/doctor/consults/${cid}/past`, { live: ['consult.updated'] });
  // The brief is spoken by Aarogya, in this doctor's language, a quarter faster than speech.
  const say = useSay(`/api/doctor/consults/${cid}/brief-audio?speed=1.25`, { role: 'doctor', fallbackText: c?.intake?.briefText || '' });
  const features = useResource('/api/features').data || {};
  const kaseRes = useResource(`/api/doctor/consults/${cid}/case`);
  const kase = kaseRes.data;
  const brief = { playing: say.playing, preparing: say.preparing, toggle: say.toggle, available: !!c?.intake?.briefText, error: say.error };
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
  const here = ['checked_in', 'turn', 'in_room'].includes(st) || (features.desk === false && ['booked', 'pending'].includes(st)); // no desk: the doctor calls them in
  const over = ['ended', 'drafting', 'sent'].includes(st);
  const header = { booked: features.desk === false ? 'Visit booked · call the patient in' : 'Patient booked · not here yet', pending: features.desk === false ? 'Visit booked · call the patient in' : 'Patient booked · not here yet', checked_in: 'Patient waiting', turn: 'Patient waiting',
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
          <span style={{ fontSize: 17, fontWeight: 600 }}>{brief.preparing ? 'Getting it ready…' : brief.playing ? 'Playing… tap to stop' : `Hear ${pronoun(p.sex)} concern`}</span>
          <span style={{ fontSize: 14, color: C.muted }}>{brief.error || (brief.preparing ? 'About 15 seconds the first time' : 'From their talk with Aarogya, in your language')}</span>
        </span>
      </button>
      <DoctorLanguage onChange={() => { refetch(); kaseRes.refetch(); }} />
      {kase?.brief ? (
        <>
          <div data-testid="room-brief-text" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16 }}>
            <div style={{ fontSize: 16, fontWeight: 600 }}>Brief from Aarogya</div>
            <div style={{ fontSize: 15, lineHeight: 1.6 }}>{kase.brief.text}</div>
            {kase.case?.consultation?.not_covered?.length ? <div style={{ fontSize: 14, lineHeight: 1.5, color: C.muted }}>Aarogya did not ask about: {kase.case.consultation.not_covered.join('; ')}</div> : null}
          </div>
          <details style={{ border: `1px solid ${C.border}`, borderRadius: 14, padding: '0 14px' }}>
            <summary style={{ minHeight: 48, display: 'flex', alignItems: 'center', fontSize: 15, fontWeight: 600, color: C.dark, cursor: 'pointer' }}>Short facts</summary>
            <div style={{ paddingBottom: 14 }}><FactsCard intake={c.intake} title="" /></div>
          </details>
        </>
      ) : <FactsCard intake={c.intake} title="Summary from Aarogya" />}
      {/* The same record the online doctor sees: what Aarogya's memory holds for this patient. */}
      {kase?.case ? (
        <details data-testid="room-record" style={{ border: `1px solid ${C.border}`, borderRadius: 14, padding: '0 14px' }}>
          <summary style={{ minHeight: 52, display: 'flex', alignItems: 'center', fontSize: 16, fontWeight: 600, color: C.dark, cursor: 'pointer' }}>Patient record, from Aarogya's memory</summary>
          {kase.case.open?.length ? <div style={{ fontSize: 14, lineHeight: 1.5, paddingBottom: 8 }}><b>Still open:</b> {kase.case.open.join(' · ')}</div> : null}
          {kase.case.upcoming?.length ? <div style={{ fontSize: 14, lineHeight: 1.5, paddingBottom: 8 }}><b>Coming up:</b> {kase.case.upcoming.join(' · ')}</div> : null}
          <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap', paddingBottom: 14 }}>{String(kase.case.record || '').replace(/^# .*\n/, '').replace(/^## /gm, '\n').replace(/^- /gm, '• ')}</div>
        </details>
      ) : null}
      <Link to={`/doctor/c/${cid}/past`} data-testid="room-past" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, padding: '10px 16px', border: `1px solid ${C.border}`,
        borderRadius: 12, background: C.white, color: C.text, boxSizing: 'border-box', textDecoration: 'none' }}>
        <Icon name="clock" size={22} color={C.green} />
        <span style={{ flexGrow: 1, fontSize: 15, fontWeight: 600 }}>Past consultations ({pastN})</span>
        <Icon name="chevron" size={20} />
      </Link>
      {err ? <ErrorBox error={err} /> : null}
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {over && st === 'ended' && !c.summary?.text ? (
          <PrimaryButton to={`/doctor/room/${cid}/live`} testid="room-finish">Write the notes and prescription</PrimaryButton>
        ) : over ? (
          <PrimaryButton to={`/doctor/room/${cid}/pdf`} testid="room-pdf">Check the prescription</PrimaryButton>
        ) : (
          <>
            <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>
              {here ? 'Tell the patient before you start. Aarogya records the visit and takes notes for you.' : (features.desk === false ? 'The patient has not reached the hospital yet. They show here as waiting when they tap "I have reached".' : 'The reception checks the patient in when they arrive.')}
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
