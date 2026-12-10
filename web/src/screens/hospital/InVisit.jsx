// InVisit (wireframe InVisit.dc.html): the patient's phone on the table records the room (real MediaRecorder) when
// they agreed (consent.record). "Stop recording" / "Record again" pause and resume it and tell the server.
// "Show a report" → AddReport (recording keeps going). "The visit is over" → upload the recording → POST /over →
// VisitDone (/c/:cid). If the doctor ends the visit from the room app, the recording is uploaded the same way.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { recorderMime } from '../../call/rtc.js';
import { consultLink } from '../../links.js';
import { C, SHADOW, Screen, PrimaryButton, SecondaryButton, Logo } from '../../ui/index.js';
import { useVisit, Frame, HospitalStyles, withQuery } from './common.jsx';

// One recording per visit, kept outside the component so it survives a trip to AddReport and back.
let session = null; // { cid, stream, rec, chunks, mime, startedAt, failed }

async function startSession(cid) {
  if (session && session.cid === cid) {
    if (session.rec && session.rec.state === 'paused') session.rec.resume();
    return session;
  }
  if (session) await finishSession(); // another visit left running: close it
  const s = { cid, stream: null, rec: null, chunks: [], mime: '', startedAt: Date.now(), failed: null };
  session = s;
  try {
    const mime = recorderMime();
    if (mime === null) throw new Error('This phone cannot record.');
    s.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.rec = new MediaRecorder(s.stream, mime ? { mimeType: mime } : undefined);
    s.mime = s.rec.mimeType || mime || 'audio/webm';
    s.rec.ondataavailable = (e) => { if (e.data && e.data.size) s.chunks.push(e.data); };
    s.rec.start(1000);
  } catch (e) {
    s.failed = e.message || 'Microphone is not available.';
  }
  return s;
}

function pauseSession(cid) {
  if (session?.cid === cid && session.rec?.state === 'recording') session.rec.pause();
}

/** Stop and return {blob, durationSec} (blob null when nothing was recorded). */
function finishSession() {
  const s = session;
  session = null;
  if (!s) return Promise.resolve({ blob: null, durationSec: 0 });
  const durationSec = Math.round((Date.now() - s.startedAt) / 1000);
  const done = () => {
    s.stream?.getTracks().forEach((t) => t.stop());
    return { blob: s.chunks.length ? new Blob(s.chunks, { type: s.mime }) : null, durationSec };
  };
  if (!s.rec || s.rec.state === 'inactive') return Promise.resolve(done());
  return new Promise((resolve) => {
    s.rec.onstop = () => resolve(done());
    try { s.rec.stop(); } catch { resolve(done()); }
  });
}

