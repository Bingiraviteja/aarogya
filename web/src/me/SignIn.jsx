// My health sign-in: phone number, then the demo code. Each can be typed on the big keypad, typed on a keyboard,
// or spoken ("Say the number"). The demo shows its code on screen and says plainly that the real product
// sends it by SMS.
import { useEffect, useRef, useState } from 'react';
import { api, isKeyMissing } from '../api/index.js';
import { auth } from '../api/auth.js';
import { VoiceIO, canRecord } from '../lib/audio.js';
import { spokenDigits } from '../lib/digits.js';
import { t, uiLang } from '../lib/i18n.js';
import { Button, Glyph, HealthPicture, Kolam } from '../ui/index.js';

const validPhone = (p) => /^[6-9]\d{9}$/.test(p);

function Slots({ value, length, groups }) {
  const cells = Array.from({ length }, (_, i) => value[i] || '');
  const parts = groups ? [cells.slice(0, groups), cells.slice(groups)] : [cells];
  const at = value.length;
  return (
    <div className="flex items-center justify-center gap-2.5" aria-hidden>
      {parts.map((part, pi) => (
        <div key={pi} className="flex gap-1">
          {part.map((d, i) => {
            const idx = pi * (groups || 0) + i;
            return (
              <span
                key={i}
                className={`grid h-[52px] place-items-center rounded-[12px] bg-white font-ui text-[1.625rem] font-extrabold tabular-nums text-ink transition-shadow ${length > 6 ? 'w-[30px]' : 'w-[56px] text-[2rem]'}`}
                style={{ boxShadow: idx === at ? '0 0 0 2.5px #0B9E3A' : d ? '0 0 0 1.5px #BFDCC8' : '0 0 0 1.5px #D5EBDC' }}
              >
                {d || (idx === at ? <i className="anim-calm block h-6 w-[2px] rounded bg-teal-mid" /> : '')}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Keypad({ onDigit, onBack, onDone, doneLabel, doneReady, lang }) {
  const key = 'grid h-[58px] place-items-center rounded-[18px] bg-white font-ui text-[1.625rem] font-extrabold text-ink shadow-[0_0_0_1px_#D5EBDC,0_6px_12px_-10px_rgba(18,38,26,.6)] active:scale-[.97] active:bg-teal-wash transition-transform short:h-[50px]';
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Keypad">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
        <button key={d} type="button" className={key} onClick={() => onDigit(d)}>{d}</button>
      ))}
      <button type="button" className={`${key} text-ink-2`} onClick={onBack} aria-label="Delete">
        <Glyph name="backspace" size={28} />
      </button>
      <button type="button" className={key} onClick={() => onDigit('0')}>0</button>
      <button type="button" disabled={!doneReady} onClick={onDone} lang={lang} className="grid h-[58px] place-items-center rounded-[18px] font-display text-[1.25rem] font-bold text-white shadow-teal transition-opacity disabled:opacity-40 short:h-[50px]" style={{ background: 'linear-gradient(180deg,#0B9E3A,#0A8431)' }}>
        {doneLabel}
      </button>
    </div>
  );
}

/** "Say the number": listens once, sends the clip to speech recognition, keeps only the digits. */
function SayDigits({ purpose, lang, onDigits, voice }) {
  const io = useRef(null);
  const [state, setState] = useState('idle'); // idle | listening | thinking
  const levelRef = useRef(0);
  useEffect(() => () => io.current?.dispose(), []);
  if (!voice || !canRecord()) return null;
  const go = async () => {
    if (state !== 'idle') {
      io.current?.recorder?.stop();
      return;
    }
    io.current ||= new VoiceIO();
    const x = io.current;
    x.unlock();
    try {
      await x.openMic();
      setState('listening');
      x.chime('open');
      const r = x.record({ endSilenceMs: 1300, noSpeechMs: 7000, onLevel: (l) => (levelRef.current = l) });
      x.recorder = r;
      const res = await r.done;
      x.closeMic();
      if (!res.blob) return setState('idle');
      setState('thinking');
      const { text } = await api.stt(res.blob, purpose);
      onDigits(spokenDigits(text));
    } catch (e) {
      x.closeMic();
      if (!isKeyMissing(e)) console.warn('[say digits]', e);
    }
    setState('idle');
  };
  const ul = uiLang(lang);
  return (
    <button type="button" onClick={go} className="flex min-h-[56px] w-full items-center justify-center gap-3 rounded-[20px] bg-white/80 px-4 font-display text-[1.125rem] font-bold text-teal-deep shadow-[0_0_0_2px_#BFDCC8_inset]" lang={ul}>
      <Kolam state={state === 'idle' ? 'idle' : state} levelRef={levelRef} size={44} disc={false} still={state === 'idle'} />
      {state === 'listening' ? t('listeningDigits', ul) : state === 'thinking' ? t('moment', ul) : t('sayNumber', ul)}
    </button>
  );
}

export default function SignIn({ lang, voice, onSignedIn }) {
  const ul = uiLang(lang);
  const [step, setStep] = useState('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [demoCode, setDemoCode] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const value = step === 'phone' ? phone : code;
  const max = step === 'phone' ? 10 : 4;
  const set = step === 'phone' ? setPhone : setCode;

  const sendPhone = async (p = phone) => {
    if (!validPhone(p)) return setError('badPhone');
    setBusy(true);
    setError(null);
    try {
      const out = await api.patientOtp(p);
      setDemoCode(out?.demoCode || null);
      setStep('code');
      setCode('');
    } catch {
      setError('badPhone');
    } finally {
      setBusy(false);
    }
  };
  const sendCode = async (c = code) => {
    if (c.length !== 4) return;
    setBusy(true);
    setError(null);
    try {
      const out = await api.patientLogin(phone, c);
      auth.signIn('patient', { token: out.token, patient: out.patient });
      onSignedIn?.(out);
    } catch {
      setError('wrongCode');
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  const digit = (d) => {
    setError(null);
    const next = (value + d).slice(0, max);
    set(next);
    if (step === 'code' && next.length === 4) sendCode(next);
    if (step === 'phone' && next.length === 10 && validPhone(next)) sendPhone(next);
  };
  const fill = (digits) => {
    if (!digits) return;
    const next = digits.slice(-max);
    set(next);
    setError(null);
    if (step === 'phone' && validPhone(next)) sendPhone(next);
    if (step === 'code' && next.length === 4) sendCode(next);
  };

  // A real keyboard works too (laptop).
  useEffect(() => {
    const on = (e) => {
      if (e.target.closest?.('input,textarea') || e.altKey || e.metaKey || e.ctrlKey) return;
      if (/^\d$/.test(e.key)) digit(e.key);
      else if (e.key === 'Backspace') set((v) => v.slice(0, -1));
      else if (e.key === 'Enter') step === 'phone' ? sendPhone() : sendCode();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  const pretty = `${phone.slice(0, 5)} ${phone.slice(5)}`;
  return (
    <div className="anim-rise mx-auto flex w-full max-w-[26rem] flex-1 flex-col pb-3 pt-2 land:justify-center">
      <div className="flex items-center gap-3">
        <HealthPicture size={64} />
        <div className="min-w-0" lang={ul}>
          <p lang="en" className="font-ui text-[0.8125rem] font-bold uppercase tracking-[.08em] text-teal-deep">Patient sign in · step {step === 'phone' ? 1 : 2} of 2</p>
          <h1 className="font-display text-[1.625rem] font-bold leading-[1.25] text-ink">{t(step === 'phone' ? 'phoneTitle' : 'codeTitle', ul)}</h1>
          {ul !== 'en' && <p lang="en" className="font-ui text-[0.9375rem] font-semibold text-ink-3">{t(step === 'phone' ? 'phoneTitle' : 'codeTitle', 'en')}</p>}
          {step === 'phone' && <p className="font-display text-[0.96875rem] font-medium leading-snug text-ink-2">{t('phoneSub', ul)}</p>}
          {step === 'phone' && <p lang="en" className="mt-1 font-ui text-[0.8125rem] font-semibold text-ink-3">Demo: try 90000 00102 (Sunita). This demo shows the code on screen; the real app sends it by SMS.</p>}
        </div>
      </div>

      {step === 'code' && (
        <div className="mt-4 flex items-center gap-3 rounded-[22px] bg-white px-4 py-3 shadow-[0_0_0_1.5px_#FCE2AE,0_10px_20px_-16px_rgba(18,38,26,.6)]">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-mari-soft text-mari-ink"><Glyph name="lock" size={22} /></span>
          <div className="min-w-0 flex-1">
            <p className="font-ui text-[0.875rem] font-bold text-ink-2" lang={ul}>
              {t('demoCode', ul)}: <b className="font-ui text-[1.375rem] font-extrabold tracking-[.12em] text-ink">{demoCode || '—'}</b>
            </p>
            <p lang="en" className="font-ui text-[0.8125rem] font-semibold leading-snug text-ink-3">This is a demo. The real app sends this code by SMS to {pretty}.</p>
          </div>
        </div>
      )}

      <div className="mt-5" role="status" aria-live="polite">
        <span className="sr-only">{value}</span>
        <Slots value={value} length={max} groups={step === 'phone' ? 5 : 0} />
        <p lang={ul} className={`mt-2 min-h-[1.5rem] text-center font-display text-[0.96875rem] font-semibold ${error ? 'text-coral-ink' : 'text-ink-3'}`}>
          {error ? t(error, ul) : step === 'code' ? `${t('codeSub', ul)} ${pretty}` : ''}
        </p>
      </div>

      <div className="mt-2 flex flex-col gap-2.5">
        <SayDigits purpose={step} lang={lang} voice={voice} onDigits={fill} key={step} />
        <Keypad
          lang={ul}
          onDigit={digit}
          onBack={() => set((v) => v.slice(0, -1))}
          onDone={() => (step === 'phone' ? sendPhone() : sendCode())}
          doneReady={!busy && (step === 'phone' ? validPhone(phone) : code.length === 4)}
          doneLabel={busy ? '…' : step === 'phone' ? t('next', ul) : <Glyph name="check" size={28} />}
        />
        {step === 'code' && (
          <Button variant="quiet" size="sm" icon="back" onClick={() => { setStep('phone'); setError(null); }} lang={ul} className="self-center">{t('changeNumber', ul)}</Button>
        )}
      </div>
    </div>
  );
}
