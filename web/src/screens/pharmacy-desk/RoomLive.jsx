// RoomLive (/doctor/room/:cid/live): records the room mic with a running timer; every ~30 s the recording so far is
// sent for a live draft (notes + prescription). Edit → DocSummaryEdit / DocRxEdit; End visit → RoomPdf.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Screen, Logo, PrimaryButton, ErrorBox, Loading, clock, medName, rxWhen, C } from '../../ui/index.js';
import { api, useResource } from '../../api.js';
import ClinicInterpret, { endClinicInterpreter } from '../../voice/ClinicInterpret.jsx';
import { recordMic, recorderMime } from '../../call/rtc.js';
import { FlowStyles } from './common.jsx';

const EVERY_MS = 30000;

function bullets(text) {
  return String(text || '').split(/(?<=[.!?])\s+/).map((s) => s.trim().replace(/[.]$/, '')).filter(Boolean);
}

function Box({ title, editTo, editTestid, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>{title}</h2>
        <Link to={editTo} data-testid={editTestid} aria-label={`Edit ${title.toLowerCase()}`}
          style={{ height: 44, minWidth: 44, padding: '0 4px', fontSize: 15, fontWeight: 600, color: C.dark, textDecoration: 'underline', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
          Edit
        </Link>
      </div>
      {children}
    </div>
  );
}

export default function RoomLive() {
  const { cid } = useParams();
  const [params] = useSearchParams();
  const every = Number(params.get('every')) || Number(typeof window !== 'undefined' && window.__AAROGYA_ROOM_NOTES_MS) || EVERY_MS;
  const navigate = useNavigate();
  const { data: c, error, refetch, setData } = useResource(`/api/consults/${cid}`, { live: ['consult.updated'] });
  const [now, setNow] = useState(Date.now());
  const [micState, setMicState] = useState('starting'); // starting | on | off
  const [drafting, setDrafting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [err, setErr] = useState(null);
  const rec = useRef(null);
  const segment = useRef(String(Date.now()));
  const started = useRef(false);
  const ended = useRef(false);
  const alive = useRef(true);

  // Partial upload: the whole recording of this segment so far (a valid file), for a fresh draft.
  const sendPartial = useCallback(async () => {
    const r = rec.current;
    const blob = r && r.chunks.length ? new Blob(r.chunks, { type: r.mime || 'audio/webm' }) : null;
    setDrafting(true);
    try {
      const out = await api.upload(`/api/doctor/room/${cid}/notes`, { audio: blob || undefined, segment: segment.current });
      if (!ended.current) setData(out);
    } catch (e) {
      if (!ended.current) setErr(e);
    } finally {
      setDrafting(false);
    }
  }, [cid, setData]);

  // Start: mark the patient in the room, open the mic.
  useEffect(() => {
    if (!c || started.current) return;
    // Records only while the patient is in the room. Once the visit has ended it never records again: a second
    // recording made after End used to replace the whole visit's recording with a few seconds.
    if (!['checked_in', 'turn', 'in_room'].includes(c.status)) return;
    started.current = true;
    (async () => {
      if (['checked_in', 'turn'].includes(c.status)) {
        try { setData(await api.post(`/api/doctor/consults/${cid}/room-start`, { notes: true })); } catch (e) { setErr(e); }
      }
      try {
        const m = await recordMic({ timeslice: 1000 });
        if (!alive.current) { m.stop(); return; }
        rec.current = { ...m, mime: recorderMime() || 'audio/webm' };
        setMicState('on');
      } catch {
        setMicState('off');
      }
    })();
  }, [c, cid, setData]);

  // Timer + periodic drafts.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (micState === 'starting') return undefined;
    const t = setInterval(sendPartial, every);
    return () => clearInterval(t);
  }, [micState, every, sendPartial]);

  // Leaving (Edit, back): keep what was recorded so far.
  useEffect(() => {
    alive.current = true;
    return () => {
    alive.current = false;
    const r = rec.current;
    rec.current = null;
    if (!r || ended.current) return;
    const seg = segment.current;
    r.stop().then((blob) => {
      if (blob) api.upload(`/api/doctor/room/${cid}/notes`, { audio: blob, segment: seg }, { role: 'doctor' }).catch(() => {});
    });
    };
  }, [cid]);

  const end = async () => {
    setEnding(true);
    setErr(null);
    ended.current = true;
    try {
      const r = rec.current;
      rec.current = null;
      const blob = r ? await r.stop() : null;
      const since = c?.inRoomAt ? Math.round((Date.now() - new Date(c.inRoomAt).getTime()) / 1000) : undefined;
      await endClinicInterpreter(cid); // its lines become the record; the server then skips listening again
      await api.upload(`/api/doctor/room/${cid}/end`, { audio: blob || undefined, segment: segment.current, durationSec: since });
      navigate(`/doctor/room/${cid}/pdf`);
    } catch (e) {
      ended.current = false;
      setErr(e);
      setEnding(false);
    }
  };

  if (!c) return <Screen>{error ? <ErrorBox error={error} onRetry={refetch} /> : <Loading />}</Screen>;
  if (c.status === 'sent') return <Navigate to={`/doctor/room/${cid}/pdf`} replace />;
  if (['booked', 'pending', 'cancelled'].includes(c.status)) return <Navigate to={`/doctor/room/${cid}`} replace />;

  const p = c.patient || {};
  const secs = c.inRoomAt ? (now - new Date(c.inRoomAt).getTime()) / 1000 : 0;
  const notes = bullets(c.summary?.text);
  const items = c.rx?.items || [];
  const back = encodeURIComponent(`/doctor/room/${cid}/live`);
  const over = c.status === 'ended';

  return (
    <Screen gap={14} testid="screen-roomlive">
      <FlowStyles />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Logo size={32} />
        <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{p.name}{p.age ? `, ${p.age}` : ''}</h1>
          <div style={{ fontSize: 13, color: C.muted }}>Doctor's app · Room {c.room || c.hospital?.room || ''}</div>
        </div>
      </div>
      <div data-testid="roomlive-bar" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderRadius: 14, background: C.tint, border: `1px solid ${C.border}` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 600, color: micState === 'off' ? C.muted : C.dangerText }}>
          <span className={micState === 'on' ? 'pd-rec' : undefined} aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, background: micState === 'off' ? C.offline : C.danger }} />
          {micState === 'off' ? 'Mic off' : over ? 'Stopped' : 'Recording'}
        </div>
        <div data-testid="roomlive-time" role="timer" style={{ fontSize: 18, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{clock(secs)}</div>
        <div style={{ flexGrow: 1 }} />
        {micState === 'on' ? (
          <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 3, height: 20 }}>
            {[0, 0.15, 0.3, 0.45, 0.6].map((d) => <div key={d} className="pd-bar" style={{ animationDelay: `${d}s` }} />)}
          </div>
        ) : null}
        <div style={{ fontSize: 14, fontWeight: 600, color: C.dark }}>{drafting ? 'Writing…' : 'Taking notes'}</div>
      </div>
      {!over ? <ClinicInterpret c={c} role="doctor" /> : null}
      {micState === 'off' ? <div role="status" style={{ fontSize: 13, color: C.muted, marginTop: -6 }}>The mic is not allowed on this phone. Notes come from Aarogya's summary; edit them before sending.</div> : null}
      <Box title="Notes so far" editTo={`/doctor/c/${cid}/summary?back=${back}`} editTestid="roomlive-edit-notes">
        {notes.length ? (
          <ul data-testid="roomlive-notes" style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 15, lineHeight: 1.5 }}>
            {notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        ) : (
          <div data-testid="roomlive-notes-empty" style={{ fontSize: 15, lineHeight: 1.5, color: C.muted }}>Listening. The first notes appear in about {Math.round(every / 1000)} seconds.</div>
        )}
      </Box>
      <Box title="Prescription draft" editTo={`/doctor/c/${cid}/rx/${items.length ? 0 : 'new'}?back=${back}`} editTestid="roomlive-edit-rx">
        {items.length ? (
          <div data-testid="roomlive-rx" style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px 12px', fontSize: 15, lineHeight: 1.5 }}>
            {items.map((i, k) => (
              <React.Fragment key={`${i.name}-${k}`}>
                <div>{medName(i)}</div>
                <div style={{ color: C.muted }}>{rxWhen(i)}{i.days ? ` · ${i.days} day${Number(i.days) === 1 ? '' : 's'}` : ''}</div>
              </React.Fragment>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: 15, lineHeight: 1.5, color: C.muted }}>{c.rx?.noMedicines ? 'No medicines.' : 'Medicines you say appear here.'}</div>
        )}
        <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted }}>Written from what you said. Check it before sending.</div>
      </Box>
      {err ? <ErrorBox error={err} /> : null}
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <PrimaryButton onClick={end} loading={ending} testid="roomlive-end">End visit, check the prescription</PrimaryButton>
        <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Nothing is sent to {p.name || 'the patient'} until you approve it.</div>
      </div>
    </Screen>
  );
}
