// Join as a doctor (the demo's doctor sign-in): every doctor, online and hospital, with who is waiting for them.
// Tap one and you are that doctor. Who the doctor is is not checked in this demo; everything after it is real:
// the patient's summary, the consultation, the notes, the prescription and the signing.
import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, auth, useResource } from '../../api.js';
import { C, Screen, Logo, Icon, Loading, ErrorBox, T } from '../../ui/index.js';

const LANGS = ['English', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi', 'Urdu', 'Odia'];

export default function DoctorPick() {
  const navigate = useNavigate();
  const loc = useLocation();
  const { data, error, refetch } = useResource('/api/doctors', { poll: 5000 });
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const me = auth.user('doctor');
  // The doctor's own language, picked here before joining: the brief is written and spoken in it, and it is the
  // doctor's side when Aarogya interprets. Remembered on this phone.
  const [language, setLanguage] = useState(() => { try { return localStorage.getItem('aarogya.doctorLanguage') || me?.briefLanguage || 'English'; } catch { return 'English'; } });
  const pickLanguage = (l) => { setLanguage(l); try { localStorage.setItem('aarogya.doctorLanguage', l); } catch { /* private mode */ } };

  const join = async (d) => {
    setBusy(d.id); setErr(null);
    try {
      const out = await api.post('/api/auth/doctor-join', { doctorId: d.id, language });
      auth.set('doctor', out.token, out.user);
      const from = loc.state?.from;
      navigate(from && from.startsWith('/doctor') && !from.startsWith('/doctor/login') && me?.id === d.id ? from : '/doctor/requests', { replace: true });
    } catch (e) { setErr(e); setBusy(null); }
  };

  const groups = [['online', 'Online consultations'], ['hospital', 'At a hospital']];
  return (
    <Screen testid="doctor-pick">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Logo size={36} />
        <div style={{ fontSize: 18, fontWeight: 600, color: C.dark }}>Aarogya · Doctor's app</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 style={T.h1Big}>Join as a doctor</h1>
        <div style={T.body}>Pick the doctor the patient is waiting for.</div>
      </div>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 14, borderRadius: 14, background: C.tint, fontSize: 15, fontWeight: 600 }}>
        My language
        <select value={language} onChange={(e) => pickLanguage(e.target.value)} data-testid="doctor-pick-language"
          style={{ minHeight: 48, padding: '0 12px', borderRadius: 12, border: `1px solid ${C.input}`, background: C.white, fontFamily: 'inherit', fontSize: 17, color: C.text }}>
          {LANGS.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <span style={{ fontSize: 13, fontWeight: 400, color: C.muted, lineHeight: 1.4 }}>The patient's summary is written and read to you in this language. You can change it later.</span>
      </label>
      {!data && !error ? <Loading /> : null}
      {error && !data ? <ErrorBox error={error} onRetry={refetch} /> : null}
      {err ? <ErrorBox error={err} /> : null}
      {groups.map(([mode, title]) => {
        const list = (data?.doctors || []).filter((d) => (mode === 'online' ? d.mode === 'online' : d.mode !== 'online'));
        if (!list.length) return null;
        return (
          <section key={mode} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={T.h2}>{title}</h2>
            {list.map((d) => (
              <button key={d.id} type="button" onClick={() => join(d)} disabled={!!busy} data-testid={`doctor-pick-${d.id}`}
                style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 76, padding: '12px 14px', borderRadius: 14, textAlign: 'left', fontFamily: 'inherit', color: C.text,
                  border: `1px solid ${d.waiting ? C.green : C.border}`, background: d.waiting ? C.tint : C.white, opacity: busy && busy !== d.id ? 0.6 : 1 }}>
                <span style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 17, fontWeight: 600 }}>{d.name}{me?.id === d.id ? ' · you' : ''}</span>
                  <span style={{ fontSize: 14, color: C.muted }}>{[d.specialty, d.hospital ? `${d.hospital}${d.room ? `, Room ${d.room}` : ''}` : 'calls patients back', (d.languages || []).join(', ')].filter(Boolean).join(' · ')}</span>
                  <span data-testid={`doctor-pick-waiting-${d.id}`} style={{ fontSize: 14, fontWeight: 600, color: d.waiting ? C.dark : C.muted }}>
                    {d.waiting ? `${d.waiting} waiting: ${d.patients.join(', ')}${d.waiting > d.patients.length ? '…' : ''}` : 'No one waiting'}
                  </span>
                </span>
                <Icon name="chevron" size={20} color={C.dark} />
              </button>
            ))}
          </section>
        );
      })}
    </Screen>
  );
}
