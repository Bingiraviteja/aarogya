// The location permission card (Location / HLocation) that really asks the browser for GPS.
import React, { useState, useCallback } from 'react';
import { C, SHADOW } from './tokens.js';
import { api } from '../api.js';

/** Ask the browser for the position. Resolves {lat, lng, accuracy}; rejects with a readable message. */
export function getPosition({ timeout = 12000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('This phone cannot share its location.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? 'Location was not allowed.' : 'Could not find your location.')),
      { enableHighAccuracy: true, timeout, maximumAge: 60000 },
    );
  });
}

/** Position + a readable place name from the server (OpenStreetMap, with an offline fallback). */
export async function locate() {
  const pos = await getPosition();
  let place = null;
  try { place = await api.get(`/api/geo/reverse?lat=${pos.lat}&lng=${pos.lng}`); } catch { /* label optional */ }
  return { ...pos, label: place?.label || 'Your location', area: place?.area || '', pincode: place?.pincode || '' };
}

/** Hook: const { request, busy, error } = useLocation(); const loc = await request(); */
export function useLocation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const request = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      return await locate();
    } catch (e) {
      setError(e.message);
      throw e;
    } finally {
      setBusy(false);
    }
  }, []);
  return { request, busy, error };
}

/**
 * <PermissionPrompt onLocated={(loc) => …} onDenied={() => navigate('/buy/address')} testid="location" />
 * "While using the app" / "Only this time" → real navigator.geolocation; "Don't allow" → onDenied.
 * If the browser refuses, onDenied is called too (with the error message).
 */
export function PermissionPrompt({ onLocated, onDenied, title = "Allow Aarogya to access this device's location?", testid = 'location', style }) {
  const { request, busy, error } = useLocation();
  const allow = async (mode) => {
    try {
      const loc = await request();
      onLocated?.({ ...loc, mode });
    } catch (e) {
      onDenied?.(e.message);
    }
  };
  const opt = { height: 52, borderRadius: 26, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, fontWeight: 600,
    color: C.dark, textDecoration: 'none', border: 0, fontFamily: 'inherit', cursor: 'pointer', width: '100%' };
  return (
    <div role="dialog" aria-label="Location permission" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '20px 16px 12px', borderRadius: 24,
      background: C.white, border: `1px solid ${C.border}`, boxShadow: SHADOW.sheet, ...style }}>
      <div style={{ fontSize: 16, fontWeight: 600, textAlign: 'center', lineHeight: 1.4, paddingBottom: 8 }}>{busy ? 'Finding your location…' : title}</div>
      <button type="button" data-testid={`${testid}-allow`} disabled={busy} onClick={() => allow('while-using')} style={{ ...opt, background: C.tint }}>While using the app</button>
      <button type="button" data-testid={`${testid}-once`} disabled={busy} onClick={() => allow('once')} style={{ ...opt, background: 'transparent' }}>Only this time</button>
      <button type="button" data-testid={`${testid}-deny`} disabled={busy} onClick={() => onDenied?.()} style={{ ...opt, background: 'transparent', color: C.muted }}>Don't allow</button>
      {error ? <div role="alert" style={{ fontSize: 13, color: C.dangerText, textAlign: 'center' }}>{error}</div> : null}
    </div>
  );
}

export default PermissionPrompt;
