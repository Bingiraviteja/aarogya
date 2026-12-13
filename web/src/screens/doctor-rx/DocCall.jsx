// DocCall (/doctor/c/:cid/call): rings the patient, then a real WebRTC audio call with a timer, speaker / video / mute,
// Summary (patient summary, call keeps going) and End (→ uploads the recording → DocAfter).
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { C, SHADOW, Screen, Icon, ErrorBox, clock } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import { CONSULT_LIVE, CallBrand, Gate, concernLine, who } from './common.jsx';
import { startCall, getCall, finishCall, dropCall, onCallChange, setMuted, setSpeaker } from './callSession.js';
import InterpretBar, { endInterpreter } from '../../voice/InterpretBar.jsx';

const RING_SECONDS = 30;

function Control({ label, sub, icon, onClick, to, pressed, testid, danger }) {
  const s = {
    width: 56, height: 56, borderRadius: 28, border: danger ? 0 : `1px solid ${C.border}`, background: danger ? C.danger : pressed ? C.tint2 : C.tint,
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, boxSizing: 'border-box', textDecoration: 'none', cursor: 'pointer',
    outline: pressed ? `2px solid ${C.green}` : undefined,
  };
  const ico = <Icon name={icon} size={danger ? 26 : 24} color={danger ? C.white : C.dark} />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, width: 58 }}>
      {to ? (
        <Link to={to} aria-label={label} data-testid={testid} style={s}>{ico}</Link>
      ) : (
        <button type="button" aria-label={label} aria-pressed={pressed} onClick={onClick} data-testid={testid} style={s}>{ico}</button>
      )}
      <div style={{ fontSize: 12, color: danger ? C.dangerText : C.muted, fontWeight: danger ? 600 : 400 }}>{sub}</div>
    </div>
  );
}

