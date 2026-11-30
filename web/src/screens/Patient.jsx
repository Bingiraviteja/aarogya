// `/` The patient screen: one tap, then a hands-free spoken conversation (SPEC 1, 8, 10; DESIGN_V2).
// PatientLive runs the real voice loop; PatientScreen only draws whatever state it is given, so
// `/?preview=<state>` can show every state from fixtures (see patient/preview.jsx) for review and screenshots.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/index.js';
import { auth } from '../api/auth.js';
import { useVoiceLoop } from '../lib/useVoiceLoop.js';
import { useInert } from '../lib/router.js';
import { GREETING_LANGS, prefix, t, uiLang } from '../lib/i18n.js';
import { deviceLanguage, useChoice } from '../lib/langChoice.js';
import { Button, Chip, Glyph } from '../ui/index.js';
import { TopBar, Journey, Conversation, Understood, Dock } from '../patient/talk.jsx';
import { openFlow } from '../flow/Flow.jsx';
import { StartView, FirstWords, ConfirmView, PassView, Emergency, TypeSheet, MicBlockedCard, KioskNext, PrivacyLine } from '../patient/views.jsx';

const KIOSK_IDLE_MS = 90000;
const PatientPreview = lazy(() => import('../patient/preview.jsx'));

function useCycle(on, fixed) {
  const [i, setI] = useState(() => Math.max(0, GREETING_LANGS.indexOf(prefix(deviceLanguage()))));
  useEffect(() => {
    if (!on || fixed) return undefined;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const id = setInterval(() => setI((n) => (n + 1) % GREETING_LANGS.length), reduce ? 5000 : 2800);
    return () => clearInterval(id);
  }, [on, fixed]);
  return fixed || GREETING_LANGS[i];
}

// Screen shape, in step with the `tall`, `land` and `short` screens in tailwind.config.js.
export function useViewport() {
  const read = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    return { w, h, land: w >= 960 && w / h >= 1.2, tall: h >= 980, short: h < 700 };
  };
  const [vp, setVp] = useState(read);
  useEffect(() => {
    const on = () => setVp(read());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return vp;
}

// How many chip rows and how big a kolam the conversation screen can afford.
function layoutFor(vp, typing) {
  const clamp = (x, lo, hi) => Math.round(Math.min(hi, Math.max(lo, x)));
  if (typing) return { rows: 2, kolam: 92 };
  if (vp.land) return { rows: vp.h >= 900 ? 4 : 3, kolam: clamp(vp.h * 0.44, 240, 380) };
  if (vp.tall) return { rows: 4, kolam: clamp(vp.h * 0.29, 260, 360) };
  if (vp.short) return { rows: 2, kolam: 112 };
  return { rows: vp.h >= 900 ? 3 : 2, kolam: vp.h >= 800 ? 160 : 136 };
}

export default function Patient({ kiosk }) {
  const params = new URLSearchParams(location.search);
  const preview = params.get('preview');
  if (preview) return <Suspense fallback={null}><PatientPreview name={preview} kiosk={kiosk} params={params} /></Suspense>;
  return <PatientLive kiosk={kiosk} />;
}

/**
 * The spoken intake. `known`: started from My health by the signed-in patient, so the conversation already
 * knows them (no name or phone questions); the screen offers the way back to My health instead of the doors.
 */
export function PatientLive({ kiosk, known = false, onExit, language: knownLanguage }) {
  const session = useRef(null);
  const v = useVoiceLoop({
    async begin() {
      session.current = (await api.session(kiosk, known)).sessionId;
      return null; // the patient speaks first: the app does not know their language yet
    },
    send: (payload) => api.turn({ sessionId: session.current, ...payload }, known),
    // The streaming path (WebSocket) when the server has it; the loop falls back to REST by itself.
    stream: () => (import.meta.env.VITE_MOCK !== '1' && !new URLSearchParams(location.search).has('rest') && session.current ? { sessionId: session.current, token: known ? auth.patientToken() : null } : null),
  });
  // Open the server's connections to the speech and model services before the first word.
  useEffect(() => {
    api.warm?.();
  }, []);
  const [sample, setSample] = useState(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    api.health().then((h) => !h.voiceAI && v.setNoKey(true)).catch(() => {});
  }, []);
  useEffect(() => {
    if (v.noKey && !sample) api.sampleConversation().then(setSample).catch(() => {});
  }, [v.noKey, sample]);

  const restart = useCallback(() => {
    v.reset();
    setRound((r) => r + 1);
  }, [v.reset]);

  // `ended: true` from the server: the patient asked to stop. The goodbye has been spoken and the kolam has
  // settled; a moment later the screen returns to the start.
  useEffect(() => {
    if (!v.ended) return undefined;
    const id = setTimeout(restart, 1800);
    return () => clearTimeout(id);
  }, [v.ended, restart]);

  // Kiosk: a conversation left waiting for a tap (the patient walked away) resets for the next person.
  useEffect(() => {
    if (!kiosk || v.orb !== 'paused' || v.typing) return undefined;
    const id = setTimeout(restart, KIOSK_IDLE_MS);
    return () => clearTimeout(id);
  }, [kiosk, v.orb, v.typing, restart]);

  return <PatientScreen key={round} v={v} kiosk={kiosk} known={known} onExit={onExit} cycleFixed={known ? uiLang(knownLanguage) : undefined} onRestart={restart} sampleReady={Boolean(sample)} onSample={() => sample && v.replay(sample)} />;
}

