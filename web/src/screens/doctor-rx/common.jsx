// Shared bits for the doctor-rx screens (DocCall … DocPdf / RoomPdf).
import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { C, Icon, Logo, SHADOW, Screen, BackButton, Loading, ErrorBox } from '../../ui/index.js';
import { api } from '../../api.js';
import { recordMic } from '../../call/rtc.js';

export const CONSULT_LIVE = ['consult.updated', 'call.ringing', 'call.answered', 'call.declined', 'call.ended', 'call.missed', 'rx.ready'];

/** "Ravi, 34" */
export function who(p) {
  if (!p) return 'Patient';
  return `${p.name || 'Patient'}${p.age ? `, ${p.age}` : ''}`;
}
export const firstName = (p) => String(p?.name || 'the patient').split(' ')[0];

/** he / she / they forms for the patient. */
export function pron(p) {
  const s = String(p?.sex || '').toLowerCase();
  if (s.startsWith('m')) return { he: 'he', him: 'him' };
  if (s.startsWith('f')) return { he: 'she', him: 'her' };
  return { he: 'they', him: 'them' };
}

/** "Fever and cold for 2 days" */
export function concernLine(intake) {
  const i = intake || {};
  const s = [i.concern, i.since ? `for ${i.since}` : ''].filter(Boolean).join(' ');
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

/** Safe in-app path from ?back= (only our own /doctor paths). */
export function useBack(fallback) {
  const [params] = useSearchParams();
  const b = params.get('back');
  return b && b.startsWith('/doctor') ? b : fallback;
}

/**
 * Leave an edit form (save or cancel) without leaving it in the history, so Back never re-opens a finished form.
 * Opened from a list with state { fromList: true }: step back to that list. Otherwise replace the form with `back`.
 */
export function useLeave(back) {
  const navigate = useNavigate();
  const loc = useLocation();
  return () => {
    const idx = typeof window !== 'undefined' ? window.history.state?.idx : 0;
    if (loc.state?.fromList && idx > 0) navigate(-1);
    else navigate(back, { replace: true });
  };
}

export const isVisit = (c) => c?.type === 'visit';

/** Where "the consult after the call" lives: DocAfter for calls; RoomLive/Room/RoomPdf for visits. */
export function afterPath(c, cid) {
  if (isVisit(c)) {
    if (c.status === 'in_room') return c.notesOn === false ? `/doctor/room/${cid}` : `/doctor/room/${cid}/live`;
    return `/doctor/room/${cid}/pdf`;
  }
  return `/doctor/c/${cid}/after`;
}
export const pdfPath = (c, cid) => (isVisit(c) ? `/doctor/room/${cid}/pdf` : `/doctor/c/${cid}/pdf`);

/** Loading / error wrapper used by every screen while the consult loads. */
export function Gate({ c, error, refetch, back, bg }) {
  if (c) return null;
  return (
    <Screen bg={bg}>
      {back ? <BackButton to={back} /> : null}
      {error ? <ErrorBox error={error} onRetry={refetch} /> : <Loading />}
    </Screen>
  );
}

/** Logo + "Aarogya call · Doctor's app" */
export function CallBrand({ size = 32, gap = 10 }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap }}>
      <Logo size={size} />
      <div style={{ fontSize: 15, fontWeight: 600, color: C.dark }}>Aarogya call · Doctor's app</div>
    </div>
  );
}

/** Dark-green letter circle for the patient. */
export function PatientCircle({ p, size = 48, fontSize, border, shadow }) {
  return (
    <span role="img" aria-label={p?.name || 'Patient'} style={{ width: size, height: size, borderRadius: size / 2, background: C.dark, color: C.white,
      fontSize: fontSize || Math.round(size * 0.42), fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      border, boxSizing: 'border-box', boxShadow: shadow }}>
      {String(p?.name || '?').trim()[0]?.toUpperCase() || '?'}
    </span>
  );
}

/** Back + title + sub (the wireframes' header row). `onBack` (edit forms) leaves without keeping the form in history. */
export function Header({ back, title, sub, testid, onBack }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      {onBack ? (
        <Link to={back} replace aria-label="Back" data-testid={testid} onClick={(e) => { e.preventDefault(); onBack(); }}
          style={{ width: 48, height: 48, borderRadius: 24, border: `1px solid ${C.border}`, background: C.white, display: 'flex', alignItems: 'center',
            justifyContent: 'center', boxSizing: 'border-box', flexShrink: 0, padding: 0, cursor: 'pointer' }}>
          <Icon name="back" />
        </Link>
      ) : <BackButton to={back} testid={testid} />}
      <div style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{title}</h1>
        {sub ? <div data-testid={testid ? `${testid}-sub` : undefined} style={{ fontSize: 13, color: C.muted }}>{sub}</div> : null}
      </div>
    </div>
  );
}