export default function InVisit() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const { data: c, error, loading, refetch } = useVisit(cid);
  const [recording, setRecording] = useState(null); // null until the consult loads
  const [micError, setMicError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const ending = useRef(false);

  const upload = useCallback(async () => {
    const { blob, durationSec } = await finishSession();
    if (blob) {
      try { await api.upload(`/api/visits/${cid}/patient-recording`, { audio: blob, durationSec }); } catch { /* the doctor's notes still work */ }
    }
  }, [cid]);

  // First load: follow the consent given on Turn.
  useEffect(() => {
    if (!c || recording !== null) return;
    if (c.status === 'in_room' && c.consent?.record) {
      setRecording(true);
      startSession(cid).then((s) => setMicError(s.failed));
    } else {
      setRecording(false);
    }
  }, [c, cid, recording]);

  // The doctor ended the visit from the room app: save what we have and move on.
  useEffect(() => {
    if (!c || ending.current) return;
    if (['ended', 'drafting', 'sent'].includes(c.status)) {
      ending.current = true;
      upload().finally(() => navigate(consultLink(c), { replace: true })); // Preparing until the doctor signs
    } else if (c.status === 'turn') {
      navigate(`/v/${cid}/turn`, { replace: true });
    } else if (['checked_in', 'booked'].includes(c.status)) {
      navigate(c.status === 'booked' ? `/v/${cid}/checkin` : `/v/${cid}/queue`, { replace: true });
    }
  }, [c, cid, navigate, upload]);

  if (!c) return <Frame bg={C.tint} loading={loading} error={error} refetch={refetch} />;

  const on = !!recording;
  const toggle = async () => {
    const next = !on;
    setBusy('toggle');
    setRecording(next);
    if (next) startSession(cid).then((s) => setMicError(s.failed));
    else pauseSession(cid);
    try { await api.post(`/api/visits/${cid}/recording`, { record: next }); } catch { /* local state still right */ }
    setBusy(null);
  };

  const over = async () => {
    if (ending.current) return;
    ending.current = true;
    setBusy('over');
    setErr(null);
    try {
      await upload();
      const after = await api.post(`/api/visits/${cid}/over`);
      navigate(consultLink(after || { id: cid, type: 'visit', status: 'ended' }), { replace: true });
    } catch (e) {
      ending.current = false;
      setErr(e.message);
      setBusy(null);
    }
  };

  return (
    <Screen bg={C.tint} padTop={32} testid="invisit">
      <HospitalStyles />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <Logo size={24} />
        <div style={{ fontSize: 15, fontWeight: 600, color: C.dark }}>Aarogya · in the room</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, marginTop: 8 }}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{c.doctor?.name}</h1>
        <div style={{ fontSize: 15, color: C.muted }}>Room {c.room || c.hospital?.room} · {c.hospital?.name}</div>
      </div>
      <div style={{ flexGrow: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div aria-hidden="true" style={{ width: 200, height: 200, borderRadius: 100, background: C.tint2, border: '5px solid #FFFFFF', boxSizing: 'border-box', display: 'flex',
          alignItems: 'center', justifyContent: 'center', boxShadow: SHADOW.photo }}>
          <svg width="88" height="88" viewBox="0 0 24 24" fill="none" stroke={C.dark} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        </div>
      </div>
      <div data-testid="invisit-status" style={{ alignSelf: 'center', maxWidth: '100%', boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 28, background: C.white, border: `1px solid ${C.border}` }}>
        <div style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap' }}>{on ? 'Aarogya is taking notes' : 'Recording is off'}</div>
        {on ? (
          <>
            <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 3, height: 20 }}>
              {[0, 0.15, 0.3, 0.45, 0.6].map((d) => <div key={d} className="hv-bar" style={{ animationDelay: `${d}s` }} />)}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, paddingLeft: 8, whiteSpace: 'nowrap', borderLeft: `1px solid ${C.border}`, fontSize: 13, fontWeight: 600, color: C.dangerText }}>
              <span className="hv-rec" aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: C.danger }} />Recording
            </div>
          </>
        ) : null}
      </div>
      <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>
        {on && micError ? `${micError} The doctor's app is still taking notes.` : 'Keep the phone on the table. You do not need to touch it.'}
      </div>
      <div style={{ display: 'flex', gap: 12 }}>
        <SecondaryButton onClick={toggle} disabled={busy === 'over'} pressed={on} testid="invisit-toggle" style={{ flex: 1, color: C.dangerText }}>
          {on ? 'Stop recording' : 'Record again'}
        </SecondaryButton>
        <SecondaryButton to={withQuery('/reports/add', { cid, back: `/v/${cid}/room` })} testid="invisit-report" style={{ flex: 1 }}>Show a report</SecondaryButton>
      </div>
      {err ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>{err}</div> : null}
      <PrimaryButton onClick={over} loading={busy === 'over'} testid="invisit-over">The visit is over</PrimaryButton>
    </Screen>
  );
}

// Test hook: lets e2e check the recorder without reaching into React.
if (typeof window !== 'undefined') {
  window.__aarogyaVisitRecorder = () => (session ? { cid: session.cid, state: session.rec?.state || 'none', chunks: session.chunks.length, failed: session.failed } : null);
}
