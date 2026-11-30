// The medicine check-in as a phone call coming to the patient (SPEC_V3 "Reminders").
// Ringing: a full screen like an incoming call (rings spreading from the kolam, a soft ring tone once the page
// has had a tap, Answer / Later). Answer starts the voice check-in inside that tap, in the patient's language,
// with the same conversation column and kolam as the intake. The doctor's "Run here" shows this same screen.
import { useEffect, useRef, useState } from 'react';
import { useVoiceLoop } from '../lib/useVoiceLoop.js';
import { t, uiLang } from '../lib/i18n.js';
import { Button, Card, CallingPicture, Glyph, Kolam, SlotPicture, StatusPicture } from '../ui/index.js';
import { Conversation, Dock } from './talk.jsx';
import { TypeSheet, PrivacyLine } from './views.jsx';
import { useHideDemoNav } from '../components/DemoNav.jsx';

const STATUS = {
  taken: { key: 'taken', tone: 'bg-leaf-soft text-leaf-ink' },
  missed: { key: 'missed', tone: 'bg-mari-soft text-mari-ink' },
  side_effect: { key: 'sideEffect', tone: 'bg-coral-soft text-coral-ink' },
  worse: { key: 'worse', tone: 'bg-coral-soft text-coral-ink' },
};

// Browsers only allow sound after the person has touched the page; remember the first touch.
let touched = false;
if (typeof window !== 'undefined') {
  const mark = () => (touched = true);
  window.addEventListener('pointerdown', mark, { once: true, capture: true });
  window.addEventListener('keydown', mark, { once: true, capture: true });
}

/** A soft two-note ring, repeated, quiet enough not to startle. Only after a first touch. */
function useRingTone(on) {
  useEffect(() => {
    if (!on || !touched) return undefined;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return undefined;
    const ctx = new AC();
    const ring = () => {
      const now = ctx.currentTime;
      [[784, 0], [988, 0.18], [784, 0.5], [988, 0.68]].forEach(([f, at]) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = f;
        g.gain.setValueAtTime(0, now + at);
        g.gain.linearRampToValueAtTime(0.05, now + at + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.32);
        o.connect(g).connect(ctx.destination);
        o.start(now + at);
        o.stop(now + at + 0.4);
      });
    };
    ring();
    const id = setInterval(ring, 2600);
    return () => {
      clearInterval(id);
      ctx.close().catch(() => {});
    };
  }, [on]);
}

function useClock(on) {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const t0 = Date.now();
    const id = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(id);
  }, [on]);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * @param rx        { medicine, dose, times? } the medicine the call is about
 * @param language  the patient's language (labels before the first reply)
 * @param begin     () => Promise<{ sessionId, reply, language }>
 * @param send      (payload) => Promise<checkin turn>  (payload carries sessionId)
 */
