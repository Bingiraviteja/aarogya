// DocLogin (wireframe DocLogin): phone → code → registration → DocHome. Known doctors skip registration.
import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Screen, Spacer, Logo, PrimaryButton, SecondaryButton, C, T, inputStyle } from '../../ui/index.js';
import { api, auth } from '../../api.js';
import { note } from './common.jsx';

function Field({ id, label, ...p }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label htmlFor={id} style={T.label}>{label}</label>
      <input id={id} style={inputStyle} {...p} />
    </div>
  );
}

function Head({ title, sub }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={T.h1Big}>{title}</h1>
      <div style={T.body}>{sub}</div>
    </div>
  );
}

const col = { flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 16 };

// A form message (validation or server reply), shown like the patient Login: one plain line, no crash heading.
function FormError({ error }) {
  return <div role="alert" data-testid="doclogin-error" style={{ fontSize: 14, color: C.dangerText }}>{(error && error.message) || String(error || '')}</div>;
}

export default function DocLogin() {
  const navigate = useNavigate();
  const loc = useLocation();
  const [step, setStep] = useState(1);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [demoCode, setDemoCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [resent, setResent] = useState(false);
  const [form, setForm] = useState({ name: '', regNo: '', council: '', specialty: 'General Physician' });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const goHome = () => navigate(loc.state?.from && loc.state.from.startsWith('/doctor') && loc.state.from !== '/doctor/login' ? loc.state.from : '/doctor', { replace: true });

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(e); } finally { setBusy(false); }
  };

  const sendCode = (again = false) => run(async () => {
    const digits = phone.replace(/\D/g, '').slice(-10);
    if (digits.length !== 10) throw new Error('Enter your 10-digit mobile number.');
    const r = await api.post('/api/auth/otp', { phone: digits, role: 'doctor' }, { role: 'doctor' });
    setDemoCode(r.demoCode || '');
    setResent(again);
    setStep(2);
  });

  const checkCode = () => run(async () => {
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) throw new Error('Enter the 6-digit code.');
    const r = await api.post('/api/auth/verify', { phone: phone.replace(/\D/g, '').slice(-10), code: digits, role: 'doctor' }, { role: 'doctor' });
    auth.set('doctor', r.token, r.user);
    const u = r.user || {};
    if (r.isNew || !u.name || !u.regNo || u.verified === false) {
      setForm((f) => ({ ...f, name: u.name || '', regNo: u.regNo || '', council: u.council || '', specialty: u.specialty || f.specialty }));
      setStep(3);
      return;
    }
    goHome();
  });

  const submit = () => run(async () => {
    const r = await api.post('/api/doctor/register', form, { role: 'doctor' });
    auth.setUser('doctor', r.user);
    goHome();
  });

  return (
    <Screen gap={20} testid="doclogin">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Logo size={40} />
        <div style={{ fontSize: 20, fontWeight: 600, color: C.dark }}>Aarogya for doctors</div>
      </div>

      {step === 1 ? (
        <form style={col} onSubmit={(e) => { e.preventDefault(); sendCode(); }}>
          <Head title="Your phone number" sub="I will send a 6-digit code by SMS." />
          <Field id="lg-phone" label="Mobile number" type="tel" inputMode="numeric" autoComplete="tel" placeholder="10-digit number"
            value={phone} onChange={(e) => setPhone(e.target.value)} data-testid="doclogin-phone" />
          {error ? <FormError error={error} /> : null}
          <Spacer />
          <div style={note}>Patients are called from the app, your number stays private.</div>
          <PrimaryButton type="submit" loading={busy} testid="doclogin-send">Send code</PrimaryButton>
        </form>
      ) : null}

      {step === 2 ? (
        <form style={col} onSubmit={(e) => { e.preventDefault(); checkCode(); }}>
          <Head title="Enter the code" sub="Sent by SMS to your number." />
          <Field id="lg-code" label="6-digit code" type="tel" inputMode="numeric" autoComplete="one-time-code" placeholder="000000" maxLength={6}
            value={code} onChange={(e) => setCode(e.target.value)} data-testid="doclogin-code" />
          {demoCode ? (
            <div data-testid="doclogin-demo" style={{ fontSize: 14, color: C.muted }}>
              {resent ? 'Sent again. ' : ''}Demo code: <b style={{ color: C.text, fontVariantNumeric: 'tabular-nums' }}>{demoCode}</b>
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: 12 }}>
            <SecondaryButton style={{ flex: 1 }} onClick={() => sendCode(true)} disabled={busy} testid="doclogin-resend">Send again</SecondaryButton>
            <SecondaryButton tone="muted" style={{ flex: 1 }} onClick={() => { setStep(1); setCode(''); setError(null); }} testid="doclogin-change">Change number</SecondaryButton>
          </div>
          {error ? <FormError error={error} /> : null}
          <Spacer />
          <PrimaryButton type="submit" loading={busy} testid="doclogin-check">Check the code</PrimaryButton>
        </form>
      ) : null}

      {step === 3 ? (
        <form style={col} onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <Head title="Your registration" sub="It is printed on every prescription you sign." />
          <Field id="lg-name" label="Your name" type="text" autoComplete="name" placeholder="Dr. Your name" value={form.name} onChange={set('name')} data-testid="doclogin-name" />
          <Field id="lg-reg" label="Medical registration number" type="text" placeholder="As on your certificate" value={form.regNo} onChange={set('regNo')} data-testid="doclogin-reg" />
          <Field id="lg-council" label="State medical council" type="text" placeholder="For example, Telangana" value={form.council} onChange={set('council')} data-testid="doclogin-council" />
          <Field id="lg-spec" label="Speciality" type="text" value={form.specialty} onChange={set('specialty')} data-testid="doclogin-spec" />
          {error ? <FormError error={error} /> : null}
          <Spacer />
          <div style={note}>We check the number with the council. You can take patients once it is verified.</div>
          <PrimaryButton type="submit" loading={busy} testid="doclogin-submit">Submit for verification</PrimaryButton>
        </form>
      ) : null}
    </Screen>
  );
}
