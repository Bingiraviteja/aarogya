// Reception (/desk): scan the patient's QR (camera, BarcodeDetector or jsQR) or type the code → patient card →
// "Check in and tell the doctor" (doctor + patient are told live). Today's list for the hospital's doctor, live.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Screen, Logo, PrimaryButton, ErrorBox, DoneMark, Icon, Spinner, Loading, C, SHADOW, inputStyle } from '../../ui/index.js';
import { api, useResource, useLive } from '../../api.js';

const LIVE = ['visit.checked_in', 'visit.confirmed', 'visit.turn', 'consult.updated'];

/** Pull an "AR-2048" code out of whatever the QR holds (the bare code or a link containing it). */
export function codeFrom(text) {
  const m = /AR[-\s]?(\d{4})/i.exec(String(text || ''));
  if (m) return `AR-${m[1]}`;
  const d = /^\s*(\d{4})\s*$/.exec(String(text || ''));
  return d ? `AR-${d[1]}` : null;
}

/** Camera QR scanner. Calls onCode(code) once, then stops. */
function Scanner({ onCode, onClose }) {
  const video = useRef(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    let stream = null;
    let timer = null;
    let stopped = false;
    let detector = null;
    let jsQR = null;
    const canvas = document.createElement('canvas');
    const ctx2d = canvas.getContext('2d', { willReadFrequently: true });
    const found = (raw) => {
      const code = codeFrom(raw);
      if (code && !stopped) {
        stopped = true;
        onCode(code);
      }
    };
    const tick = async () => {
      if (stopped) return;
      const v = video.current;
      if (v && v.readyState >= 2 && v.videoWidth) {
        try {
          if (detector) {
            const codes = await detector.detect(v);
            if (codes[0]) found(codes[0].rawValue);
          } else if (jsQR) {
            const w = Math.min(640, v.videoWidth);
            const h = Math.round((v.videoHeight / v.videoWidth) * w);
            canvas.width = w;
            canvas.height = h;
            ctx2d.drawImage(v, 0, 0, w, h);
            const img = ctx2d.getImageData(0, 0, w, h);
            const r = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
            if (r?.data) found(r.data);
          }
        } catch { /* keep trying */ }
      }
      if (!stopped) timer = setTimeout(tick, 250);
    };
    (async () => {
      try {
        if ('BarcodeDetector' in window) {
          try {
            const formats = await window.BarcodeDetector.getSupportedFormats?.();
            if (!formats || formats.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
          } catch { detector = null; }
        }
        if (!detector) jsQR = (await import('jsqr')).default;
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        if (video.current) {
          video.current.srcObject = stream;
          await video.current.play().catch(() => {});
        }
        tick();
      } catch (e) {
        setErr(e?.name === 'NotAllowedError' ? 'The camera was not allowed. Type the code instead.' : 'Could not open the camera. Type the code instead.');
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);
  return (
    <div data-testid="reception-scanner" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12, borderRadius: 14, background: C.white, border: `1px solid ${C.border}` }}>
      {err ? <div role="alert" style={{ fontSize: 14, color: C.dangerText }}>{err}</div> : (
        <div style={{ position: 'relative', width: '100%', aspectRatio: '4 / 3', borderRadius: 10, overflow: 'hidden', background: C.text }}>
          <video ref={video} playsInline muted aria-label="Camera" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          <div aria-hidden="true" style={{ position: 'absolute', inset: '18%', border: `3px solid ${C.light}`, borderRadius: 12 }} />
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div style={{ fontSize: 14, color: C.muted }}>{err ? '' : 'Point the camera at the QR on the patient’s phone.'}</div>
        <button type="button" onClick={onClose} data-testid="reception-scan-close"
          style={{ height: 44, padding: '0 14px', borderRadius: 12, border: `1px solid ${C.border}`, background: C.white, fontFamily: 'inherit', fontSize: 15, fontWeight: 600, color: C.muted, cursor: 'pointer', flexShrink: 0 }}>
          Close
        </button>
      </div>
    </div>
  );
}

export default function Reception() {
  const today = useResource('/api/desk/today', { live: LIVE });
  const [scanning, setScanning] = useState(false);
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState(null);
  const [how, setHow] = useState(null); // 'scan' | 'typed' | 'list'
  const [visit, setVisit] = useState(null);
  const [lookErr, setLookErr] = useState(null);
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checkErr, setCheckErr] = useState(null);

  const lookup = useCallback(async (c, via) => {
    const k = codeFrom(c);
    setLookErr(null);
    setCheckErr(null);
    if (!k) { setLookErr(new Error('Codes look like AR-2048.')); return; }
    setCode(k);
    setHow(via);
    setLooking(true);
    try {
      setVisit(await api.get(`/api/desk/lookup?code=${encodeURIComponent(k)}`));
    } catch (e) {
      setVisit(null);
      setLookErr(e);
    } finally {
      setLooking(false);
    }
  }, []);

  // Keep the open card live too.
  useLive(LIVE, (ev) => {
    if (visit && (!ev.consultId || ev.consultId === visit.id) && code) {
      api.get(`/api/desk/lookup?code=${encodeURIComponent(code)}`).then(setVisit).catch(() => {});
    }
  });

  const onScanned = useCallback((c) => { setScanning(false); setTyped(c); lookup(c, 'scan'); }, [lookup]);

  const checkIn = async () => {
    setBusy(true);
    setCheckErr(null);
    try {
      setVisit(await api.post('/api/desk/checkin', { code }));
      today.refetch();
    } catch (e) {
      setCheckErr(e);
    } finally {
      setBusy(false);
    }
  };

  const hospital = today.data?.hospital;
  const doctor = today.data?.doctor;
  const p = visit?.patient;
  const st = visit?.status;
  const isIn = ['checked_in', 'turn', 'in_room'].includes(st);
  const notIn = ['booked', 'pending'].includes(st);
  const room = visit?.room || visit?.hospital?.room || hospital?.room;
  const concern = [visit?.intake?.concern, visit?.intake?.since].filter(Boolean).join(', ');

  let scanTitle = 'Scan the patient’s QR code';
  if (code && how === 'scan') scanTitle = `Scanned code ${code}`;
  else if (code) scanTitle = `Code ${code}`;

  return (
    <Screen bg={C.tint} gap={14} testid="screen-reception">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Logo size={32} label="Aarogya logo" />
        <div style={{ fontSize: 15, fontWeight: 600, color: C.dark }}>Reception desk · {hospital?.name || 'Hospital'}</div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 16px', borderRadius: 14, background: C.white, border: `1px solid ${C.border}` }}>
        <button type="button" data-testid="reception-scan" onClick={() => setScanning((s) => !s)} aria-expanded={scanning}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 0, minHeight: 48, border: 0, background: 'transparent', fontFamily: 'inherit', textAlign: 'left', color: C.text, cursor: 'pointer' }}>
          <Icon name="scan" size={26} color={C.green} />
          <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span data-testid="reception-scan-title" style={{ fontSize: 16, fontWeight: 600 }}>{scanTitle}</span>
            <span style={{ fontSize: 14, color: C.muted }}>Or type the code the patient says</span>
          </span>
        </button>
        <form onSubmit={(e) => { e.preventDefault(); lookup(typed, 'typed'); }} style={{ display: 'flex', gap: 8 }}>
          <label htmlFor="desk-code" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Check-in code</label>
          <input id="desk-code" data-testid="reception-code" value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} placeholder="AR-2048" autoCapitalize="characters"
            autoComplete="off" inputMode="text" style={{ ...inputStyle, height: 48, flexGrow: 1, minWidth: 0, letterSpacing: '0.06em' }} />
          <button type="submit" data-testid="reception-find" disabled={looking}
            style={{ height: 48, padding: '0 18px', borderRadius: 12, border: `1px solid ${C.green}`, background: C.tint, color: C.dark, fontFamily: 'inherit', fontSize: 16, fontWeight: 600, cursor: 'pointer', flexShrink: 0 }}>
            {looking ? <Spinner size={18} /> : 'Find'}
          </button>
        </form>
      </div>

      {scanning ? <Scanner onCode={onScanned} onClose={() => setScanning(false)} /> : null}
      {lookErr ? <div role="alert" data-testid="reception-error" style={{ fontSize: 15, color: C.dangerText, padding: '0 4px' }}>{lookErr.message}</div> : null}

      {visit ? (
        <div data-testid="reception-card" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white, boxShadow: SHADOW.bar }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span role="img" aria-label={p?.name} style={{ width: 48, height: 48, borderRadius: 24, background: C.dark, color: C.white, fontSize: 20, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              {(p?.name || '?')[0].toUpperCase()}
            </span>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ fontSize: 19, fontWeight: 600 }}>{p?.name}{p?.age ? `, ${p.age}` : ''}</div>
              <div style={{ fontSize: 14, color: C.muted }}>Booked through Aarogya</div>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr', gap: '6px 12px', fontSize: 15, lineHeight: 1.5 }}>
            <div style={{ color: C.muted }}>Doctor</div><div>{visit.doctor?.name || doctor?.name || '—'}</div>
            <div style={{ color: C.muted }}>Slot</div><div>{visit.slotLabel || '—'}</div>
            <div style={{ color: C.muted }}>Fee</div><div>{visit.feeLabel}</div>
            <div style={{ color: C.muted }}>Concern</div><div>{concern || '—'}</div>
          </div>
          {notIn ? (
            <PrimaryButton onClick={checkIn} loading={busy} testid="reception-checkin">Check in and tell the doctor</PrimaryButton>
          ) : isIn ? (
            <div role="status" data-testid="reception-checked" style={{ height: 56, borderRadius: 12, background: C.tint2, color: C.dark, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 17, fontWeight: 600 }}>
              <DoneMark size={22} />Checked in · send to Room {room}
            </div>
          ) : (
            <div role="status" data-testid="reception-other" style={{ minHeight: 56, borderRadius: 12, background: st === 'cancelled' ? C.dangerTint : C.tint, color: st === 'cancelled' ? C.dangerText : C.muted, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, fontWeight: 600, textAlign: 'center', padding: '0 12px' }}>
              {st === 'cancelled' ? 'This booking was cancelled' : 'Visit done'}
            </div>
          )}
          {checkErr ? <ErrorBox error={checkErr} /> : null}
        </div>
      ) : null}

      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>Today for {doctor?.name || 'the doctor'}</h2>
      {today.error && !today.data ? <ErrorBox error={today.error} onRetry={today.refetch} /> : null}
      {!today.data && !today.error ? <Loading label="Loading today’s list…" /> : null}
      <div data-testid="reception-today" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {(today.data?.visits || []).map((v) => {
          const mine = visit && v.id === visit.id;
          return (
            <button key={v.id} type="button" data-testid={`reception-row-${v.code || v.id}`} onClick={() => v.code && lookup(v.code, 'list')}
              style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', minHeight: 48, border: `1px solid ${mine ? C.green : C.border}`, borderRadius: 12, background: C.white,
                fontFamily: 'inherit', textAlign: 'left', color: C.text, cursor: v.code ? 'pointer' : 'default', width: '100%', boxSizing: 'border-box' }}>
              <div style={{ width: 72, fontSize: 15, fontWeight: 600, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{v.time}</div>
              <div style={{ flexGrow: 1, fontSize: 15 }}>{v.name}{v.age ? `, ${v.age}` : ''}</div>
              <div data-testid="reception-row-status" style={{ fontSize: 13, fontWeight: 600, color: mine || v.status === 'checked_in' ? C.dark : C.muted, textAlign: 'right' }}>{v.statusLabel}</div>
            </button>
          );
        })}
        {today.data && !today.data.visits?.length ? <div style={{ fontSize: 15, color: C.muted }}>No bookings yet today.</div> : null}
      </div>
      <div style={{ flexGrow: 1 }} />
      <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>The doctor and the patient are both told the moment you check someone in.</div>
    </Screen>
  );
}