export default function CheckinCall({ rx, language, begin, send, onClose, onLater, closeLabel }) {
  const [phase, setPhase] = useState('ringing');
  const [status, setStatus] = useState(null);
  const [alerted, setAlerted] = useState(false);
  const session = useRef(null);
  useHideDemoNav();

  const v = useVoiceLoop({
    async begin() {
      const out = await begin();
      session.current = out.sessionId;
      return { ...out, stage: 'asking' };
    },
    async send(payload) {
      const out = await send({ sessionId: session.current, ...payload });
      if (out.status) setStatus(out.status);
      if (out.alerts?.length) setAlerted(true);
      return { ...out, stage: out.done ? 'done' : 'asking' };
    },
  });
  useRingTone(phase === 'ringing');
  const clock = useClock(phase === 'live');
  const lang = v.language || language;
  const ul = uiLang(lang);
  const done = v.stage === 'done' && v.orb !== 'thinking';
  const s = STATUS[status];
  const answer = () => {
    setPhase('live');
    v.tap(); // inside the tap: audio unlocks and the microphone prompt can show
  };
  const hangUp = () => {
    v.reset();
    onClose?.();
  };

  if (phase === 'ringing') {
    return (
      <div role="dialog" aria-modal="true" aria-labelledby="call-title" className="anim-fade-slow fixed inset-0 z-50 flex flex-col overflow-y-auto text-white" style={{ background: 'radial-gradient(120% 70% at 50% 25%, #0B9E3A 0%, #0B6B2B 55%, #084F20 100%)' }}>
        <div className="mx-auto flex min-h-full w-full max-w-[30rem] flex-1 flex-col items-center px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))] text-center">
          <p lang={ul} className="flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1 font-display text-[0.9375rem] font-semibold">
            <Glyph name="phone" size={16} />
            {t('medicineCall', ul)}
          </p>
          <div className="relative my-auto grid place-items-center py-10">
            {[0, 0.8, 1.6].map((d) => (
              <span key={d} aria-hidden className="ring-wave absolute h-[200px] w-[200px] rounded-full border-[3px] border-[#8FD3A6]" style={{ animationDelay: `${d}s` }} />
            ))}
            <span className="ring-shake relative grid place-items-center rounded-full bg-[#FFFFFF] p-2" style={{ boxShadow: '0 0 0 8px rgba(255,255,255,.12), 0 24px 40px -18px rgba(0,0,0,.6)' }}>
              <Kolam state="idle" size={168} disc={false} />
            </span>
          </div>
          <h1 id="call-title" lang={ul} className="font-display text-[2rem] font-bold leading-[1.25]">{t('calling', ul)}</h1>
          {ul !== 'en' && <p lang="en" className="font-ui text-[1rem] font-semibold opacity-80">{t('calling', 'en')}</p>}
          {rx && (
            <div className="mt-4 flex items-center gap-3 rounded-[22px] px-4 py-2.5 text-left" style={{ background: 'rgba(255,255,255,.12)' }}>
              <span className="grid h-11 w-11 place-items-center rounded-[14px] bg-white text-teal-deep"><Glyph name="pill" size={24} /></span>
              <span className="min-w-0">
                <b className="block font-ui text-[1.0625rem] font-extrabold leading-snug">{rx.medicine}</b>
                <span className="block font-ui text-[0.875rem] font-semibold opacity-85">{rx.dose}</span>
              </span>
              {(rx.times || []).map((slot) => <SlotPicture key={slot} slot={slot} size={30} />)}
            </div>
          )}
          <div className="mt-10 grid w-full grid-cols-2 gap-6">
            <div className="flex flex-col items-center gap-2">
              <button type="button" onClick={onLater} aria-label={t('later', ul)} className="grid h-[76px] w-[76px] place-items-center rounded-full text-white transition-transform active:scale-95" style={{ background: 'rgba(255,255,255,.18)', boxShadow: '0 0 0 2px rgba(255,255,255,.35) inset' }}>
                <Glyph name="hangup" size={34} />
              </button>
              <span lang={ul} className="font-display text-[1.125rem] font-bold">{t('later', ul)}</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <button type="button" autoFocus onClick={answer} aria-label={t('answer', ul)} className="anim-breathe grid h-[76px] w-[76px] place-items-center rounded-full text-white transition-transform active:scale-95" style={{ background: 'linear-gradient(180deg,#3BB277,#1F7A4B)' }}>
                <Glyph name="phone" size={34} />
              </button>
              <span lang={ul} className="font-display text-[1.125rem] font-bold">{t('answer', ul)}</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={t('checkin', ul)} className="world fixed inset-0 z-50 overflow-hidden">
      <div className="mx-auto flex h-[100dvh] max-w-[34rem] flex-col px-4 pb-[max(.75rem,env(safe-area-inset-bottom))] md:max-w-[40rem]">
        <header className="flex h-16 shrink-0 items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#FFFFFF] shadow-2"><Kolam state={done ? 'done' : 'idle'} size={40} still disc={false} /></span>
          <span className="min-w-0 flex-1 leading-tight">
            <b lang={ul} className="block font-display text-[1.125rem] font-bold text-ink">{t('aarogya', ul)}</b>
            <span lang={ul} className="flex items-center gap-1.5 font-ui text-[0.875rem] font-bold text-leaf-ink">
              <i className={`h-2 w-2 rounded-full ${done ? 'bg-ink-3' : 'bg-leaf'}`} aria-hidden />
              {done ? t('callEnded', ul) : t('checkin', ul)} · <span className="tabular-nums">{clock}</span>
            </span>
          </span>
          {!done && (
            <button type="button" onClick={hangUp} aria-label={t('endCall', ul)} className="btn btn-danger !min-h-12 !rounded-full !px-4 text-[1rem]" lang={ul}>
              <Glyph name="hangup" size={22} />
              <span className="hidden sm:inline">{t('endCall', ul)}</span>
            </button>
          )}
        </header>
        {rx && (
          <div className="flex shrink-0 items-center gap-3 rounded-[18px] bg-white/80 px-3 py-2 shadow-[0_0_0_1px_#D5EBDC]">
            <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-teal-soft text-teal-deep"><Glyph name="pill" size={22} /></span>
            <span className="min-w-0 flex-1">
              <b className="block truncate font-ui text-[0.96875rem] font-extrabold text-ink">{rx.medicine}</b>
              <span className="block truncate font-ui text-caption text-ink-2">{rx.dose}</span>
            </span>
            {(rx.times || []).map((slot) => <SlotPicture key={slot} slot={slot} size={28} />)}
          </div>
        )}
        {v.noKey ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <CallingPicture className="h-[110px] w-[140px]" />
            <p lang={ul} className="font-display text-[1.25rem] font-bold text-ink">{t('noVoiceTitle', ul)}</p>
            {ul !== 'en' && <p className="font-ui text-body-sm text-ink-2">{t('noVoiceTitle', 'en')}</p>}
            <Button variant="secondary" size="md" icon="back" onClick={hangUp} lang={ul}>{t('close', ul)}</Button>
          </div>
        ) : (
          <>
            <Conversation v={v} uiLanguage={lang} />
            {done && s && (
              <Card tone="white" className="anim-rise mb-2 flex shrink-0 items-center gap-3 px-4 py-3" lang={ul}>
                <StatusPicture status={status} size={52} />
                <div className="min-w-0 flex-1">
                  <span className={`inline-flex min-h-8 items-center rounded-full px-3 font-display text-[1rem] font-bold ${s.tone}`}>{t(s.key, ul)}</span>
                  {alerted && (
                    <p className="mt-1 flex items-center gap-1.5 font-display text-[1rem] font-semibold leading-snug text-ink">
                      <span className="text-mari-ink"><Glyph name="bell" size={20} /></span>
                      {t('doctorTold', ul)}
                    </p>
                  )}
                </div>
              </Card>
            )}
            <div className={`flex shrink-0 flex-col items-center ${v.typing ? 'pb-36' : ''}`}>
              {v.typing ? null : done ? (
                <Button size="md" icon={closeLabel ? 'back' : 'heart'} onClick={hangUp} className="w-full" lang={closeLabel ? 'en' : ul}>{closeLabel || t('backToHealth', ul)}</Button>
              ) : (
                <Dock v={v} size={140} showType={(v.offerTyping || v.micBlocked) && !v.typing} onType={() => v.setTyping(true)} />
              )}
              {!v.typing && <PrivacyLine language={lang} />}
            </div>
          </>
        )}
      </div>
      {v.typing && !done && <TypeSheet language={lang} onSend={v.submitText} onClose={() => v.setTyping(false)} />}
    </div>
  );
}
