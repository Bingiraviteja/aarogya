// Address (/buy/address?cid=&back=&oid=): house, landmark, area (typed or said). Saved to the profile.
// Without cid or oid (from Profile) → only saves the address to the profile and goes back.
// Without oid → creates the order (→ Finding). With oid (from Pharmacy "change address") → updates that order.
import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Screen, TopBar, NurseSays, PrimaryButton, ErrorBox, ListeningBars, Spinner, C, inputStyle } from '../../ui/index.js';
import { api } from '../../api.js';
import { learnLanguage } from '../../i18n/index.js';
import { useVoiceInput } from '../../voice/useVoiceInput.js';
import { useBuyConsult, orderStart } from './Location.jsx';

function Field({ id, label, value, onChange, placeholder, testid, invalid }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label htmlFor={id} style={{ fontSize: 14, color: C.muted }}>{label}</label>
      <input id={id} type="text" value={value} placeholder={placeholder} data-testid={testid} aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)} style={{ ...inputStyle, borderColor: invalid ? C.danger : C.input }} />
    </div>
  );
}

export default function Address() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const oid = params.get('oid');
  // Opened from Profile: no purchase, so no prescription is needed.
  const saveOnly = !params.has('cid') && !oid;
  const { cid, error: buyError } = useBuyConsult();
  const cidError = saveOnly ? null : buyError;
  const back = params.get('back') || (oid ? `/o/${oid}/confirm` : `/buy/location?cid=${cid || ''}`);
  const [house, setHouse] = useState('');
  const [landmark, setLandmark] = useState('');
  const [area, setArea] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [missingArea, setMissingArea] = useState(false);

  // Prefill from the order being changed, else from the profile.
  useEffect(() => {
    let alive = true;
    const fill = (a, fallbackArea) => {
      if (!alive || !a) return;
      setHouse((v) => v || a.house || '');
      setLandmark((v) => v || a.landmark || '');
      setArea((v) => v || fallbackArea || a.area || '');
    };
    if (oid) {
      api.get(`/api/orders/${oid}`).then((o) => fill(o.address, o.address?.label)).catch(() => {});
    } else {
      api.get('/api/me').then((r) => {
        const u = r?.user || {};
        const label = u.location?.label;
        const a = u.address || {};
        fill(a, a.area && label && label.toLowerCase().startsWith(a.area.toLowerCase()) ? label : a.area || label);
      }).catch(() => {});
    }
    return () => { alive = false; };
  }, [oid]);

  const voice = useVoiceInput({
    task: 'address',
    onResult: (out) => {
      if (!out) return;
      if (out.text) learnLanguage(out.text);
      if (out.house) setHouse(out.house);
      if (out.landmark) setLandmark(out.landmark);
      if (out.area) setArea(out.area);
    },
  });

  const submit = async () => {
    const a = { house: house.trim(), landmark: landmark.trim(), area: area.trim() };
    if (!a.area) { setMissingArea(true); return; }
    setBusy(true);
    setError(null);
    try {
      const areaOnly = a.area.split(',')[0].trim();
      await api.put('/api/me', { address: { house: a.house, landmark: a.landmark, area: areaOnly } });
      if (saveOnly) {
        navigate(back);
      } else if (oid) {
        await api.put(`/api/orders/${oid}/address`, { ...a, area: areaOnly, label: a.area, fromLocation: false });
        navigate(back, { replace: true });
      } else {
        if (!cid) throw new Error('Open this from your prescription.');
        const o = await api.post('/api/orders', { consultId: cid, address: { ...a, area: areaOnly, label: a.area } });
        navigate(...orderStart(o));
      }
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };

  const listening = voice.listening;
  const thinking = voice.thinking;

  return (
    <Screen testid="screen-address">
      <TopBar back={back} title="Delivery address" />
      <NurseSays k="Address.intro" />
      <Field id="ad-house" label="House or flat number" value={house} onChange={setHouse} placeholder="For example, 2-48, 1st floor" testid="address-house" />
      <Field id="ad-land" label="Street or landmark" value={landmark} onChange={setLandmark} placeholder="For example, near the water tank" testid="address-landmark" />
      <Field id="ad-area" label="Area" value={area} onChange={(v) => { setArea(v); setMissingArea(false); }} placeholder="For example, Madhapur, Hyderabad" testid="address-area" invalid={missingArea} />
      {missingArea ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, marginTop: -8 }}>Tell me your area so I can find a store.</div> : null}
      <button type="button" data-testid="address-mic" onClick={voice.toggle} disabled={thinking} aria-pressed={listening}
        aria-label={listening ? 'Stop and use what I said' : 'Say the full address'}
        style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', minHeight: 48, borderRadius: 12, background: C.tint, border: listening ? `1px solid ${C.green}` : 0,
          fontFamily: 'inherit', textAlign: 'left', color: C.text, cursor: 'pointer', boxSizing: 'border-box', width: '100%' }}>
        {thinking ? <Spinner size={22} /> : (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={C.green} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        )}
        <span style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>
          {listening ? 'Listening… tap again when you finish.' : thinking ? 'Writing down your address…' : voice.result?.text ? `I heard: ${voice.result.text}` : 'Or tap the mic and say the full address.'}
        </span>
        {listening ? <ListeningBars count={5} height={20} /> : null}
      </button>
      {cidError || error ? <ErrorBox error={cidError || error} /> : null}
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Saved for your next order. You can change it in your profile.</div>
        <PrimaryButton onClick={submit} loading={busy} testid="address-submit">{saveOnly ? 'Save address' : 'Deliver here'}</PrimaryButton>
      </div>
    </Screen>
  );
}
