// Handoff (/c/:cid/doctor): the doctor the nurse picked, after the intake. Wireframe: wireframes/Handoff.dc.html
import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { Screen, TopBar, NurseSays, PrimaryButton, Icon, Avatar, C, SHADOW } from '../../ui/index.js';
import { auth } from '../../api.js';
import { consultLink } from '../../links.js';
import { useConsult, Pending, summaryLine, andList } from './shared.jsx';

function Star({ on }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill={on ? C.star : C.border} aria-hidden="true">
      <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
    </svg>
  );
}

function Stat({ value, label }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, padding: '10px 4px', borderRadius: 12, background: C.tint }}>
      <div style={{ fontSize: 16, fontWeight: 600 }}>{value}</div>
      <div style={{ fontSize: 12, color: C.muted }}>{label}</div>
    </div>
  );
}

export default function Handoff() {
  const { cid } = useParams();
  const res = useConsult(cid);
  // Back goes Home: going back into Talk would start a second talk and a second consultation.
  if (!res.data) return <Pending res={res} title="Your doctor" back="/" />;
  const c = res.data;
  const d = c.doctor || {};
  const name = (c.patient?.name || auth.user('patient')?.name || '').split(' ')[0];
  const line = summaryLine(c.intake);

  return (
    <Screen testid="handoff">
      <TopBar back="/" title="Your doctor" />
      <NurseSays k="Handoff.meet" vars={{ name }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 16, border: `1px solid ${C.border}`, borderRadius: 16, background: C.white, boxShadow: SHADOW.bar }}>
        <div style={{ display: 'flex', gap: 14 }}>
          {d.photo ? (
            <img src={d.photo} alt={`Photo of ${d.name}`} style={{ width: 96, height: 112, borderRadius: 12, objectFit: 'cover', objectPosition: 'center top', background: C.tint, flexShrink: 0 }} />
          ) : (
            <Avatar name={d.name} size={96} style={{ height: 112, borderRadius: 12 }} />
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <h2 style={{ margin: 0, fontSize: 19, fontWeight: 600, lineHeight: 1.3, color: C.text }} data-testid="handoff-doctor">{d.name}</h2>
              {d.verified ? (
                <svg width="18" height="18" viewBox="0 0 24 24" role="img" aria-label="Verified doctor" style={{ flexShrink: 0 }}>
                  <circle cx="12" cy="12" r="10" fill={C.green} /><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : null}
            </div>
            <div style={{ fontSize: 15, fontWeight: 600, color: C.dark }}>{d.specialty}</div>
            <div style={{ fontSize: 14, color: C.muted }}>{d.quals}</div>
            {d.rating ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <div role="img" aria-label={`Rated ${d.rating} out of 5`} style={{ display: 'flex', gap: 2 }}>
                  {[1, 2, 3, 4, 5].map((i) => <Star key={i} on={i <= Math.round(d.rating)} />)}
                </div>
                <div style={{ fontSize: 14, color: C.text }}><span style={{ fontWeight: 600 }}>{d.rating}</span> ({Number(d.ratings || 0).toLocaleString('en-IN')} ratings)</div>
              </div>
            ) : null}
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
          <Stat value={`${d.years} years`} label="Experience" />
          <Stat value={d.patientsSeen} label="Patients seen" />
          <Stat value={`${d.callbackMins} min`} label="Calls back in" />
        </div>
        {d.languages?.length ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: C.text }}>
            <Icon name="chat" size={18} color={C.green} />
            Speaks {andList(d.languages)}
          </div>
        ) : null}
        <PrimaryButton to={c.status === 'intake' || c.status === 'cancelled' ? `/c/${cid}/consent` : consultLink(c)} icon="phone" testid="handoff-request" style={{ gap: 10 }}>Request a callback</PrimaryButton>
        <div style={{ fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>The doctor calls your phone. Aarogya joins and records the call, with your consent.</div>
      </div>
      <Link to={`/c/${cid}/summary`} data-testid="handoff-summary"
        style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, padding: '10px 16px', border: `1px solid ${C.border}`, borderRadius: 12, background: C.white,
          textAlign: 'left', color: C.text, boxSizing: 'border-box', textDecoration: 'none' }}>
        <Icon name="file" size={22} color={C.green} />
        <span style={{ flexGrow: 1, fontSize: 15, lineHeight: 1.4 }}>The doctor gets your summary{line ? `: ${line}` : ''}</span>
        <span style={{ fontSize: 15, fontWeight: 600, color: C.dark, textDecoration: 'underline' }}>View</span>
      </Link>
      <div style={{ flexGrow: 1 }} />
      <Link to={`/visit/location?cid=${cid}`} data-testid="handoff-visit"
        style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, boxSizing: 'border-box', padding: '10px 16px', borderRadius: 12, background: C.tint, color: C.text, textDecoration: 'none' }}>
        <Icon name="building" size={26} color={C.green} />
        <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 14, color: C.muted }}>Want to meet a doctor in person?</span>
          <span style={{ fontSize: 16, fontWeight: 600, color: C.dark }}>Visit a hospital</span>
        </span>
        <Icon name="chevron" size={20} color={C.dark} />
      </Link>
    </Screen>
  );
}