export const textareaStyle = {
  width: '100%', boxSizing: 'border-box', border: `1px solid ${C.input}`, borderRadius: 12, background: C.white, fontFamily: 'inherit',
  color: C.text, padding: '12px 16px', lineHeight: 1.6, fontSize: 15, resize: 'none',
};
export const labelStyle = { fontSize: 14, color: C.muted };
export const noteStyle = { fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' };

/** "Remind me to call Ravi in 3 days" toggle (DocNoRx, DocPdf, RoomPdf). Creates / removes a doctor reminder. */
export function FollowToggle({ c, onChange, days = 3 }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const on = !!c.followUp;
  const name = firstName(c.patient);
  const toggle = async () => {
    setBusy(true);
    setErr(null);
    try {
      const next = await api.post(`/api/doctor/consults/${c.id}/follow-up`, { on: !on, days });
      onChange?.(next);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" aria-pressed={on} onClick={toggle} disabled={busy} data-testid="follow-toggle"
        style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, padding: '8px 14px', border: `1px solid ${C.border}`, borderRadius: 12,
          background: on ? C.tint2 : C.white, fontFamily: 'inherit', fontSize: 15, fontWeight: 600, textAlign: 'left', color: C.dark, flexShrink: 0, opacity: busy ? 0.7 : 1 }}>
        <Icon name="bell" size={20} />
        {on ? `Reminder set: call ${name} in ${days} days` : `Remind me to call ${name} in ${days} days`}
      </button>
      {err ? <div role="alert" style={{ fontSize: 14, color: C.dangerText }}>{err.message}</div> : null}
    </>
  );
}

/** Green "Sent to Ravi" status bar. */
export function SentBar({ name }) {
  return (
    <div role="status" data-testid="sent-status" style={{ height: 56, borderRadius: 12, background: C.tint2, color: C.dark, display: 'flex', alignItems: 'center',
      justifyContent: 'center', gap: 8, fontSize: 18, fontWeight: 600, flexShrink: 0 }}>
      <Icon name="check" size={22} strokeWidth={2.2} />
      Sent to {name}
    </div>
  );
}

/** Plain line on the edit screens once the consult is sent: nothing can be changed any more. */
export function SentLine() {
  return (
    <div role="status" data-testid="sent-line" style={{ fontSize: 15, lineHeight: 1.5, color: C.muted, textAlign: 'center', flexShrink: 0 }}>
      Already sent to the patient
    </div>
  );
}

/** Dark toast at top 84 px (DocPdf "Sent to Ravi"). */
export function SentToast({ show, title, sub, onHide, ms = 4000 }) {
  useEffect(() => {
    if (!show || !onHide) return undefined;
    const t = setTimeout(onHide, ms);
    return () => clearTimeout(t);
  }, [show, onHide, ms]);
  if (!show) return null;
  return (
    <div role="status" data-testid="sent-toast" style={{ position: 'absolute', left: 24, right: 24, top: 84, zIndex: 2, display: 'flex', alignItems: 'center', gap: 12,
      padding: '12px 14px', borderRadius: 14, background: C.text, color: C.white, boxShadow: SHADOW.toast, animation: 'fadeUp .2s ease-out' }}>
      <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10" fill={C.green} /><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
        {sub ? <div style={{ fontSize: 13 }}>{sub}</div> : null}
      </div>
    </div>
  );
}

/**
 * Record the doctor's mic and send it to `url` (multipart `audio`). With no mic the request goes without audio and the
 * server answers with its sample, so the flow always completes.
 * → { state: idle|listening|thinking|done|error, start, stop, error, result }
 */
export function useDoctorVoice(url, { maxMs = 30000, onResult } = {}) {
  const [state, setState] = useState('idle');
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const rec = useRef(null);
  const timer = useRef(null);
  const cb = useRef(onResult);
  cb.current = onResult;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      if (rec.current) rec.current.stop().catch(() => {});
      rec.current = null;
    };
  }, []);

  const send = async (blob) => {
    if (!alive.current) return null;
    setState('thinking');
    try {
      const out = await api.upload(url, { audio: blob || undefined });
      if (!alive.current) return out;
      setResult(out);
      setState('done');
      cb.current?.(out);
      return out;
    } catch (e) {
      if (alive.current) { setError(e); setState('error'); }
      return null;
    }
  };
  const stop = async () => {
    clearTimeout(timer.current);
    const r = rec.current;
    rec.current = null;
    if (!r) return null;
    const blob = await r.stop().catch(() => null);
    return send(blob);
  };
  const start = async () => {
    if (rec.current) return;
    setError(null);
    try {
      rec.current = await recordMic();
      if (!alive.current) { rec.current.stop(); rec.current = null; return; }
      setState('listening');
      timer.current = setTimeout(() => { stop(); }, maxMs);
    } catch {
      send(null);
    }
  };
  return { state, error, result, start, stop, listening: state === 'listening', thinking: state === 'thinking' };
}

/** Round mic with the two expanding waves (DocAfter). */
export function MicWaves({ children }) {
  return (
    <div style={{ position: 'relative', width: 160, height: 160, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <style>{`.dr-ring{position:absolute;left:50%;top:50%;width:96px;height:96px;margin:-48px 0 0 -48px;border-radius:50%;background:${C.green};opacity:0;animation:drwave 2.4s ease-out infinite}
.dr-ring2{animation-delay:1.2s}
@keyframes drwave{0%{transform:scale(1);opacity:.3}100%{transform:scale(1.6);opacity:0}}
.dr-rec{animation:drrec 1.4s ease-in-out infinite}@keyframes drrec{0%,100%{opacity:1}50%{opacity:.3}}
@media (prefers-reduced-motion: reduce){.dr-ring,.dr-rec{animation:none}}`}</style>
      <div className="dr-ring" aria-hidden="true" />
      <div className="dr-ring dr-ring2" aria-hidden="true" />
      {children}
    </div>
  );
}
