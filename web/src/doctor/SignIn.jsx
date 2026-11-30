// Doctor sign-in (pick yourself, 4-digit PIN; seeded doctors use 1234) and sign-up (name, department picture
// tiles, languages, PIN). On success the token is stored and the desk opens.
import { useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { auth } from '../api/auth.js';
import { navigate } from '../lib/router.js';
import { endonym } from '../lib/i18n.js';
import { BrandMark, ClinicScene, DeptPicture, Glyph } from '../ui/index.js';

const DEPARTMENTS = ['General Medicine', 'Gastroenterology', 'Dermatology', 'Gynaecology', 'Orthopaedics', 'Cardiology', 'ENT', 'Paediatrics', 'Psychiatry', 'Neurology', 'Pulmonology'];
const LANGS = ['en-IN', 'hi-IN', 'kn-IN', 'ta-IN', 'te-IN', 'bn-IN', 'mr-IN', 'gu-IN', 'ml-IN', 'pa-IN', 'od-IN'];
const ERRORS = { 401: 'That PIN is not right. Try again.', 429: 'Too many tries. Please wait a minute.', 400: 'Please check the name, department and a 4-digit PIN.' };

function Pin({ value, onChange, autoFocus, label = 'PIN' }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-caption text-ink-2">{label}</span>
      <input
        autoFocus={autoFocus}
        className="field !h-14 !text-[1.5rem] tracking-[.5em]"
        inputMode="numeric"
        autoComplete="one-time-code"
        type="password"
        maxLength={4}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))}
      />
    </label>
  );
}

