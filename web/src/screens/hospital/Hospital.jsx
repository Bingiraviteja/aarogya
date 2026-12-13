// Hospital (/visit/hospitals): pick the doctor to visit, then "Request visit" → POST /api/visits → VisitPending.
// With the doctor search on (server/find-doctors.js): real doctors near the patient for the department Aarogya
// suggested — clinics from Google Maps ordered by rating (about 2 s), then who practises at each, read from the
// clinics' pages (about 6 s more). Without it (AI off, the search failing): the wireframe's three starting
// hospitals (StartingHospitals below, wireframe Hospital.dc.html).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, useResource } from '../../api.js';
import { C, Screen, TopBar, Spacer, PrimaryButton, SecondaryButton, ChoiceCards, Loading, ErrorBox, Spinner, rupees } from '../../ui/index.js';
import { haversineKm, farLabel, HospitalTile, withQuery } from './common.jsx';

const DONE = (
  <svg width="24" height="24" viewBox="0 0 24 24" role="img" aria-label="Selected" style={{ flexShrink: 0 }}>
    <circle cx="12" cy="12" r="10" fill="#0B9E3A" /><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function StartingHospitals({ department }) {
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
      <TopBar back={withQuery('/visit/location', { cid })} title="Hospitals near you" sub={`${department || 'General Medicine'} · 3 nearest with a doctor free`} />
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

const STAR = <svg width="14" height="14" viewBox="0 0 24 24" fill={C.star} aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" /></svg>;

/** Where to search from: the URL (just located / area typed), else the saved location; else the city. */
function useSearchSpot(params) {
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  const urlPos = params.get('lat') && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng, label: params.get('place') || '' } : null;
  const me = useResource(urlPos ? null : '/api/me');
  const saved = me.data?.user?.location && Number.isFinite(me.data.user.location.lat) ? me.data.user.location : null;
  if (urlPos) return { ready: true, pos: urlPos };
  if (me.loading && !me.data && !me.error) return { ready: false };
  return { ready: true, pos: saved };
}

export default function Hospital() {
  const [params] = useSearchParams();
  const cid = params.get('cid');
  const spot = useSearchSpot(params);
  const [found, setFound] = useState(null); // { available, searchId, clinics, department, departmentReason, speciality }
  const [details, setDetails] = useState('idle'); // idle · reading · done
  const [err, setErr] = useState(null);
  const asked = useRef(null);

  const run = () => {
    if (!spot.ready) return;
    const q = new URLSearchParams();
    if (cid) q.set('cid', cid);
    if (spot.pos) { q.set('lat', spot.pos.lat); q.set('lng', spot.pos.lng); }
    const key = q.toString();
    asked.current = key;
    setFound(null); setErr(null); setDetails('idle');
    api.get(`/api/visits/doctors?${key}`).then((r) => {
      if (asked.current !== key) return;
      setFound(r);
      if (!r?.available || !r.searchId) return;
      setDetails('reading');
      // Who practises at the top clinics: the server is reading their pages; this waits for it.
      api.get(`/api/visits/doctors/${r.searchId}`).then((d) => {
        if (asked.current !== key) return;
        if (d?.clinics) setFound((f) => (f && f.searchId === r.searchId ? { ...f, clinics: d.clinics } : f));
        setDetails('done');
      }).catch(() => setDetails('done'));
    }).catch((e) => { if (asked.current === key) setErr(e); });
  };
  // One search per visit to this screen (each new search is a paid map search).
  useEffect(run, [spot.ready, spot.pos?.lat, spot.pos?.lng, cid]); // eslint-disable-line react-hooks/exhaustive-deps

  if (found && !found.available) return <StartingHospitals department={found.department} />;
  return <DoctorsNearYou cid={cid} found={found} details={details} error={err} retry={run} where={spot.pos?.label} />;
}

/** The listing is the doctor's own practice ("Dr. Shama Reddy Madhapur"): no separate clinic name to show. */
const bare = (x) => String(x || '').toLowerCase().replace(/^dr\.?\s*/, '').replace(/[^a-z]/g, '');
const ownClinic = (c, doc) => !!doc && bare(doc.name).length > 3 && bare(c.name).startsWith(bare(doc.name));

function DoctorsNearYou({ cid, found, details, error, retry, where }) {
  const navigate = useNavigate();
  const clinics = (found?.clinics || []).slice(0, 6);
  const [pick, setPick] = useState(null); // { placeId, doctorName }
  const [busy, setBusy] = useState(false);
  const [reqErr, setReqErr] = useState(null);
  const chosen = pick && clinics.find((c) => c.placeId === pick.placeId) ? pick : clinics[0] ? { placeId: clinics[0].placeId, doctorName: clinics[0].doctors?.[0]?.name || null } : null;
  const chosenClinic = chosen && clinics.find((c) => c.placeId === chosen.placeId);
  const chosenDoctor = chosenClinic?.doctors?.find((d) => d.name === chosen.doctorName) || chosenClinic?.doctors?.[0] || null;
  const department = found?.department || '';
  const kind = department && !/general/i.test(department) ? department : 'General Medicine';

  const request = async () => {
    if (!chosen || !found?.searchId) return;
    setBusy(true);
    setReqErr(null);
    try {
      const c = await api.post('/api/visits', { consultId: cid || undefined, pick: { searchId: found.searchId, placeId: chosen.placeId, doctorName: chosenDoctor?.name || null } });
      navigate(`/v/${c.id}/pending`, { replace: true }); // the visit is one history entry
    } catch (e) {
      setReqErr(e.status === 410 ? 'This list is old. Searching again…' : e.message);
      setBusy(false);
      if (e.status === 410) retry();
    }
  };

  return (
    <Screen gap={12} testid="doctors-near">
      <TopBar back={withQuery('/visit/location', { cid })} title="Doctors near you" sub={`${kind}${where ? ` · near ${where.split(',')[0]}` : ''}`} />
      {found?.departmentReason ? <div style={{ fontSize: 14, lineHeight: 1.5, color: C.muted }}>Aarogya suggests {kind}: {found.departmentReason}</div> : null}
      {error ? <ErrorBox error={error} onRetry={retry} /> : null}
      {!found && !error ? <Loading label={`Looking for ${kind === 'General Medicine' ? 'doctors' : `${kind} doctors`} near you…`} /> : null}
      {found && !clinics.length ? (
        <div data-testid="doctors-none" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16, borderRadius: 14, background: C.tint, fontSize: 15, lineHeight: 1.5 }}>
          No {kind} doctors found near here.
          <SecondaryButton to={withQuery('/visit/area', { cid })} testid="doctors-other-area">Search another area</SecondaryButton>
        </div>
      ) : null}
      {details === 'reading' && clinics.length ? (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: C.muted }}><Spinner size={16} /> Checking which doctors practise at each clinic…</div>
      ) : null}
      <div role="radiogroup" aria-label="Doctors near you" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {clinics.map((c, i) => {
          const on = chosen?.placeId === c.placeId;
          const docs = c.doctors || [];
          const lead = on ? chosenDoctor : docs[0];
          return (
            <div key={c.placeId} data-testid={`doctor-pick-${i}`} style={{ border: `2px solid ${on ? C.green : C.border}`, borderRadius: 16, background: on ? C.tint : C.white, overflow: 'hidden' }}>
              <button type="button" role="radio" aria-checked={on} onClick={() => setPick({ placeId: c.placeId, doctorName: docs[0]?.name || null })}
                style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%', padding: 14, border: 0, background: 'transparent', fontFamily: 'inherit', textAlign: 'left', color: C.text, cursor: 'pointer' }}>
                <span style={{ display: 'flex', alignItems: 'flex-start', gap: 10, width: '100%' }}>
                  <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 17, fontWeight: 600 }}>{lead?.name || (details === 'reading' ? 'Finding the doctor…' : `${kind} doctor`)}</span>
                    {lead && (lead.qualification || lead.experience) ? <span style={{ fontSize: 14, color: C.text }}>{[lead.qualification, lead.experience && `${lead.experience} experience`].filter(Boolean).join(' · ')}</span> : null}
                    <span style={{ fontSize: 14, color: C.muted }}>{ownClinic(c, lead) ? 'Own clinic' : c.name}{c.km != null ? ` · ${farLabel(c.km)}` : ''}</span>
                    {c.address ? <span style={{ fontSize: 13, color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.address}</span> : null}
                  </span>
                  {on ? DONE : null}
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                  {c.rating ? <>{STAR}<span><span style={{ fontWeight: 600 }}>{c.rating}</span> ({Number(c.ratings || 0).toLocaleString('en-IN')} ratings on Google)</span></> : <span style={{ color: C.muted }}>No ratings yet</span>}
                  {c.openNow === true ? <span style={{ color: C.green, fontWeight: 600 }}>· Open now</span> : c.openNow === false ? <span style={{ color: C.muted }}>· Closed now</span> : null}
                </span>
                {on && c.facts?.[0] ? <span style={{ fontSize: 13, lineHeight: 1.45, color: C.muted }}>{c.facts[0]}</span> : null}
              </button>
              {on && docs.length > 1 ? (
                <div role="radiogroup" aria-label={`Doctors at ${c.name}`} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '0 14px 14px' }}>
                  {docs.map((d) => {
                    const me = d.name === chosenDoctor?.name;
                    return (
                      <button key={d.name} type="button" role="radio" aria-checked={me} onClick={() => setPick({ placeId: c.placeId, doctorName: d.name })}
                        style={{ minHeight: 44, padding: '0 14px', borderRadius: 22, border: `1px solid ${me ? C.green : C.border}`, background: me ? C.green : C.white, color: me ? C.white : C.text,
                          fontFamily: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
                        {d.name}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <Spacer />
      {clinics.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {reqErr ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>{reqErr}</div> : null}
          <PrimaryButton onClick={request} loading={busy} disabled={!chosen} testid="doctors-request">
            {chosenDoctor ? `Request visit with ${chosenDoctor.name}` : 'Request visit'}
          </PrimaryButton>
          <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>
            Found on Google Maps, best rated first. Doctor names come from the clinics' own pages. You pay at the clinic.
          </div>
        </div>
      ) : null}
    </Screen>
  );
}
