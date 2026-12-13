// Find nearby (/nearby): real doctors, hospitals, medical stores and labs around the person, from Google Maps,
// best rated first (a rating counts for more the more people gave it). For doctors, the names of who practises at
// the top clinics are filled in a few seconds later. These places cannot be booked from the app: the phone number
// and the map link are the way to reach them. The whole screen is optional: the server only offers it when
// NEARBY=on (GET /api/features).
import React, { useEffect, useState } from 'react';
import { api, useResource } from '../../api.js';
import { getPosition } from '../../ui/PermissionPrompt.jsx';
import { C, Screen, TopBar, Icon, PrimaryButton, T, inputStyle } from '../../ui/index.js';

const KINDS = [['doctor', 'Doctors'], ['hospital', 'Hospitals'], ['pharmacy', 'Medical stores'], ['lab', 'Labs']];

function Chip({ on, onClick, children, testid }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} data-testid={testid}
      style={{ minHeight: 44, padding: '0 16px', borderRadius: 22, border: `1px solid ${on ? C.green : C.border}`, background: on ? C.tint : C.white, color: on ? C.dark : C.muted, fontFamily: 'inherit', fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap' }}>
      {children}
    </button>
  );
}

function Place({ p, extra }) {
  return (
    <div data-testid="nearby-place" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 16, borderRadius: 16, border: `1px solid ${C.border}` }}>
      <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>{p.name}</div>
      <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.4 }}>
        {[p.rating ? `${p.rating} stars (${p.ratings} ratings)` : 'No ratings yet', p.distance, p.open_now === true ? 'Open now' : p.open_now === false ? 'Closed now' : null].filter(Boolean).join(' · ')}
      </div>
      {p.address ? <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.4 }}>{p.address}</div> : null}
      {extra?.doctors?.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '8px 12px', borderRadius: 12, background: C.tint }}>
          {extra.doctors.slice(0, 4).map((d) => (
            <div key={d.name} style={{ fontSize: 14, lineHeight: 1.4 }}>
              <span style={{ fontWeight: 600 }}>{d.name}</span>{[d.qualification, d.experience, d.fee].filter(Boolean).length ? ` · ${[d.qualification, d.experience, d.fee].filter(Boolean).join(' · ')}` : ''}
            </div>
          ))}
          <div style={{ fontSize: 12, color: C.muted }}>From the clinic's pages on the web. Not checked by Aarogya.</div>
        </div>
      ) : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {p.phone ? (
          <a href={`tel:${p.phone.replace(/\s/g, '')}`} style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 14px', borderRadius: 12, background: C.primary, color: C.white, fontWeight: 600, fontSize: 15, textDecoration: 'none' }}>
            <Icon name="phone" size={18} color={C.white} /> Call
          </a>
        ) : null}
        {p.map ? (
          <a href={p.map} target="_blank" rel="noopener noreferrer" style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 14px', borderRadius: 12, border: `1px solid ${C.border}`, color: C.dark, fontWeight: 600, fontSize: 15, textDecoration: 'none' }}>
            <Icon name="map" size={18} color={C.dark} /> Open in Maps
          </a>
        ) : null}
      </div>
    </div>
  );
}

