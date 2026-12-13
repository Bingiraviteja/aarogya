// HLocation (wireframe HLocation.dc.html): ask for the real GPS position to find hospitals near the patient.
// "While using the app" / "Only this time" → navigator.geolocation → Hospital (with lat/lng in the URL).
// "Don't allow", a refused permission, or "Type my area instead" → Area.
import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api.js';
import { C, Screen, TopBar, NurseSays, PermissionPrompt, TextButton } from '../../ui/index.js';
import { withQuery } from './common.jsx';

export default function HLocation() {
  const [params] = useSearchParams();
  const cid = params.get('cid');
  const navigate = useNavigate();
  const back = cid ? `/c/${cid}/summary` : '/';

  const onLocated = (loc) => {
    // Remember it for next time (best effort; the URL carries it for this flow).
    api.put('/api/me', { location: { lat: loc.lat, lng: loc.lng, label: loc.label } }).catch(() => {});
    navigate(withQuery('/visit/hospitals', { cid, lat: loc.lat.toFixed(5), lng: loc.lng.toFixed(5), place: loc.label }));
  };
  const onDenied = () => navigate(withQuery('/visit/area', { cid }));

  return (
    <Screen testid="hlocation">
      <TopBar back={back} title="See a doctor in person" />
      <NurseSays k="HLocation.ask" />
      <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, textAlign: 'center' }}>
        <div aria-hidden="true" style={{ width: 120, height: 120, borderRadius: 60, background: C.tint, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke={C.green} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><path d="M12 7v5M9.5 9.5h5" />
          </svg>
        </div>
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, lineHeight: 1.3, color: C.text }}>Find doctors near you</h2>
        <div style={{ fontSize: 15, lineHeight: 1.5, color: C.muted, maxWidth: 290 }}>I will look for well-rated doctors close to you, for what you told me.</div>
      </div>
      <PermissionPrompt testid="hlocation" onLocated={onLocated} onDenied={onDenied} />
      <TextButton to={withQuery('/visit/area', { cid })} size={15} testid="hlocation-type-area">Type my area instead</TextButton>
    </Screen>
  );
}
