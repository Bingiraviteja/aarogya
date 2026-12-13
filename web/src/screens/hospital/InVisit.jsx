// InVisit (wireframe InVisit.dc.html): the patient's phone on the table records the room (real MediaRecorder) when
// they agreed (consent.record). "Stop recording" / "Record again" pause and resume it and tell the server.
// "Show a report" → AddReport (recording keeps going). "The visit is over" → upload the recording → POST /over →
// VisitDone (/c/:cid). If the doctor ends the visit from the room app, the recording is uploaded the same way.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, auth } from '../../api.js';
import { recorderMime } from '../../call/rtc.js';
import { consultLink } from '../../links.js';
import { C, SHADOW, Screen, PrimaryButton, SecondaryButton, Logo } from '../../ui/index.js';
import { useVisit, Frame, HospitalStyles, withQuery, consentAnswered } from './common.jsx';
import { useResource } from '../../api.js';
import { startInterpreter } from '../../voice/interpret.js';
import { LangPair, suggestPair } from '../../voice/InterpretBar.jsx';

// In the room, one phone on the table: Aarogya can interpret between the doctor and the patient when they do not
// share a language (the in-clinic set-up; an online call uses a different one, see voice/interpret.js). The app
// offers it only then (or with ?interpret=1, to try it). Each person's own words become the visit's record.
let interp = null; // { cid, it } — outside React, like the recording, so a trip to AddReport does not end it

// One recording per visit, kept outside the component so it survives a trip to AddReport and back.
// What is recorded so far is uploaded every 30 s and when the page is closed or reloaded, so a reload loses at most
// the last few seconds. The endpoint keeps the latest file, so each upload carries the whole recording so far.
let session = null; // { cid, stream, rec, chunks, mime, startedAt, failed, sent, inflight, timer, uploads }

const SAVE_EVERY_MS = 30000;
const KEEPALIVE_MAX = 60000; // browsers cap a request that outlives the page at 64 KB

function recordingUrl(cid) {
  return `/api/visits/${cid}/patient-recording`;
}

function soFar(s) {
  return {
    blob: s.chunks.length ? new Blob(s.chunks, { type: s.mime }) : null,
    durationSec: Math.round((Date.now() - s.startedAt) / 1000),
  };
}

/** Upload the recording so far (skipped when nothing new was recorded since the last upload). */
function saveSoFar(s) {
  if (!s || s.inflight || !s.chunks.length || s.chunks.length === s.sent) return s?.inflight || Promise.resolve();
  const n = s.chunks.length;
  const { blob, durationSec } = soFar(s);
  s.inflight = api.upload(recordingUrl(s.cid), { audio: blob, durationSec, partial: 'true', segment: String(s.startedAt) })
    .then(() => { s.sent = n; s.uploads += 1; })
    .catch(() => { /* next tick tries again */ })
    .finally(() => { s.inflight = null; });
  return s.inflight;
}