export function PatientScreen({ v, kiosk, known = false, onExit, onRestart, sampleReady, onSample, cycleFixed }) {
  const { stage, language, started } = v;
  const showStart = !started || (v.noKey && !v.sample);
  const awaitingFirst = started && !showStart && !v.aiLine && !v.heard && stage === 'asking';
  const choice = useChoice();
  const cycleLang = useCycle(showStart || awaitingFirst, cycleFixed || (choice ? uiLang(choice) : undefined));
  const confirming = stage === 'confirming' && v.result;
  const done = stage === 'done' && v.result;
  const voiceStage = stage === 'asking' || stage === 'confirming';
  const vp = useViewport();
  const page = useRef(null);
  const urgent = stage === 'urgent' && Boolean(v.result);
  useInert(page, urgent);
  const layout = layoutFor(vp, v.typing);
  const { kolam } = layout;
  // When a line does not fit even at the smallest type, the conversation asks for one row of chips (newest
  // kept, the rest folded into "+n") before it would ever scroll. Reset with each new line.
  const [tight, setTight] = useState(false);
  useEffect(() => setTight(false), [v.aiLine?.id, v.heard?.text]);
  const rows = tight ? 1 : layout.rows;
  const ul = uiLang(language);

  // The conversation ends at the doctor card: once Aarogya has finished speaking, the journey continues there.
  const finished = !kiosk && stage === 'done' && Boolean(v.result);
  useEffect(() => {
    if (!finished) return undefined;
    const id = setTimeout(() => openFlow('Handoff', v.result, v.facts), v.orb === 'speaking' ? 7000 : 1200);
    return () => clearTimeout(id);
  }, [finished, v.orb]); // eslint-disable-line react-hooks/exhaustive-deps

  let body;
  if (showStart) {
    body = <StartView big={vp.tall} land={vp.land} short={vp.short} v={v} cycleLang={cycleLang} noKey={v.noKey && !v.sample} sampleReady={sampleReady} onSample={onSample} doors={!kiosk && !known} />;
  } else if (done && kiosk) {
    body = (
      <PassView
        result={v.result}
        facts={v.facts}
        language={language}
        footer={
          v.orb === 'done' || v.orb === 'speaking' ? (
            <div className="mt-3 flex items-center justify-between gap-2 px-0.5" lang={ul}>
              <span className="flex items-center gap-2 font-display text-[1.125rem] font-bold text-leaf-ink">
                <span className="grid h-[34px] w-[34px] place-items-center rounded-full text-white" style={{ background: 'linear-gradient(180deg,#3BB277,#1F7A4B)', boxShadow: '0 6px 12px -6px #1F7A4B' }}><Glyph name="check" size={20} /></span>
                {t('done', ul)}
              </span>
              {kiosk ? <KioskNext language={language} onReset={onRestart} /> : known ? <Button variant="quiet" size="sm" icon="heart" onClick={onExit}>{t('backToHealth', ul)}</Button> : <Button variant="quiet" size="sm" icon="refresh" onClick={onRestart}>{t('newChat', ul)}</Button>}
            </div>
          ) : null
        }
      />
    );
  } else if (confirming && kiosk) {
    body = <ConfirmView v={v} onYes={() => v.submitText(t('yes', ul))} onChange={() => v.submitText(t('change', ul))} />;
  } else {
    // The conversation as a chat, then the microphone with "Type instead", then the emergency button.
    body = (
      <div className="flex min-h-0 flex-1 flex-col land:mx-auto land:w-full land:max-w-[44rem]">
        {awaitingFirst ? <FirstWords cycleLang={cycleLang} /> : <Conversation v={v} uiLanguage={language} />}
        {stage === 'confirming' && !v.typing && (
          <div lang={ul} className="flex shrink-0 flex-wrap justify-end gap-2 pt-1">
            <Button variant="secondary" size="sm" icon="check" onClick={() => v.submitText(t('yes', ul))}>{t('yes', ul)}</Button>
            <Button variant="quiet" size="sm" onClick={() => v.submitText(t('change', ul))}>{t('change', ul)}</Button>
          </div>
        )}
        <div className={`flex shrink-0 flex-col items-center ${v.typing ? 'pb-36 pt-2' : 'pt-2 short:pt-1.5'}`}>
          {v.typing ? null : v.micBlocked && voiceStage ? (
            <MicBlockedCard language={language} onRetry={v.retryMic} onType={() => v.setTyping(true)} />
          ) : (
            <Dock v={v} size={Math.min(kolam, 168)} idleLang={cycleLang} showType={!v.typing && voiceStage && !v.sample} onType={() => v.setTyping(true)} />
          )}
          {!v.typing && (
            <a href="tel:108" lang="en" className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-[12px] border border-red bg-white px-4 font-display text-[1rem] font-semibold text-red-deep short:mt-2">
              This is an emergency · Call 108
            </a>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="world min-h-[100dvh]">
      <div ref={page} className="anim-fade-slow mx-auto flex h-[100dvh] max-w-[34rem] flex-col tiny:h-auto tiny:min-h-[100dvh] px-4 pb-[max(.75rem,env(safe-area-inset-bottom))] md:max-w-[40rem] tall:max-w-[46rem] land:max-w-[72rem] land:px-8">
        <TopBar language={showStart ? null : language} showNative={showStart} home={kiosk ? null : known ? '/me' : started ? '/' : null} homeLang={language || cycleFixed} onHome={known ? onExit : onRestart}>
          {v.sample && <Chip tone="mari" size="md" icon="play" lang={ul}>{t('sample', ul)}</Chip>}
        </TopBar>
        {body}
      </div>
      {v.typing && voiceStage && <TypeSheet language={language} onSend={v.submitText} onClose={() => v.setTyping(false)} />}
      {urgent && <Emergency text={v.result.reply} language={language} token={v.result.token} onClose={onRestart} />}
    </div>
  );
}
