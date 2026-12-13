// InCall (wireframe InCall.dc.html): the call with the doctor. Real WebRTC audio when a real doctor is on the
// other phone; with the auto-doctor just the screen and the timer. End → /end → Preparing.
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { joinCall, getPatientCall, onPatientCall, setCallMuted, setCallSpeaker, leaveCall } from './patientCall.js';
import { consultLink } from '../../links.js';
import { C, FONT, SHADOW, Icon, Logo, DoctorPhoto, clock } from '../../ui/index.js';
import { CallStyles, useConsult, Gate } from './parts.jsx';
import InterpretBar, { endInterpreter } from '../../voice/InterpretBar.jsx';

function RoundButton({ label, pressed, onClick, children, testid, disabled, icon, iconColor, bg, to, caption, captionStyle }) {
  const s = {
    width: 56, height: 56, borderRadius: 28, border: `1px solid ${C.border}`, background: bg || C.tint, display: 'flex', alignItems: 'center',
    justifyContent: 'center', padding: 0, boxSizing: 'border-box', textDecoration: 'none', cursor: disabled ? 'default' : 'pointer',
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, width: 58 }}>
      {to ? (
        <a href={to} onClick={onClick} aria-label={label} data-testid={testid} style={s}><Icon name={icon} size={24} color={iconColor || C.dark} /></a>
      ) : (
        <button type="button" aria-label={label} aria-pressed={pressed} aria-disabled={disabled || undefined} onClick={onClick} data-testid={testid} style={{ ...s, opacity: disabled ? 0.45 : 1 }}>
          <Icon name={icon} size={24} color={iconColor || C.dark} />
        </button>
      )}
      <div style={{ fontSize: 12, color: C.muted, ...captionStyle }}>{caption}</div>
      {children}
    </div>
  );
}

