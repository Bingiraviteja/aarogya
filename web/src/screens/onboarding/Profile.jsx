// Profile (/profile): who you are, what is ongoing, your health, your details, sign out.
// Wireframe: wireframes/Profile.dc.html
import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Screen, Spacer, BackButton, Icon, Loading, ErrorBox, C, T } from '../../ui/index.js';
import { useResource, auth } from '../../api.js';
import { langName } from '../../i18n/index.js';
import { clearLangChosen } from './session.js';

const KIND_ICON = { visit: 'building', order: 'cart', call: 'phone' };

function OngoingCard({ item }) {
  return (
    <Link to={item.to} data-testid={`profile-ongoing-${item.kind}`}
      style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4, padding: 12, border: `1px solid ${C.green}`, borderRadius: 14,
        background: C.tint, color: C.text, textDecoration: 'none', boxSizing: 'border-box' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: C.dark }}>
        <Icon name={KIND_ICON[item.kind] || 'clock'} size={16} />{item.top}
      </span>
      <span style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.3 }}>{item.title}</span>
      <span style={{ fontSize: 13, color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.sub}</span>
    </Link>
  );
}

function HealthTile({ to, icon, title, sub, testid }) {
  return (
    <Link to={to} data-testid={testid}
      style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, minHeight: 68, padding: '10px 12px', border: `1px solid ${C.border}`,
        borderRadius: 14, background: C.white, color: C.text, textDecoration: 'none', boxSizing: 'border-box' }}>
      <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 12, background: C.tint2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Icon name={icon} size={20} />
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
        <span style={{ fontSize: 15, fontWeight: 600 }}>{title}</span>
        <span style={{ fontSize: 13, color: C.muted }}>{sub}</span>
      </span>
    </Link>
  );
}

function DetailRow({ to, icon, label, value, first, testid, state }) {
  return (
    <Link to={to} state={state} data-testid={testid}
      style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 52, boxSizing: 'border-box', padding: '0 14px', borderTop: first ? 0 : `1px solid ${C.border}`,
        color: C.text, textDecoration: 'none' }}>
      <Icon name={icon} size={20} color={C.green} />
      <span style={{ flexGrow: 1, fontSize: 15 }}>{label}</span>
      <span style={{ fontSize: 14, color: C.muted, maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</span>
      <Icon name="chevron" size={18} />
    </Link>
  );
}

export default function Profile() {
  const navigate = useNavigate();
  const { data, error, loading, refetch } = useResource('/api/onboarding/profile', {
    live: ['consult.updated', 'order.updated', 'visit.confirmed', 'rx.ready', 'report.added'],
  });

  const signOut = () => {
    auth.signOut('patient');
    clearLangChosen();
    navigate('/start', { replace: true });
  };

  if (!data && loading) return <Screen testid="profile-loading"><Loading /></Screen>;
  if (!data && error) return <Screen testid="profile-error"><ErrorBox error={error} onRetry={refetch} /></Screen>;

  const p = data.patient || {};
  const lang = langName(p.language);
  const meta = [p.age ? `${p.age} years` : null, p.sex].filter(Boolean).join(' · ');
  const ongoing = data.ongoing || [];
  const next = data.nextMedicine;
  const address = p.address?.area || p.address?.house || p.location?.label || '';
  const reportsTo = `/reports/add?${new URLSearchParams({ ...(data.reportConsultId ? { cid: data.reportConsultId } : {}), back: '/profile' })}`;
  const langState = { back: '/profile' };

  return (
    <Screen testid="profile-screen" gap={10}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <BackButton to="/" testid="profile-back" />
        <h1 style={T.h1}>Your profile</h1>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 16, borderRadius: 20, background: C.dark, color: C.white }}>
        <span role="img" aria-label={p.name} style={{ width: 60, height: 60, borderRadius: 30, background: C.white, color: C.dark, fontSize: 26, fontWeight: 600,
          display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{(p.name || '?').trim()[0]?.toUpperCase()}</span>
        <div style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div data-testid="profile-name" style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.3, overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</div>
          <div data-testid="profile-meta" style={{ fontSize: 14, color: C.tint2 }}>{meta}</div>
        </div>
        <Link to="/start" state={langState} data-testid="profile-language-chip"
          style={{ height: 44, minWidth: 44, padding: '0 14px', borderRadius: 22, border: `1px solid ${C.white}`, display: 'flex', alignItems: 'center', gap: 6, fontSize: 13,
            fontWeight: 600, color: C.white, textDecoration: 'none', boxSizing: 'border-box', flexShrink: 0 }}>
          <Icon name="globe" size={16} color={C.white} />{lang}
        </Link>
      </div>

      <h2 style={T.h2}>Ongoing</h2>
      {ongoing.length ? (
        <div style={{ display: 'flex', gap: 10 }}>
          {ongoing.slice(0, 2).map((o) => <OngoingCard key={`${o.kind}${o.id}`} item={o} />)}
        </div>
      ) : null}
      {next ? (
        <Link to={next.to} data-testid="profile-next-medicine"
          style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, boxSizing: 'border-box', padding: '10px 16px', border: `1px solid ${C.border}`,
            background: C.white, borderRadius: 12, color: C.text, textDecoration: 'none' }}>
          <Icon name="bell" size={22} color={C.green} />
          <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 16, fontWeight: 600 }}>Next medicine at {next.label}</span>
            <span style={{ fontSize: 14, color: C.muted }}>{next.items}</span>
          </span>
          <Icon name="chevron" size={20} />
        </Link>
      ) : null}
      {!ongoing.length && !next ? (
        <div data-testid="profile-nothing-ongoing" style={{ fontSize: 14, color: C.muted, padding: '4px 0' }}>Nothing right now. Talk to Aarogya when you need a doctor.</div>
      ) : null}

      <h2 style={T.h2}>Your health</h2>
      <div style={{ display: 'flex', gap: 10 }}>
        <HealthTile to="/history" icon="user" title="Doctors" sub={`${data.doctorsConsulted || 0} consulted`} testid="profile-doctors" />
        <HealthTile to={reportsTo} icon="file" title="Reports" sub={data.reportsCount ? `${data.reportsCount} added` : 'Add one'} testid="profile-reports" />
      </div>

      <h2 style={T.h2}>Your details</h2>
      <div style={{ display: 'flex', flexDirection: 'column', border: `1px solid ${C.border}`, borderRadius: 14, overflow: 'hidden', flexShrink: 0 }}>
        <DetailRow first to="/buy/address?back=/profile" icon="location" label="Delivery address" value={address || 'Add'} testid="profile-address" />
        <DetailRow to="/login?change=1" icon="phone" label="Phone number" value="Change" testid="profile-phone" />
        <DetailRow to="/start" state={langState} icon="globe" label="Language" value={lang} testid="profile-language" />
        {/* The doctor's side of the app on this phone (demo: join as any doctor). The patient stays signed in. */}
        <DetailRow to="/doctor/login" icon="hospital" label="Doctor app" value="Open" testid="profile-doctor-app" />
      </div>
      <Spacer />
      <button type="button" onClick={signOut} data-testid="profile-signout"
        style={{ height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 600, color: C.dark, textDecoration: 'underline',
          border: 0, background: 'transparent', fontFamily: 'inherit', flexShrink: 0 }}>
        Sign out
      </button>
    </Screen>
  );
}