export default function Nearby() {
  const features = useResource('/api/features');
  const [kind, setKind] = useState('doctor');
  const [where, setWhere] = useState(null); // {lat, lng} | {area}
  const [area, setArea] = useState('');
  const [speciality, setSpeciality] = useState('');
  const [state, setState] = useState({ busy: false, error: null, data: null, details: null, gps: null });

  useEffect(() => { document.title = 'Find nearby · Aarogya'; }, []);

  const useGps = async () => {
    setState((s) => ({ ...s, gps: 'asking', error: null }));
    try { const p = await getPosition(); setWhere({ lat: p.lat, lng: p.lng }); setState((s) => ({ ...s, gps: 'ok' })); }
    catch (e) { setState((s) => ({ ...s, gps: null, error: e.code === 1 ? 'Location was not allowed. Type your area below.' : 'Could not find your location. Try again, or type your area.' })); }
  };

  useEffect(() => {
    if (!where) return undefined;
    let alive = true;
    const q = new URLSearchParams({ kind, ...(where.lat != null ? { lat: where.lat, lng: where.lng } : { area: where.area }), ...(kind === 'doctor' && speciality.trim() ? { speciality: speciality.trim() } : {}) });
    setState((s) => ({ ...s, busy: true, error: null, data: null, details: null }));
    api.get(`/api/nearby?${q}`).then((data) => {
      if (!alive) return;
      setState((s) => ({ ...s, busy: false, data }));
      // Who practises there: a slower second read, shown when it arrives.
      if (kind === 'doctor' && data.places?.length) {
        api.get(`/api/nearby?${q}&details=1`).then((d) => { if (alive) setState((s) => ({ ...s, details: d.details || null })); }).catch(() => {});
      }
    }).catch((e) => { if (alive) setState((s) => ({ ...s, busy: false, error: e.message })); });
    return () => { alive = false; };
  }, [kind, where, speciality]); // eslint-disable-line react-hooks/exhaustive-deps

  if (features.data && !features.data.nearby) {
    return (
      <Screen testid="nearby-off">
        <TopBar back="/" title="Find nearby" />
        <div style={{ ...T.body, padding: 16, borderRadius: 16, background: C.tint }}>Finding places nearby is not switched on.</div>
      </Screen>
    );
  }
  const extraFor = (id) => state.details?.places?.find((x) => x.id === id);
  return (
    <Screen testid="nearby-screen">
      <TopBar back="/" title="Find nearby" sub="Best rated first, from Google Maps" />
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
        {KINDS.map(([k, label]) => <Chip key={k} on={kind === k} onClick={() => setKind(k)} testid={`nearby-kind-${k}`}>{label}</Chip>)}
      </div>
      {kind === 'doctor' ? (
        <input value={speciality} onChange={(e) => setSpeciality(e.target.value)} placeholder="Kind of doctor (skin, child, heart…)" aria-label="Kind of doctor" data-testid="nearby-speciality" style={inputStyle} />
      ) : null}
      {!where ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, borderRadius: 16, background: C.tint }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>Where should I look?</div>
          <PrimaryButton onClick={useGps} disabled={state.gps === 'asking'} icon="location" testid="nearby-gps">{state.gps === 'asking' ? 'Finding you…' : 'Near me'}</PrimaryButton>
          <form onSubmit={(e) => { e.preventDefault(); if (area.trim()) setWhere({ area: area.trim() }); }} style={{ display: 'flex', gap: 8 }}>
            <input value={area} onChange={(e) => setArea(e.target.value)} placeholder="Or type your area" aria-label="Your area" data-testid="nearby-area" style={{ ...inputStyle, flexGrow: 1 }} />
            <button type="submit" style={{ minWidth: 72, borderRadius: 12, border: `1px solid ${C.border}`, background: C.white, color: C.dark, fontFamily: 'inherit', fontSize: 15, fontWeight: 600 }}>Look</button>
          </form>
        </div>
      ) : (
        <button type="button" onClick={() => setWhere(null)} style={{ alignSelf: 'flex-start', minHeight: 44, border: 0, background: 'none', color: C.dark, fontFamily: 'inherit', fontSize: 14, fontWeight: 600, padding: 0 }}>
          {where.area ? `Looking in ${where.area}` : 'Looking near you'} · change
        </button>
      )}
      {state.error ? <div role="alert" style={{ color: C.dangerText, fontSize: 14, lineHeight: 1.4 }}>{state.error}</div> : null}
      {state.busy ? <div style={T.body}>Looking…</div> : null}
      {state.data && !state.data.places?.length ? <div style={T.body}>Nothing found there. Try another area.</div> : null}
      {(state.data?.places || []).map((p) => <Place key={p.id} p={p} extra={extraFor(p.id)} />)}
      {state.data?.places?.length ? <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Ratings are Google Maps ratings of the place. You cannot book these from Aarogya; call them or open the map.</div> : null}
    </Screen>
  );
}