export default function DoctorSignIn() {
  const [doctors, setDoctors] = useState(null);
  const [mode, setMode] = useState('in');
  const [pick, setPick] = useState(null);
  const [pin, setPin] = useState('');
  const [form, setForm] = useState({ name: '', department: '', languages: ['en-IN'], pin: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.doctors().then(setDoctors).catch(() => setDoctors([]));
  }, []);

  const done = (out) => auth.signIn('doctor', { token: out.token, doctor: out.doctor });
  const fail = (e) => setError(ERRORS[e?.status] || 'Could not reach the clinic server. Try again.');
  const login = async (e) => {
    e?.preventDefault();
    if (!pick || pin.length !== 4 || busy) return;
    setBusy(true);
    setError(null);
    try {
      done(await api.doctorLogin(pick.id, pin));
    } catch (err) {
      fail(err);
      setPin('');
    } finally {
      setBusy(false);
    }
  };
  const signup = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      done(await api.doctorSignup({ ...form, name: form.name.trim() }));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (pin.length === 4) login();
  }, [pin]); // eslint-disable-line react-hooks/exhaustive-deps

  const okSignup = form.name.trim() && form.department && form.languages.length && /^\d{4}$/.test(form.pin);
  const toggleLang = (l) => setForm((f) => ({ ...f, languages: f.languages.includes(l) ? f.languages.filter((x) => x !== l) : [...f.languages, l] }));

  return (
    <div className="ui-latin world min-h-[100dvh] font-ui text-ink">
      <header className="flex h-16 items-center gap-3 border-b border-line bg-paper/80 px-4 md:px-6">
        <BrandMark size={30} />
        <span className="font-display text-[1.375rem] font-bold leading-none text-teal-deep">Aarogya</span>
        <span className="text-[0.9375rem] font-bold text-ink-3">· Doctor</span>
        <div className="flex-1" />
        <button type="button" onClick={() => navigate('/')} className="flex h-11 items-center gap-1.5 rounded-full bg-white/80 px-3.5 text-[0.9375rem] font-bold text-teal-deep shadow-[0_0_0_1px_#D5EBDC]">
          <Glyph name="home" size={19} /> Home
        </button>
      </header>
      <div className="mx-auto grid max-w-[64rem] gap-8 px-4 py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] md:px-6 md:py-10">
        <div className="hidden flex-col justify-center md:flex">
          <div className="overflow-hidden rounded-2xl shadow-3"><ClinicScene className="block h-auto w-full" /></div>
          <h2 className="mt-5 text-title text-ink">Hear each patient before they walk in</h2>
          <p className="mt-1.5 text-body text-ink-2">Patients talk to Aarogya in their own language. You get a 30-second spoken brief, what they said in their own words, and a nudge if a medicine is not going well. You only see your own patients.</p>
        </div>

        <div className="anim-rise rounded-2xl bg-paper p-4 shadow-3 sm:p-6">
          <div className="mb-4 grid grid-cols-2 rounded-full bg-sand/70 p-1" role="tablist">
            {[['in', 'Sign in'], ['up', 'New doctor']].map(([m, label]) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(null); }} className={`h-11 rounded-full text-[0.9375rem] font-extrabold ${mode === m ? 'bg-white text-teal-deep shadow-1' : 'text-ink-2'}`}>
                {label}
              </button>
            ))}
          </div>

          {mode === 'in' ? (
            <form onSubmit={login} className="flex flex-col gap-3">
              <p className="text-label text-ink">Who are you?</p>
              <ul className="flex max-h-[22rem] flex-col gap-2 overflow-y-auto p-0.5">
                {!doctors && [0, 1, 2].map((i) => <li key={i} className="shimmer h-[60px] rounded-[16px]" />)}
                {doctors?.map((d) => (
                  <li key={d.id}>
                    <button type="button" onClick={() => { setPick(d); setPin(''); setError(null); }} aria-pressed={pick?.id === d.id} className="flex min-h-[60px] w-full items-center gap-3 rounded-[16px] bg-white px-2.5 py-2 text-left" style={{ boxShadow: pick?.id === d.id ? '0 0 0 2.5px #0B9E3A' : '0 0 0 1px #D5EBDC' }}>
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] bg-[#F3FAF5]"><DeptPicture department={d.department} size={34} /></span>
                      <span className="min-w-0 flex-1 leading-tight">
                        <b className="block truncate text-[1rem] font-extrabold">{d.name}</b>
                        <span className="text-caption text-ink-3">{d.department}</span>
                      </span>
                      {pick?.id === d.id && <span className="text-teal"><Glyph name="check" size={20} /></span>}
                    </button>
                  </li>
                ))}
              </ul>
              {pick && (
                <div className="anim-fade flex flex-col gap-2">
                  <Pin value={pin} onChange={setPin} autoFocus label={`PIN for ${pick.name}`} />
                  <p className="flex items-center gap-1.5 text-caption text-ink-3"><Glyph name="lock" size={15} /> Demo PIN for the clinic’s doctors: <b className="text-ink-2">1234</b></p>
                </div>
              )}
              {error && <p role="alert" className="text-caption text-coral-ink">{error}</p>}
              <button type="submit" disabled={!pick || pin.length !== 4 || busy} className="btn btn-primary btn-md">Sign in</button>
            </form>
          ) : (
            <form onSubmit={signup} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-caption text-ink-2">Your name</span>
                <input className="field" autoFocus placeholder="e.g. Dr. Lakshmi Rao" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
              </label>
              <fieldset>
                <legend className="mb-1 text-caption text-ink-2">Department</legend>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                  {DEPARTMENTS.map((d) => (
                    <button key={d} type="button" aria-pressed={form.department === d} onClick={() => setForm((f) => ({ ...f, department: d }))} className="flex min-h-[76px] flex-col items-center justify-center gap-0.5 rounded-[14px] bg-white px-1 py-1.5 text-center" style={{ boxShadow: form.department === d ? '0 0 0 2.5px #0B9E3A' : '0 0 0 1px #D5EBDC' }}>
                      <DeptPicture department={d} size={36} />
                      <span className="text-[0.6875rem] font-bold leading-tight text-ink-2">{d}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-1 text-caption text-ink-2">Languages you speak</legend>
                <div className="flex flex-wrap gap-1.5">
                  {LANGS.map((l) => {
                    const on = form.languages.includes(l);
                    return (
                      <button key={l} type="button" aria-pressed={on} onClick={() => toggleLang(l)} className={`min-h-10 rounded-full px-3 font-display text-[0.9375rem] font-semibold ${on ? 'bg-teal text-white' : 'bg-white text-ink-2 shadow-[0_0_0_1px_#D5EBDC]'}`}>
                        {endonym(l)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <Pin value={form.pin} onChange={(pin) => setForm((f) => ({ ...f, pin }))} label="Choose a 4-digit PIN" />
              {error && <p role="alert" className="text-caption text-coral-ink">{error}</p>}
              <button type="submit" disabled={!okSignup || busy} className="btn btn-primary btn-md">Create and sign in</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

/** ?as=<doctorId> (demo switcher): sign in with the demo PIN, then drop the parameter. */
export async function demoSignIn(doctorId) {
  if (auth.doctor()?.id === doctorId) return;
  try {
    const out = await api.doctorLogin(doctorId, '1234');
    auth.signIn('doctor', { token: out.token, doctor: out.doctor });
  } catch {
    /* fall back to the sign-in screen */
  }
}