function InCallView({ c }) {
  const navigate = useNavigate();
  const doctor = c.doctor || {};
  const [now, setNow] = useState(Date.now());
  const live = getPatientCall(c.id);
  const [muted, setMuted] = useState(live ? live.muted : false);
  const [speakerOn, setSpeakerOn] = useState(live ? live.speaker : false);
  const [rtcState, setRtcState] = useState(live ? live.state : null);
  const [note, setNote] = useState(null);
  const [ending, setEnding] = useState(false);

  // Timer from the server's start time, so a refresh keeps counting.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const started = c.call?.startedAt ? new Date(c.call.startedAt).getTime() : now;
  const secs = Math.max(0, Math.floor((now - started) / 1000));

  // Real audio only when a real doctor is driving this call. The audio lives in patientCall.js, so minimising
  // the call or adding a report (this screen unmounts) does not hang up; coming back picks up the same call.
  useEffect(() => {
    let alive = true;
    const off = onPatientCall((s) => {
      if (!alive) return;
      const mine = s && s.cid === c.id ? s : null;
      setRtcState(mine ? mine.state : null);
    });
    // A call a real doctor placed always joins audio. Asking "is the doctor connected this instant" left both
    // phones silent whenever the doctor's connection blinked as the patient answered.
    if (!getPatientCall(c.id) && c.status === 'in_call' && !c.standIn) joinCall({ cid: c.id, doctorId: c.doctorId });
    return () => { alive = false; off(); };
  }, [c.id, c.doctorId, c.status, c.standIn]);

  // The doctor hung up (or the call ended elsewhere): move on.
  useEffect(() => {
    if (c.status !== 'in_call') { endInterpreter(c.id); leaveCall(c.id); }
    if (c.status !== 'in_call' && !ending) navigate(consultLink(c), { replace: true });
  }, [c, ending, navigate]);

  const toggleMute = () => {
    const m = !muted;
    setMuted(m);
    setCallMuted(c.id, m);
  };
  const toggleSpeaker = async () => {
    const on = !speakerOn;
    setSpeakerOn(on);
    await setCallSpeaker(c.id, on);
  };
  const end = async () => {
    if (ending) return;
    setEnding(true);
    try {
      endInterpreter(c.id);
      leaveCall(c.id);
      await api.post(`/api/consults/${c.id}/end`);
    } catch { /* already ended: Preparing shows the real state */ }
    navigate(`/c/${c.id}/preparing`, { replace: true });
  };

  const back = `/c/${c.id}/call`;
  const status = rtcState === 'mic-denied' ? 'Allow the microphone to talk' : rtcState === 'reconnecting' ? 'Reconnecting…' : rtcState === 'failed' ? 'Connection lost' : null;

  return (
    <div data-testid="incall-screen" style={{ minHeight: '100dvh', background: C.tint }}>
      <CallStyles />
      <div style={{
        maxWidth: 480, margin: '0 auto', minHeight: '100dvh', boxSizing: 'border-box', fontFamily: FONT, color: C.text,
        padding: 'calc(32px + env(safe-area-inset-top)) 24px calc(24px + env(safe-area-inset-bottom))',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
          <button type="button" aria-label="Minimise call" data-testid="incall-minimise" onClick={() => navigate('/')}
            style={{ width: 48, height: 48, borderRadius: 24, border: `1px solid ${C.border}`, background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
            <Icon name="chevronDown" size={22} />
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Logo size={24} />
            <div style={{ fontSize: 15, fontWeight: 600, color: C.dark }}>Aarogya call</div>
          </div>
          <div style={{ width: 48, height: 48 }} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, textAlign: 'center' }}>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{doctor.name}</h1>
          <div style={{ fontSize: 15, color: C.muted }}>{doctor.specialty}</div>
          <div data-testid="incall-timer" role="timer" style={{ fontSize: 18, fontWeight: 600, color: C.dark, fontVariantNumeric: 'tabular-nums', marginTop: 4 }}>{clock(secs)}</div>
          {status ? <div role="status" style={{ fontSize: 13, color: C.dangerText }}>{status}</div> : null}
        </div>
        {c.standIn ? (
          <div role="note" data-testid="incall-standin" style={{ fontSize: 14, lineHeight: 1.4, color: C.muted, textAlign: 'center', padding: '10px 14px', borderRadius: 12, background: '#FFFFFF', border: `1px solid ${C.border}` }}>
            Demo call: no doctor is online, so nobody is on this line. End the call to see the result. For a real call, sign in as the doctor on another phone and switch Online.
          </div>
        ) : null}
        <div style={{ flexGrow: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <DoctorPhoto doctor={doctor} size={230} bg="#FFFFFF" border="5px solid #FFFFFF" shadow={SHADOW.photo} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 28, background: '#FFFFFF', border: `1px solid ${C.border}`, maxWidth: '100%', boxSizing: 'border-box' }}>
          <Logo size={26} label="Aarogya" />
          <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap' }}>Aarogya is listening</div>
          <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 3, height: 20 }}>
            {[0, 0.15, 0.3, 0.45, 0.6].map((d) => <div key={d} className="cc-bar" style={{ animationDelay: `${d}s` }} />)}
          </div>
          {c.consent?.record !== false ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, paddingLeft: 8, borderLeft: `1px solid ${C.border}`, fontSize: 13, fontWeight: 600, color: C.dangerText, whiteSpace: 'nowrap' }}>
              <span className="cc-rec" aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: C.danger }} />
              Recording
            </div>
          ) : null}
        </div>
        <InterpretBar c={c} role="patient" setCallVolume={(v) => getPatientCall(c.id)?.rtc?.setVolume?.(v)} />
        {note ? <div role="status" style={{ fontSize: 13, color: C.muted, textAlign: 'center' }}>{note}</div> : null}
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', boxSizing: 'border-box', padding: 16, borderRadius: 28, background: '#FFFFFF', border: `1px solid ${C.border}`, boxShadow: SHADOW.bar }}>
          <RoundButton label="Speaker" pressed={speakerOn} onClick={toggleSpeaker} testid="incall-speaker" icon="speaker"
            bg={speakerOn ? C.dark : C.tint} iconColor={speakerOn ? '#FFFFFF' : C.dark} caption="Speaker" />
          <RoundButton label="Switch to video" disabled onClick={() => setNote('Video calls are coming soon. Audio works now.')} testid="incall-video" icon="video" caption="Video" />
          <RoundButton label={muted ? 'Unmute' : 'Mute'} pressed={muted} onClick={toggleMute} testid="incall-mute" icon="mute"
            bg={muted ? C.dark : C.tint} iconColor={muted ? '#FFFFFF' : C.dark} caption={muted ? 'Unmute' : 'Mute'} />
          <RoundButton label="Send a report to the doctor" testid="incall-report" icon="fileAdd" caption="Report"
            to={`/reports/add?cid=${c.id}&back=${encodeURIComponent(back)}`}
            onClick={(e) => { e.preventDefault(); navigate(`/reports/add?cid=${c.id}&back=${encodeURIComponent(back)}`); }} />
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, width: 58 }}>
            <button type="button" aria-label="End call" data-testid="incall-end" onClick={end} disabled={ending}
              style={{ width: 56, height: 56, borderRadius: 28, border: 0, background: C.danger, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
              <Icon name="end" size={26} color="#FFFFFF" />
            </button>
            <div style={{ fontSize: 12, color: C.dangerText, fontWeight: 600 }}>End</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function InCall() {
  const { cid } = useParams();
  const res = useConsult(cid);
  return <Gate res={res}>{(c) => <InCallView c={c} />}</Gate>;
}
