// Hospital (wireframe Hospital.dc.html): the 3 nearest hospitals with a doctor free (distance from the real
// position when we have one), pick one, "Request visit" → POST /api/visits → VisitPending.
// With the doctor search on (server/find-doctors.js) the same cards show real places from Google Maps for the
// department Aarogya suggested, best rated first, and the doctor's name fills in once the clinics' pages are read.
// Without it (AI off, search failing) the starting hospitals show as before.
import React, { useEffect, useMemo, useState } from 'react';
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

  // Real doctors near them (one search per visit to this screen; each new one is a paid map search).
  const [found, setFound] = useState(null);
  const ready = !!urlPos || !!me.data || !!me.error;
  useEffect(() => {
    if (!ready) return undefined;
    let live = true;
    const q = new URLSearchParams();
    if (cid) q.set('cid', cid);
    if (pos) { q.set('lat', pos.lat); q.set('lng', pos.lng); }
    api.get(`/api/visits/doctors?${q}`).then((r) => {
      if (!live) return;
      setFound(r);
      if (r?.available && r.searchId) {
        api.get(`/api/visits/doctors/${r.searchId}`).then((d) => { if (live && d?.clinics) setFound((f) => (f?.searchId === r.searchId ? { ...f, clinics: d.clinics, read: true } : f)); })
          .catch(() => { if (live) setFound((f) => (f ? { ...f, read: true } : f)); });
      }
    }).catch(() => { if (live) setFound({ available: false }); });
    return () => { live = false; };
  }, [ready, pos?.lat, pos?.lng, cid]); // eslint-disable-line react-hooks/exhaustive-deps
  const real = !!(found?.available && found.clinics?.length);

  const list = useMemo(() => {
    if (!found) return []; // the search answers in about 2 s; nothing flashes before it
    if (real) {
      return found.clinics.slice(0, 5).map((k) => ({
        id: k.placeId, name: k.name, km: k.km, rating: k.rating, ratings: k.ratings, earliestLabel: k.earliestLabel, fee: null,
        doctor: { name: k.doctors?.[0]?.name || (found.read ? 'Doctor at this clinic' : 'Finding the doctor…') }, doctorName: k.doctors?.[0]?.name || null,
      }));
    }
    const all = hospitals.data?.hospitals || [];
    return all
      .map((h) => {
        const km = pos && Number.isFinite(h.lat) ? haversineKm(pos, h) : h.distanceKm;
        return { ...h, km };
      })
      .sort((a, b) => a.km - b.km)
      .slice(0, 3);
  }, [hospitals.data, pos?.lat, pos?.lng, real, found]); // eslint-disable-line react-hooks/exhaustive-deps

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
      const chosen = real ? list.find((x) => x.id === value) : null;
      const c = await api.post('/api/visits', chosen
        ? { consultId, pick: { searchId: found.searchId, placeId: chosen.id, doctorName: chosen.doctorName } }
        : { consultId, hospitalId: value });
      navigate(`/v/${c.id}/pending`, { replace: true }); // the visit is one history entry
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Screen gap={12} testid="hospital">
      <TopBar back={withQuery('/visit/location', { cid })} title="Hospitals near you" sub={real ? `${found.department || 'General Medicine'} · best rated near you` : 'General Medicine · 3 nearest with a doctor free'} />
      {hospitals.error ? <ErrorBox error={hospitals.error} onRetry={hospitals.refetch} /> : null}
      {!found || (hospitals.loading && !hospitals.data) ? <Loading label="Finding hospitals…" /> : null}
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
              <span style={{ fontSize: 16, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{h.fee != null ? rupees(h.fee) : ''}</span>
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
