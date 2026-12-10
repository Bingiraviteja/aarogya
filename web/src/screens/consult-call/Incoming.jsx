// Incoming (wireframe Incoming.dc.html): the doctor is calling. Used as a route (/c/:cid/incoming) and as the
// global full-screen overlay (IncomingOverlay). Answer → /answer → InCall; Decline → /decline → Missed.
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { consultLink } from '../../links.js';
import { C, FONT, SHADOW, Icon, Logo, DoctorPhoto } from '../../ui/index.js';
import { CallStyles, Dots, Verified, useConsult, Gate, lowerFirst, useRingtone } from './parts.jsx';

export function IncomingView({ consult, onDone, overlay = false }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const doctor = consult.doctor || {};
  const ringing = consult.status === 'ringing';
  useRingtone(ringing && !busy);

  const act = async (what) => {
    if (busy) return;
    setBusy(what);
    setError(null);
    try {
      await api.post(`/api/consults/${consult.id}/${what}`);
      onDone?.();
      navigate(what === 'answer' ? `/c/${consult.id}/call` : `/c/${consult.id}/missed`, { replace: !overlay });
    } catch (e) {
      setBusy(null);
      // The call ended meanwhile (30 s timeout, doctor hung up): go where the consult is now.
      if (e.status === 409) {
        onDone?.();
        try {
          const now = await api.get(`/api/consults/${consult.id}`);
          navigate(consultLink(now), { replace: true });
        } catch { navigate(`/c/${consult.id}/missed`, { replace: true }); }
        return;
      }
      setError(e.message);
    }
  };

  const wrap = overlay
    ? { position: 'fixed', inset: 0, zIndex: 1000, overflowY: 'auto', background: C.tint }
    : { minHeight: '100dvh', background: C.tint };

  return (
    <div data-testid={overlay ? 'incoming-overlay' : 'incoming-screen'} role={overlay ? 'dialog' : undefined} aria-label={overlay ? `${doctor.name} is calling` : undefined} style={wrap}>
      <CallStyles />
      <div style={{
        maxWidth: 480, margin: '0 auto', minHeight: '100dvh', boxSizing: 'border-box', fontFamily: FONT, color: C.text,
        padding: 'calc(32px + env(safe-area-inset-top)) 24px calc(32px + env(safe-area-inset-bottom))',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Logo size={28} />
          <div style={{ fontSize: 16, fontWeight: 600, color: C.dark }}>Aarogya call</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, marginTop: 16, textAlign: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, fontWeight: 600, color: C.dark }}>
            {ringing ? <>Incoming call<Dots /></> : 'Call ended'}
          </div>
          <h1 style={{ margin: 0, fontSize: 30, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{doctor.name}</h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 16, color: C.muted }}>
            {doctor.specialty}
            <Verified />
          </div>
        </div>
        <div style={{ flexGrow: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ position: 'relative', width: 310, height: 310, maxWidth: '80vw', maxHeight: '80vw', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {ringing ? <>
              <div className="cc-halo" aria-hidden="true" />
              <div className="cc-halo cc-halo2" aria-hidden="true" />
              <div className="cc-halo cc-halo3" aria-hidden="true" />
            </> : null}
            <DoctorPhoto doctor={doctor} size={220} bg="#FFFFFF" border="5px solid #FFFFFF" shadow={SHADOW.photo} style={{ position: 'relative' }} />
          </div>
        </div>
        {consult.intake?.concern ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderRadius: 24, background: '#FFFFFF', border: `1px solid ${C.border}`, fontSize: 15 }}>
            <Icon name="file" size={18} color={C.green} />
            About your {lowerFirst(consult.intake.concern)}
          </div>
        ) : null}
        {error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText }}>{error}</div> : null}
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', boxSizing: 'border-box', padding: '16px 28px 0' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <button type="button" aria-label="Decline call" data-testid="incoming-decline" onClick={() => act('decline')} disabled={!!busy || !ringing}
              style={{ width: 76, height: 76, borderRadius: 38, border: 0, background: C.danger, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, opacity: busy === 'answer' ? 0.5 : 1 }}>
              <Icon name="end" size={34} color="#FFFFFF" />
            </button>
            <div style={{ fontSize: 15, color: C.muted }}>Decline</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <button type="button" aria-label="Answer call" data-testid="incoming-answer" className={ringing && !busy ? 'cc-answer' : undefined} onClick={() => act('answer')} disabled={!!busy || !ringing}
              style={{ width: 76, height: 76, borderRadius: 38, border: 0, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, opacity: busy === 'decline' ? 0.5 : 1 }}>
              <Icon name="phone" size={34} color="#FFFFFF" />
            </button>
            <div style={{ fontSize: 15, fontWeight: 600, color: C.dark }}>Answer</div>
          </div>
        </div>
        <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Aarogya joins and records this call, with your consent.</div>
      </div>
    </div>
  );
}

export default function Incoming() {
  const { cid } = useParams();
  const navigate = useNavigate();
  const res = useConsult(cid);
  const c = res.data;
  // Not ringing any more (missed by timeout, answered on another tab…): follow the consult.
  useEffect(() => {
    if (c && c.status !== 'ringing') navigate(consultLink(c), { replace: true });
  }, [c, navigate]);
  return <Gate res={res}>{(consult) => <IncomingView consult={consult} />}</Gate>;
}
