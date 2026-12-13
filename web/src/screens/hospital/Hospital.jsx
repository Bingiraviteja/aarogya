// Hospital (wireframe Hospital.dc.html): the 3 nearest hospitals with a doctor free (distance from the real
// position when we have one), pick one, "Request visit" → POST /api/visits → VisitPending.
import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, useResource } from '../../api.js';
import { C, Screen, TopBar, Spacer, PrimaryButton, ChoiceCards, Loading, ErrorBox, rupees } from '../../ui/index.js';
import { haversineKm, farLabel, HospitalTile, withQuery } from './common.jsx';

const DONE = (
  <svg width="24" height="24" viewBox="0 0 24 24" role="img" aria-label="Selected" style={{ flexShrink: 0 }}>
    <circle cx="12" cy="12" r="10" fill="#0B9E3A" /><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export default function Hospital() {
  const [params] = useSearchParams();
  const cid = params.get('cid');
  const navigate = useNavigate();
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  const urlPos = params.get('lat') && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;

  const hospitals = useResource('/api/hospitals');
  const me = useResource(urlPos ? null : '/api/me');
  const savedPos = me.data?.user?.location && Number.isFinite(me.data.user.location.lat) ? me.data.user.location : null;
  const pos = urlPos || savedPos;

  const list = useMemo(() => {
    const all = hospitals.data?.hospitals || [];
    return all
      .map((h) => {
        const km = pos && Number.isFinite(h.lat) ? haversineKm(pos, h) : h.distanceKm;
        return { ...h, km };
      })
      .sort((a, b) => a.km - b.km)
      .slice(0, 3);
  }, [hospitals.data, pos?.lat, pos?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const [picked, setPicked] = useState(null);
  const value = picked ?? list[0]?.id;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const request = async () => {
    if (!value) return;
    setBusy(true);
    setError(null);
    try {
      let consultId = cid;
      if (!consultId) {
        const src = await api.get('/api/visits/source');
        consultId = src?.consultId || undefined;
      }
      const c = await api.post('/api/visits', { consultId, hospitalId: value });
      navigate(`/v/${c.id}/pending`, { replace: true }); // the visit is one history entry
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Screen gap={12} testid="hospital">
      <TopBar back={withQuery('/visit/location', { cid })} title="Hospitals near you" sub="General Medicine · 3 nearest with a doctor free" />
      {hospitals.error ? <ErrorBox error={hospitals.error} onRetry={hospitals.refetch} /> : null}
      {hospitals.loading && !hospitals.data ? <Loading label="Finding hospitals…" /> : null}
      <ChoiceCards
        testid="hospital-pick" options={list} value={value} onChange={(id) => setPicked(id)} padding="14px" radius={16} gap={12}
        render={(h, selected) => (
          <>
            <span style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
              <HospitalTile />
              <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontSize: 17, fontWeight: 600 }}>{h.name}</span>
                <span style={{ fontSize: 13, color: C.muted }}>{farLabel(h.km)}</span>
              </span>
              {selected ? DONE : null}
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
              <span style={{ fontWeight: 600 }}>{h.doctor?.name}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill={C.star} aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" /></svg>
              <span>{h.rating} ({Number(h.ratings || 0).toLocaleString('en-IN')} ratings)</span>
            </span>
            <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={C.dark} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                Earliest: {h.earliestLabel}
              </span>
              <span style={{ fontSize: 16, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{rupees(h.fee)}</span>
            </span>
          </>
        )}
      />
      <Spacer />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>{error}</div> : null}
        <PrimaryButton onClick={request} loading={busy} disabled={!value} testid="hospital-request">Request visit</PrimaryButton>
        <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>Booked in your name. You pay the fee at the hospital.</div>
      </div>
    </Screen>
  );
}
