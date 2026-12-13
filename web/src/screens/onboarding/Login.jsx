// Login (/login): phone → code → about. Existing phone numbers skip About.
// /login?change=1 (from Profile → Phone number) changes the signed-in patient's number instead.
// Wireframe: wireframes/Login.dc.html
import React, { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Screen, Spacer, BackButton, PrimaryButton, SecondaryButton, C, T, inputStyle } from '../../ui/index.js';
import { api, auth } from '../../api.js';
import { useLang, syncLangFromUser } from '../../i18n/index.js';
import { langChosen, clearLangChosen, rememberPhone, rememberedPhone, askForNotifications, loadAboutDraft, saveAboutDraft } from './session.js';

const SEXES = ['Male', 'Female', 'Other'];

function Field({ id, label, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label htmlFor={id} style={T.label}>{label}</label>
      {children}
    </div>
  );
}

function Heading({ title, sub }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h1 style={T.h1Big}>{title}</h1>
      <div style={T.body}>{sub}</div>
    </div>
  );
}

function Err({ children }) {
  if (!children) return null;
  return <div role="alert" data-testid="login-error" style={{ fontSize: 14, color: C.dangerText }}>{children}</div>;
}

export default function Login() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const loc = useLocation();
  const { lang, script } = useLang();
  const change = params.get('change') === '1';
  const signedIn = auth.signedIn('patient');
  const me = auth.user('patient');
  let step = params.get('step') || 'phone';
  if (step === 'about' && !signedIn) step = 'phone';
  if (step === 'code' && !rememberedPhone()) step = 'phone';

  const [phone, setPhone] = useState(rememberedPhone());
  const [code, setCode] = useState('');
  const [demoCode, setDemoCode] = useState(null);
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // What was typed on About survives a reload (kept on this device until it is saved).
  const draft = loadAboutDraft();
  const [name, setNameState] = useState(draft?.name ?? (me?.name || ''));
  const [age, setAgeState] = useState(draft?.age ?? (me?.age ? String(me.age) : ''));
  const [sex, setSexState] = useState(draft?.sex !== undefined ? draft.sex : me?.sex || null);
  const keep = (patch) => saveAboutDraft({ name, age, sex, ...patch });
  const setName = (v) => { setNameState(v); keep({ name: v }); };
  const setAge = (v) => { setAgeState(v); keep({ age: v }); };
  const setSex = (v) => { setSexState(v); keep({ sex: v }); };
  const codeRef = useRef(null);

  const go = (s) => {
    setError(null);
    const next = new URLSearchParams(params);
    if (s === 'phone') next.delete('step'); else next.set('step', s);
    // Steps replace each other: Back from Home after signing in never walks back through phone → code → language.
    setParams(next, { replace: true, state: loc.state });
  };

  useEffect(() => { setError(null); if (step === 'code') codeRef.current?.focus(); }, [step]);

  // Coming back to the code step after a refresh: ask for the demo code again so it shows.
  useEffect(() => {
    if (step === 'code' && !demoCode && phone) api.post('/api/auth/otp', { phone, role: 'patient' }).then((r) => setDemoCode(r.demoCode)).catch(() => {});
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  // Already signed in with a name: this screen only serves "change number" or finishing About.
  if (!busy && signedIn && !change && step !== 'about' && me?.name) return <Navigate to="/" replace />;
  if (!busy && signedIn && !change && step !== 'about' && me && !me.name) return <Navigate to="/login?step=about" replace />;

  const digits = phone.replace(/\D/g, '');

  const sendCode = async (again = false) => {
    setError(null);
    if (digits.length !== 10) { setError('Enter your 10-digit mobile number.'); return; }
    setBusy(true);
    try {
      const r = await api.post('/api/auth/otp', { phone: digits, role: 'patient' });
      rememberPhone(digits);
      setDemoCode(r.demoCode);
      setCode('');
      if (again) setResent(true);
      else { setResent(false); go('code'); }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const checkCode = async () => {
    setError(null);
    if (code.replace(/\D/g, '').length !== 6) { setError('Enter the 6-digit code.'); return; }
    setBusy(true);
    try {
      if (change) {
        const r = await api.post('/api/onboarding/phone', { phone: digits, code: code.trim() }, { role: 'patient' });
        auth.setUser('patient', r.user);
        rememberPhone(null);
        navigate('/profile', { replace: true });
        return;
      }
      const r = await api.post('/api/auth/verify', { phone: digits, code: code.trim(), role: 'patient', language: lang, script });
      let user = r.user;
      auth.set('patient', r.token, user);
      if (langChosen()) {
        // The language picked on this phone wins over the saved one.
        if (user.language !== lang || user.script !== script) {
          const u = await api.put('/api/me', { language: lang, script }, { role: 'patient' }).catch(() => null);
          if (u?.user) { user = u.user; auth.setUser('patient', user); }
        }
      } else {
        syncLangFromUser(user);
      }
      clearLangChosen();
      rememberPhone(null);
      setNameState(user.name || '');
      setAgeState(user.age ? String(user.age) : '');
      setSexState(user.sex || null);
      saveAboutDraft(null);
      if (r.isNew || !user.name) {
        go('about');
      } else {
        askForNotifications();
        navigate(loc.state?.from || '/', { replace: true });
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const saveAbout = async () => {
    setError(null);
    if (!name.trim()) { setError('Tell us your name.'); return; }
    const a = age.trim() ? Number(age) : null;
    if (a !== null && (!Number.isFinite(a) || a < 0 || a > 120)) { setError('Enter your age in years.'); return; }
    setBusy(true);
    try {
      const r = await api.put('/api/me', { name: name.trim(), age: a, sex }, { role: 'patient' });
      auth.setUser('patient', r.user);
      saveAboutDraft(null);
      askForNotifications();
      navigate(loc.state?.from || '/', { replace: true });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const back = change ? '/profile' : step === 'about' ? undefined : '/start';

  return (
    <Screen testid={`login-screen-${step}`} gap={20}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {back ? <BackButton to={back} testid="login-back" /> : <span style={{ width: 0, height: 48 }} />}
        <div style={{ fontSize: 20, fontWeight: 600, color: C.dark }}>Aarogya</div>
      </div>

      {step === 'phone' ? (
        <form onSubmit={(e) => { e.preventDefault(); sendCode(); }} style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Heading title="Your phone number" sub="I will send a 6-digit code by SMS." />
          <Field id="lg-phone" label="Mobile number">
            <input id="lg-phone" data-testid="login-phone" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="10-digit number"
              value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d +]/g, '').slice(0, 14))} style={inputStyle} />
          </Field>
          <Err>{error}</Err>
          <Spacer />
          <div style={T.note}>The doctor calls you inside this app. Your number is only for signing in.</div>
          <PrimaryButton type="submit" testid="login-send" loading={busy}>Send code</PrimaryButton>
        </form>
      ) : null}

      {step === 'code' ? (
        <form onSubmit={(e) => { e.preventDefault(); checkCode(); }} style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Heading title="Enter the code" sub="Sent by SMS to your number." />
          <Field id="lg-code" label="6-digit code">
            <input id="lg-code" ref={codeRef} data-testid="login-code" type="tel" inputMode="numeric" autoComplete="one-time-code" placeholder="000000"
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} style={inputStyle} />
          </Field>
          {demoCode ? (
            <div data-testid="login-demo-code" style={{ fontSize: 14, color: C.muted }}>
              Demo code: <span style={{ fontWeight: 600, color: C.text, letterSpacing: 1 }}>{demoCode}</span>
              {resent ? <span role="status"> · sent again</span> : null}
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: 12 }}>
            <SecondaryButton testid="login-resend" onClick={() => sendCode(true)} disabled={busy} style={{ flex: 1 }}>Send again</SecondaryButton>
            <SecondaryButton testid="login-change-number" tone="muted" onClick={() => { setCode(''); go('phone'); }} style={{ flex: 1 }}>Change number</SecondaryButton>
          </div>
          <Err>{error}</Err>
          <Spacer />
          <PrimaryButton type="submit" testid="login-check" loading={busy}>Check the code</PrimaryButton>
        </form>
      ) : null}

      {step === 'about' ? (
        <form onSubmit={(e) => { e.preventDefault(); saveAbout(); }} style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Heading title="About you" sub="Just this once. You can also say it to Aarogya." />
          <Field id="lg-name" label="Your name">
            <input id="lg-name" data-testid="login-name" type="text" autoComplete="given-name" placeholder="For example, Ravi"
              value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} />
          </Field>
          <Field id="lg-age" label="Your age">
            <input id="lg-age" data-testid="login-age" type="number" inputMode="numeric" min="0" max="120" placeholder="In years"
              value={age} onChange={(e) => setAge(e.target.value)} style={inputStyle} />
          </Field>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div id="lg-sex" style={T.label}>You are</div>
            <div role="group" aria-labelledby="lg-sex" style={{ display: 'flex', gap: 8 }}>
              {SEXES.map((s) => {
                const on = sex === s;
                return (
                  <button key={s} type="button" aria-pressed={on} data-testid={`login-sex-${s.toLowerCase()}`} onClick={() => setSex(on ? null : s)}
                    style={{ flex: 1, height: 52, borderRadius: 12, border: on ? `2px solid ${C.green}` : `1px solid ${C.border}`, background: on ? C.tint : C.white,
                      fontFamily: 'inherit', fontSize: 16, fontWeight: 600, color: C.text }}>
                    {s}
                  </button>
                );
              })}
            </div>
          </div>
          <Err>{error}</Err>
          <Spacer />
          <div style={T.note}>The doctor sees your name and age before the call.</div>
          <PrimaryButton type="submit" testid="login-continue" loading={busy}>Continue</PrimaryButton>
        </form>
      ) : null}
    </Screen>
  );
}