export default function DocCall() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, loading, refetch } = useResource(`/api/consults/${cid}`, { live: CONSULT_LIVE });
  const [now, setNow] = useState(Date.now());
  const [, force] = useState(0);
  const [ending, setEnding] = useState(false);
  const [actErr, setActErr] = useState(null);
  const [videoNote, setVideoNote] = useState(false);
  const missedSent = useRef(false);

  useEffect(() => onCallChange(() => force((x) => x + 1)), []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const status = c?.status;

  // Follow the server, only for the statuses named here (anything else keeps this screen):
  // answered → start audio + recording; missed/declined → DocNoAnswer; ended → DocAfter; cancelled → the request.
  // Never move on a half-loaded or refetching consult: the stale data keeps showing until the fresh read lands.
  useEffect(() => {
    if (!c || loading || !status) return;
    if (status === 'in_call') startCall({ cid, patientId: c.patientId });
    else if (status === 'missed') { dropCall(cid); navigate(`/doctor/c/${cid}/no-answer`, { replace: true }); }
    else if (['ended', 'drafting', 'sent'].includes(status)) {
      if (getCall(cid)) finishCall(cid);
      navigate(`/doctor/c/${cid}/after`, { replace: true });
    } else if (['cancelled', 'intake', 'requested', 'suggested'].includes(status)) {
      // The patient cancelled, or no call is going: the request screen is where the doctor can act.
      dropCall(cid);
      navigate(`/doctor/c/${cid}`, { replace: true });
    }
  }, [c, loading, status, cid, navigate]);

  // Ring timeout, timed on this phone from the moment this screen first saw "ringing" (never from the server's
  // ringAt: a phone clock that runs fast or slow would end the ring at once or never). The server has its own
  // 60 s safety net that arrives as a status change.
  const ringing = status === 'ringing';
  const ringSeen = useRef(null);
  if (ringing && ringSeen.current === null) ringSeen.current = now;
  if (!ringing && status) ringSeen.current = null;
  const ringSecs = ringing && ringSeen.current !== null ? Math.max(0, Math.floor((now - ringSeen.current) / 1000)) : 0;
  useEffect(() => {
    if (!ringing || missedSent.current || ringSecs < RING_SECONDS) return;
    missedSent.current = true;
    api.post(`/api/doctor/consults/${cid}/no-answer`).then(refetch).catch(() => refetch());
  }, [ringing, ringSecs, cid, refetch]);

  // In-call timer: when this screen saw the answer happen, count from that local moment; when it opened mid-call
  // (reload), use the server's start time, never below zero.
  const callSeen = useRef(null);
  const sawRinging = useRef(false);
  if (ringing) sawRinging.current = true;
  if (status === 'in_call' && callSeen.current === null) {
    const serverStart = c?.call?.startedAt ? new Date(c.call.startedAt).getTime() : null;
    callSeen.current = sawRinging.current || !serverStart ? now : Math.min(now, serverStart);
  }

  if (!c) return <Gate c={c} error={error} refetch={refetch} back={`/doctor/c/${cid}`} bg={C.tint} />;

  const p = c.patient;
  const call = getCall(cid);
  const secs = status === 'in_call' && callSeen.current !== null ? Math.max(0, Math.floor((now - callSeen.current) / 1000)) : 0;
  const conn = call?.conn;

  const end = async () => {
    setEnding(true);
    setActErr(null);
    try {
      const out = await api.post(`/api/doctor/consults/${cid}/end`);
      if (out.status === 'missed') {
        dropCall(cid);
        navigate(`/doctor/c/${cid}/no-answer`, { replace: true });
        return;
      }
      endInterpreter(cid);
      finishCall(cid);
      navigate(`/doctor/c/${cid}/after`, { replace: true });
    } catch (e) {
      setActErr(e);
      setEnding(false);
      refetch();
    }
  };

  return (
    <Screen testid="doccall" bg={C.tint} padTop={32} center gap={16}>
      <CallBrand size={24} gap={8} />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, marginTop: 8, textAlign: 'center' }}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{who(p)}</h1>
        <div style={{ fontSize: 15, color: C.muted }}>{concernLine(c.intake)}</div>
        <div data-testid="doccall-time" aria-live="polite" style={{ fontSize: 18, fontWeight: 600, color: C.dark, fontVariantNumeric: 'tabular-nums', marginTop: 4 }}>
          {ringing ? 'Ringing…' : clock(secs)}
        </div>
      </div>
      <div style={{ flexGrow: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 220 }}>
        <span role="img" aria-label={p?.name || 'Patient'} data-anim={ringing ? '' : undefined}
          style={{ width: 200, height: 200, borderRadius: 100, background: C.dark, border: '5px solid #FFFFFF', boxSizing: 'border-box', color: C.white, fontSize: 88,
            fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: SHADOW.photo, animation: ringing ? 'pulse 1.6s ease-out infinite' : undefined }}>
          {String(p?.name || '?')[0].toUpperCase()}
        </span>
      </div>

      {!ringing ? <InterpretBar c={c} role="doctor" setCallVolume={(v) => getCall(cid)?.rtc?.setVolume?.(v)} /> : null}
      {ringing ? (
        <div data-testid="doccall-ringing" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderRadius: 28, background: C.white, border: `1px solid ${C.border}` }}>
          <Icon name="phone" size={20} color={C.green} />
          <div style={{ fontSize: 15, fontWeight: 600 }}>Calling {p?.name || 'the patient'} on Aarogya</div>
        </div>
      ) : (
        <div data-testid="doccall-notes" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderRadius: 28, background: C.white, border: `1px solid ${C.border}` }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>Aarogya is taking notes</div>
          <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 3, height: 20 }}>
            {[0, 0.15, 0.3, 0.45, 0.6].map((d) => <div key={d} className="bar" style={{ width: 4, height: 20, borderRadius: 2, animationDelay: `${d}s` }} />)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, paddingLeft: 10, borderLeft: `1px solid ${C.border}`, fontSize: 13, fontWeight: 600, color: C.dangerText }}>
            <span className="dr-rec" data-anim="" aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: C.danger, animation: 'drrec 1.4s ease-in-out infinite' }} />
            Recording
          </div>
          <style>{'@keyframes drrec{0%,100%{opacity:1}50%{opacity:.3}}'}</style>
        </div>
      )}
      {conn === 'mic-denied' ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>Allow the microphone so {p?.name || 'the patient'} can hear you.</div> : null}
      {conn === 'failed' ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>The audio could not connect. The call is still recorded on your side.</div> : null}
      {videoNote ? <div role="status" data-testid="doccall-video-note" style={{ fontSize: 14, color: C.muted, textAlign: 'center' }}>Video is not available yet. This call stays audio only.</div> : null}
      {actErr ? <div style={{ width: '100%' }}><ErrorBox error={actErr} /></div> : null}

      <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', boxSizing: 'border-box', padding: 16, borderRadius: 28, background: C.white,
        border: `1px solid ${C.border}`, boxShadow: SHADOW.bar }}>
        <Control label="Speaker" sub="Speaker" icon="speaker" pressed={!!call?.speaker} testid="doccall-speaker" onClick={() => setSpeaker(cid, !call?.speaker)} />
        <Control label="Switch to video" sub="Video" icon="video" pressed={videoNote} testid="doccall-video" onClick={() => setVideoNote((v) => !v)} />
        <Control label={call?.muted ? 'Unmute' : 'Mute'} sub={call?.muted ? 'Muted' : 'Mute'} icon="mute" pressed={!!call?.muted} testid="doccall-mute" onClick={() => setMuted(cid, !call?.muted)} />
        <Control label="Open the patient's summary" sub="Summary" icon="file" to={`/doctor/c/${cid}`} testid="doccall-summary" />
        <Control label={ringing ? 'Stop calling' : 'End call'} sub="End" icon="end" danger testid="doccall-end" onClick={ending ? undefined : end} />
      </div>
    </Screen>
  );
}
