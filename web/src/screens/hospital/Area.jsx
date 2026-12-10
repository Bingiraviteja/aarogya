// Area (wireframe Area.dc.html): type an area or pincode (live suggestions from /api/geo/search),
// or "Say it" (mic → /api/ai/voice {task:'area'}). Picking one opens Hospital with that place's position.
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api.js';
import { useVoiceInput } from '../../voice/useVoiceInput.js';
import { C, Screen, TopBar, NurseSays, Spacer, PrimaryButton, SecondaryButton, inputStyle, Spinner } from '../../ui/index.js';
import { withQuery } from './common.jsx';

const PIN = (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={C.green} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" />
  </svg>
);
const CHEV = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={C.dark} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path d="M9 6l6 6-6 6" />
  </svg>
);

async function search(q) {
  const r = await api.get(`/api/geo/search?q=${encodeURIComponent(q || '')}`);
  return (r?.results || []).slice(0, 3);
}

export default function Area() {
  const [params] = useSearchParams();
  const cid = params.get('cid');
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const seq = useRef(0);

  const go = (place) => {
    if (!place) return;
    if (Number.isFinite(place.lat) && Number.isFinite(place.lng)) {
      api.put('/api/me', { location: { lat: place.lat, lng: place.lng, label: place.label } }).catch(() => {});
    }
    navigate(withQuery('/visit/hospitals', { cid, lat: place.lat, lng: place.lng, place: place.label }));
  };

  // Suggestions follow what is typed (debounced).
  useEffect(() => {
    const my = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const list = await search(text.trim());
        if (my === seq.current) { setResults(list); setError(null); }
      } catch (e) {
        if (my === seq.current) setError(e.message);
      }
    }, text ? 250 : 0);
    return () => clearTimeout(t);
  }, [text]);

  const showHospitals = async (q = text) => {
    setBusy(true);
    setError(null);
    try {
      const list = q.trim() ? await search(q.trim()) : results || (await search(''));
      if (!list.length) { setError('I could not find that area. Try another name or pincode.'); return; }
      go(list[0]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const voice = useVoiceInput({
    task: 'area',
    onResult: (out) => {
      const said = out?.area || out?.text || '';
      if (!said) return;
      setText(said);
      showHospitals(said);
    },
  });

  const sayLabel = voice.listening ? 'Stop' : voice.thinking ? 'Wait…' : 'Say it';

  return (
    <Screen testid="area">
      <TopBar back={withQuery('/visit/location', { cid })} title="Your area" />
      <NurseSays k="Area.intro" />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="ar-area" style={{ fontSize: 14, color: C.muted }}>Area or pincode</label>
        <input
          id="ar-area" data-testid="area-input" type="text" value={text} autoComplete="off" enterKeyHint="search"
          placeholder="For example, Madhapur or 500081" style={inputStyle}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') showHospitals(); }}
        />
      </div>
      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: C.text }}>Is it one of these?</h2>
      {results === null ? <Spinner /> : null}
      {results && !results.length ? <div style={{ fontSize: 15, color: C.muted }}>No match yet. Keep typing, or try a pincode.</div> : null}
      {(results || []).map((r, i) => (
        <button
          key={`${r.label}-${i}`} type="button" data-testid={`area-pick-${i}`} onClick={() => go(r)}
          style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, boxSizing: 'border-box', padding: '8px 16px', border: `1px solid ${C.border}`,
            borderRadius: 12, background: C.white, fontSize: 16, color: C.text, textAlign: 'left', fontFamily: 'inherit', width: '100%', cursor: 'pointer' }}
        >
          {PIN}<span style={{ flexGrow: 1 }}>{r.label}</span>{CHEV}
        </button>
      ))}
      {error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText }}>{error}</div> : null}
      {voice.error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText }}>I could not hear that. Type your area instead.</div> : null}
      <Spacer />
      <div style={{ display: 'flex', gap: 12 }}>
        <SecondaryButton icon="mic" onClick={voice.toggle} pressed={voice.listening} disabled={voice.thinking} testid="area-say" style={{ flex: 1 }}>
          {sayLabel}
        </SecondaryButton>
        <PrimaryButton size="md" onClick={() => showHospitals()} loading={busy} testid="area-show" style={{ flex: 2 }}>Show hospitals</PrimaryButton>
      </div>
    </Screen>
  );
}
