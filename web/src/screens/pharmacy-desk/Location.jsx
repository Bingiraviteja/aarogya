// Location (/buy/location?cid=): ask for GPS → create the order → Finding. Deny / type → Address.
import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Screen, TopBar, NurseSays, PermissionPrompt, TextButton, ErrorBox, C } from '../../ui/index.js';
import { api } from '../../api.js';
import { orderLink } from '../../links.js';

/**
 * Where to go once POST /api/orders answered: Finding while the store is being called (and Finding may move on
 * by itself, because the order was seen in `finding`), else the order's own step (the open order came back).
 * replace: the order is one history entry, so Back leaves it instead of replaying it.
 */
export function orderStart(o) {
  if (o.status === 'finding') return [`/o/${o.id}/finding`, { replace: true, state: { sawFinding: true } }];
  return [orderLink(o), { replace: true }];
}

/** The consult this purchase is for: ?cid=, else the latest result on Home. */
export function useBuyConsult() {
  const [params] = useSearchParams();
  const [cid, setCid] = useState(params.get('cid'));
  const [error, setError] = useState(null);
  useEffect(() => {
    const q = params.get('cid');
    if (q) { setCid(q); return; }
    api.get('/api/patient/home').then((h) => {
      if (h?.latestResult?.id) setCid(h.latestResult.id);
      else setError(new Error('Open this from your prescription.'));
    }).catch(setError);
  }, [params]);
  return { cid, error };
}

export default function Location() {
  const navigate = useNavigate();
  const { cid, error: cidError } = useBuyConsult();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const addressPath = `/buy/address?cid=${cid || ''}&back=${encodeURIComponent(`/buy/location?cid=${cid || ''}`)}`;

  const onLocated = async (loc) => {
    if (!cid) return;
    setBusy(true);
    setError(null);
    try {
      const o = await api.post('/api/orders', {
        consultId: cid,
        location: { lat: loc.lat, lng: loc.lng, label: loc.label, area: loc.area, pincode: loc.pincode },
      });
      navigate(...orderStart(o));
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };

  return (
    <Screen testid="screen-location">
      <TopBar back={cid ? `/c/${cid}` : '/'} title="Buy medicines" />
      <NurseSays k="Location.ask" />
      <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, textAlign: 'center' }}>
        <div aria-hidden="true" style={{ width: 120, height: 120, borderRadius: 60, background: C.tint, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke={C.green} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" />
          </svg>
        </div>
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, lineHeight: 1.3, color: C.text }}>Where should we deliver?</h2>
        <div style={{ fontSize: 15, lineHeight: 1.5, color: C.muted, maxWidth: 290 }}>Your location helps me find the nearest medical store. I use it only for this order.</div>
        {busy ? <div role="status" style={{ fontSize: 14, color: C.dark, fontWeight: 600 }}>Finding a store near you…</div> : null}
      </div>
      {cidError || error ? <ErrorBox error={cidError || error} /> : null}
      <PermissionPrompt testid="location" onLocated={onLocated} onDenied={() => navigate(addressPath)} />
      <TextButton to={addressPath} size={15} testid="location-type">Type my address instead</TextButton>
    </Screen>
  );
}