/** The page is going away (reload, closed tab): send what we have with a request that outlives the page. */
function saveOnLeave() {
  const s = session;
  if (!s || !s.chunks.length || s.chunks.length === s.sent) return;
  const { blob, durationSec } = soFar(s);
  const fd = new FormData();
  fd.append('audio', blob, `audio.${(s.mime.split('/')[1] || 'webm').split(';')[0]}`);
  fd.append('durationSec', String(durationSec));
  fd.append('partial', 'true');
  fd.append('segment', String(s.startedAt));
  const token = auth.token('patient');
  try {
    fetch(recordingUrl(s.cid), {
      method: 'POST', body: fd, keepalive: blob.size <= KEEPALIVE_MAX,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).catch(() => {});
  } catch { /* best effort */ }
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', saveOnLeave);

async function startSession(cid) {
  if (session && session.cid === cid) {
    if (session.rec && session.rec.state === 'paused') session.rec.resume();
    return session;
  }
  if (session) await finishSession(); // another visit left running: close it
  const s = { cid, stream: null, rec: null, chunks: [], mime: '', startedAt: Date.now(), failed: null, sent: 0, inflight: null, timer: null, uploads: 0 };
  session = s;
  try {
    const mime = recorderMime();
    if (mime === null) throw new Error('This phone cannot record.');
    s.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    // Speech at 24 kbps: small enough to upload again every 30 s, and to send as the page closes (64 KB cap).
    s.rec = new MediaRecorder(s.stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 24000 });
    s.mime = s.rec.mimeType || mime || 'audio/webm';
    s.rec.ondataavailable = (e) => { if (e.data && e.data.size) s.chunks.push(e.data); };
    s.rec.start(1000);
    s.timer = setInterval(() => saveSoFar(s), SAVE_EVERY_MS);
  } catch (e) {
    s.failed = e.message || 'Microphone is not available.';
  }
  return s;
}

function pauseSession(cid) {
  if (session?.cid === cid && session.rec?.state === 'recording') session.rec.pause();
}

/** Stop and return {blob, durationSec} (blob null when nothing was recorded). */
async function finishSession() {
  const s = session;
  session = null;
  if (!s) return { blob: null, durationSec: 0 };
  clearInterval(s.timer);
  const done = async () => {
    s.stream?.getTracks().forEach((t) => t.stop());
    if (s.inflight) await s.inflight; // the final upload must land after any upload so far
    return soFar(s);
  };
  if (!s.rec || s.rec.state === 'inactive') return done();
  await new Promise((resolve) => {
    s.rec.onstop = resolve;
    try { s.rec.stop(); } catch { resolve(); }
  });
  return done();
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
  const features = useResource('/api/features').data || {};
  const [terp, setTerp] = useState(() => (interp?.cid === cid ? { on: true, ready: true } : {}));
  const [caps, setCaps] = useState([]);
  const [pair, setPair] = useState({ doctor: 'English', patient: 'Hindi' });
  const paired = useRef(false);
  useEffect(() => { if (c && !paired.current) { paired.current = true; setPair(suggestPair(c)); } }, [c]);

  const startTerp = () => {
    if (interp) return;
    setCaps([]);
    const it = startInterpreter({
      cid, role: 'patient', setup: 'clinic', doctorLanguage: pair.doctor, patientLanguage: pair.patient,
      onState: (s) => setTerp((t) => ({ ...t, on: !s.ended, ...s })),
      onCaption: (m) => setCaps((list) => {
        const text = String(m.text || '').replace(/<[^>]*>|\{[^}]*\}/g, '').trim();
        if (!text) return list;
        const key = `${m.line_id}:${m.kind}`;
        const row = { key, who: m.kind === 'translation' ? 'Aarogya' : m.speaker === 'doctor' ? 'Doctor' : m.speaker === 'patient' ? 'You' : '', text };
        return [...list.filter((x) => x.key !== key), row].slice(-4);
      }),
      onEnded: () => { interp = null; },
    });
    interp = { cid, it };
    setTerp({ on: true, connecting: true });
  };
  /** End interpreting and give the server a moment to write the record from what was said. */
  const endTerp = () => new Promise((resolve) => {
    if (!interp) return resolve();
    const cur = interp;
    interp = null;
    cur.it.end();
    setTerp({});
    setTimeout(resolve, 1500);
  });

  const upload = useCallback(async () => {
    const { blob, durationSec } = await finishSession();
    if (blob) {
      try { await api.upload(recordingUrl(cid), { audio: blob, durationSec }); } catch { /* the doctor's notes still work */ }
    }
  }, [cid]);

  // First load: follow the consent given on Turn. Only a clear yes records; no answer yet → back to the question.
  useEffect(() => {
    if (!c || recording !== null) return;
    if (c.status === 'in_room' && !consentAnswered(c)) return;
    if (c.status === 'in_room' && c.consent.record === true) {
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
    } else if (c.status === 'turn' || (c.status === 'in_room' && !consentAnswered(c))) {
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
      await endTerp();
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
      {!features.voice ? null : terp.on ? (
        <div data-testid="invisit-interpreting" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 12, borderRadius: 14, background: C.white, border: `1px solid ${C.green}` }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: C.dark }}>
            {terp.error ? terp.error : terp.connecting ? 'Aarogya is getting ready to interpret…' : terp.speaking ? 'Aarogya is speaking' : `Aarogya is interpreting · ${terp.patientLanguage || pair.patient} and ${terp.doctorLanguage || pair.doctor}`}
          </div>
          {caps.map((x) => <div key={x.key} style={{ fontSize: 14, lineHeight: 1.4, color: x.who === 'Aarogya' ? C.dark : C.text }}>{x.who ? <b>{x.who}: </b> : null}{x.text}</div>)}
          <button type="button" data-testid="invisit-interpret-stop" onClick={() => endTerp()} style={{ alignSelf: 'flex-start', minHeight: 44, border: 0, background: 'none', padding: 0, color: C.dangerText, fontFamily: 'inherit', fontSize: 14, fontWeight: 600 }}>Stop interpreting</button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12, borderRadius: 14, background: C.white, border: `1px solid ${C.border}` }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>Doctor and patient speak different languages?</div>
          <LangPair doctor={pair.doctor} patient={pair.patient} onChange={(doctor, patient) => setPair({ doctor, patient })} />
          <SecondaryButton onClick={() => startTerp()} disabled={pair.doctor === pair.patient} testid="invisit-interpret">Ask Aarogya to interpret</SecondaryButton>
        </div>
      )}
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
  window.__aarogyaVisitRecorder = () => (session ? { cid: session.cid, state: session.rec?.state || 'none', chunks: session.chunks.length, failed: session.failed, uploads: session.uploads, bytes: session.chunks.reduce((n, b) => n + b.size, 0) } : null);
  window.__aarogyaVisitSaveNow = () => saveSoFar(session); // e2e: skip the 30 s wait
}
