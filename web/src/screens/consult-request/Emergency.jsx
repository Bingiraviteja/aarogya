// Emergency (/emergency): call 108, directions to the nearest ER, call a family member, and the summary is sent to
// the hospital (POST /api/emergency/alert). Wireframe: wireframes/Emergency.dc.html
import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Screen, BackButton, NurseSays, Icon, DoneMark, Spinner, ErrorBox, PrimaryButton, C, inputStyle } from '../../ui/index.js';
import { api, auth, useResource } from '../../api.js';

const lineBtn = {
  height: 52, borderRadius: 12, border: `1px solid ${C.border}`, background: C.white, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  fontSize: 16, fontWeight: 600, textDecoration: 'none', boxSizing: 'border-box', flexShrink: 0, fontFamily: 'inherit', color: C.dark, cursor: 'pointer',
};

function mapsUrl(h, from) {
  if (!h) return 'https://www.google.com/maps/search/?api=1&query=emergency+hospital+near+me';
  const q = new URLSearchParams({ api: '1', destination: `${h.lat},${h.lng}`, travelmode: 'driving' });
  if (from && Number.isFinite(from.lat)) q.set('origin', `${from.lat},${from.lng}`);
  return `https://www.google.com/maps/dir/?${q}`;
}

// One alert per emergency: coming back to this screen (Back, reload) within this time does not send it again.
const SENT_KEY = 'aarogya.emergency.sent';
const RESEND_AFTER = 10 * 60 * 1000;
function sentBefore(uid) {
  try {
    const v = JSON.parse(sessionStorage.getItem(SENT_KEY) || 'null');
    return v && v.uid === uid && Date.now() - v.at < RESEND_AFTER ? v : null;
  } catch { return null; }
}
function rememberSent(uid, hospital) {
  try { sessionStorage.setItem(SENT_KEY, JSON.stringify({ uid, at: Date.now(), hospital: hospital || null })); } catch { /* private mode */ }
}

export default function Emergency() {
  const loc = useLocation();
  const back = loc.state?.back || '/talk';
  const res = useResource('/api/emergency');
  const data = res.data;
  const name = (data?.name || auth.user('patient')?.name || '').split(' ')[0];
  const [family, setFamily] = useState(null);
  const [asking, setAsking] = useState(false);
  const [phone, setPhone] = useState('');
  const [famError, setFamError] = useState(null);
  const [saving, setSaving] = useState(false);
  const uid = auth.user('patient')?.id || null;
  const [alert, setAlert] = useState(() => {
    const before = sentBefore(uid);
    return before ? { state: 'sent', hospital: before.hospital, at: before.at } : { state: 'sending' };
  });
  const sent = useRef(false);

  const fam = family || data?.family || null;

  const sendAlert = async () => {
    setAlert({ state: 'sending' });
    try {
      const out = await api.post('/api/emergency/alert', {});
      rememberSent(uid, out.hospital);
      setAlert({ state: 'sent', hospital: out.hospital, at: Date.now() });
    } catch (e) {
      setAlert({ state: 'error', error: e });
    }
  };

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    if (!sentBefore(uid)) sendAlert();
  }, []);

  const saveFamily = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFamError(null);
    try {
      const out = await api.put('/api/emergency/family', { phone });
      setFamily(out.family);
      setAsking(false);
    } catch (err) {
      setFamError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const h = data?.hospital;

  return (
    <Screen testid="emergency">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <BackButton to={back} />
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, color: C.dangerText }}>Emergency</h1>
      </div>
      <NurseSays k="Emergency.call108" vars={{ name: name || '' }} />
      <a href="tel:108" data-testid="emergency-108"
        style={{ height: 88, borderRadius: 16, background: C.danger, color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, fontSize: 22,
          fontWeight: 600, textDecoration: 'none', flexShrink: 0 }}>
        <Icon name="phone" size={28} color="#FFFFFF" />Call 108 ambulance
      </a>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Icon name="building" size={26} color={C.green} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ fontSize: 13, color: C.muted }}>Nearest emergency room</div>
            <div style={{ fontSize: 17, fontWeight: 600 }} data-testid="emergency-hospital">
              {h ? `${h.name} · ${h.distanceKm} km` : res.error ? 'Could not load' : '…'}
            </div>
          </div>
        </div>
        <a href={mapsUrl(h, data?.location)} target="_blank" rel="noreferrer" data-testid="emergency-maps" style={{ ...lineBtn, borderColor: C.green }}>
          <Icon name="location" size={20} color={C.dark} />Show the way in Google Maps
        </a>
      </div>
      {fam ? (
        <a href={`tel:${fam.phone}`} data-testid="emergency-family" style={lineBtn}>Call my family member</a>
      ) : asking ? (
        <form onSubmit={saveFamily} style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: 0 }} data-testid="emergency-family-form">
          <label htmlFor="em-family" style={{ fontSize: 14, color: C.muted }}>Family member's phone number</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input id="em-family" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10 digit number"
              data-testid="emergency-family-phone" style={{ ...inputStyle, height: 52, flex: 1, minWidth: 0 }} />
            <PrimaryButton type="submit" size="md" loading={saving} testid="emergency-family-save" style={{ padding: '0 16px' }}>Save</PrimaryButton>
          </div>
          {famError ? <div role="alert" style={{ fontSize: 14, color: C.dangerText }}>{famError}</div> : null}
        </form>
      ) : (
        <button type="button" onClick={() => setAsking(true)} data-testid="emergency-family" style={lineBtn}>Call my family member</button>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, background: C.tint }} data-testid={`emergency-alert-${alert.state}`}>
        <Icon name="file" size={22} color={C.green} />
        <div style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>I am sending your summary to the hospital so they are ready.</div>
        {alert.state === 'sending' ? <Spinner size={20} /> : alert.state === 'sent' ? <DoneMark size={22} label="Sent" /> : null}
      </div>
      {alert.state === 'sent' ? (
        <button type="button" onClick={sendAlert} data-testid="emergency-send-again"
          style={{ alignSelf: 'flex-end', minHeight: 44, border: 0, background: 'transparent', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, color: C.dark,
            textDecoration: 'underline', cursor: 'pointer', padding: '0 4px' }}>
          Send again
        </button>
      ) : null}
      {alert.state === 'error' ? <ErrorBox error={alert.error} onRetry={sendAlert} /> : null}
      <div style={{ flexGrow: 1 }} />
      <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Chest pain, trouble breathing, heavy bleeding or fainting: call 108 first.</div>
      <Link to={back} data-testid="emergency-back"
        style={{ height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 600, color: C.dark, textDecoration: 'underline', flexShrink: 0 }}>
        It is not an emergency, go back
      </Link>
    </Screen>
  );
}
