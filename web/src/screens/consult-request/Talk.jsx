// Talk (/talk): the patient tells Aarogya what happened. Wireframe: wireframes/Talk.dc.html
// The conversation comes from voice/adapter.startIntake: the live voice agent (voice/live.js) when the server has
// voice on, else a scripted conversation. Live adds, beyond the wireframe: a "turn on sound" button when the phone
// has kept the sound asleep, "Hold to talk" for a very loud room, a line saying what the microphone is doing, and
// a way to finish with what was said if the connection drops.
// When the intake is done: POST /api/consults {type:'call', intake} → MySummary (/c/:cid/summary): department +
// the choice of in person (real doctors near them) or online (Handoff).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Screen, BackButton, ChatLine, ListeningBars, Icon, ErrorBox, Spinner, C } from '../../ui/index.js';
import { api, auth } from '../../api.js';
import { useLang, learnLanguage } from '../../i18n/index.js';
import { startIntake, voiceLive } from '../../voice/adapter.js';
import { sampleIntake } from '../../voice/scripts.js';
import { ChatColumn, LangChip, createConsultFromIntake } from './shared.jsx';
import { loadIntake, saveIntake, clearIntake, resumeScripted } from './intakeStore.js';

const sideBtn = {
  width: 96, minHeight: 64, border: `1px solid ${C.border}`, borderRadius: 12, background: C.white, fontFamily: 'inherit', fontSize: 14,
  color: C.text, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, boxSizing: 'border-box',
  textDecoration: 'none',
};

export default function Talk() {
  const navigate = useNavigate();
  const loc = useLocation();
  const { lang, script } = useLang();
  const [lines, setLines] = useState([]);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [voice, setVoice] = useState({}); // live voice state: connecting · ready · speaking · finishing · note · sound · mic · dropped · cleaner
  const [holding, setHolding] = useState(false);
  const session = useRef(null);
  const learned = useRef(false);
  const linesRef = useRef([]);
  const intakeRef = useRef(null);
  const speed = Number(new URLSearchParams(loc.search).get('speed')) || 1;
  // ?cid= : "Something is wrong" on MySummary — add to that consult's talk instead of making a new consult.
  const cid = new URLSearchParams(loc.search).get('cid');
  const here = cid ? `/talk?cid=${cid}` : '/talk';
  const name = (auth.user('patient')?.name || '').split(' ')[0];

  const submit = useCallback(async (intake) => {
    intakeRef.current = intake;
    setBusy(true);
    setError(null);
    try {
      const { mode, ...rest } = intake || {};
      // They only talked or asked something (Aarogya's own record says it was not a consultation, and they did
      // not ask for a doctor): nothing is sent to a doctor. Aarogya remembers it; back to Home.
      if (rest.noDoctor && !cid) {
        clearIntake('talk');
        navigate('/', { replace: true, state: { talked: rest.said || true } });
        return;
      }
      // Lines from before a return (Add report, Emergency, language, reload) belong in the transcript too.
      if (linesRef.current.some((l) => l.prior)) rest.transcript = linesRef.current.filter((l) => !l.partial).map(({ who, text }) => ({ who, text }));
      rest.via = 'talk';
      if (cid) {
        await api.patch(`/api/consults/${cid}/intake`, rest);
        clearIntake('talk', cid);
        navigate(`/c/${cid}/summary`, { replace: true });
        return;
      }
      const c = await createConsultFromIntake(rest);
      clearIntake('talk');
      // Next: what Aarogya understood and the department it suggests, then the choice of in person or online.
      navigate(`/c/${c.id}/summary${mode === 'visit' ? '?next=visit' : ''}`, { replace: true });
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }, [navigate, cid]);

  useEffect(() => {
    linesRef.current = [];
    setLines([]);
    let cancelled = false;
    // The talk so far (kept across leaving and coming back), or the saved transcript of the consult being corrected.
    const saved = loadIntake('talk', cid);
    const before = saved ? Promise.resolve(saved.lines || [])
      : cid ? api.get(`/api/consults/${cid}`).then((c) => c?.intake?.transcript || []).catch(() => []) : Promise.resolve([]);
    Promise.all([voiceLive(), before]).then(([live, prior]) => {
    if (cancelled) return;
    linesRef.current = prior.map(({ who, text }) => ({ who, text, prior: true }));
    setLines(linesRef.current);
    if (prior.some((l) => l.who === 'patient')) learned.current = true;
    if (cid && !live) {
      setVoice({ note: 'This is what you told Aarogya. Tap Type to add to it, or the green button to keep it.' });
      return;
    }
    const s = (!live && prior.length && !cid ? (o) => resumeScripted({ ...o, from: prior.length }) : startIntake)({
      language: lang, script, name, speed, live,
      onStatus: (st) => setVoice((v) => ({ ...v, ...st, ...(st.ready ? { connecting: false } : {}) })),
      onFallback: (reason) => setVoice({ note: reason === 'mic-blocked'
        ? 'The microphone is blocked, so this is a sample conversation. Allow the microphone to talk for real.'
        : 'Voice is not available right now, so this is a sample conversation.' }),
      onLine: (line) => {
        if (line.who === 'patient' && !line.partial && !learned.current) {
          learned.current = true;
          learnLanguage(line.text);
        }
        const at = line.index === undefined ? -1 : linesRef.current.findIndex((l) => l.index === line.index);
        linesRef.current = at < 0 ? [...linesRef.current, line] : linesRef.current.map((l, i) => (i === at ? line : l));
        setLines(linesRef.current);
        if (!line.partial) saveIntake('talk', cid, { lines: linesRef.current.filter((l) => !l.partial).map(({ who, text }) => ({ who, text })) });
      },
      onListening: (on) => setListening(!!on),
      onDone: (intake) => submit(intake),
      onEmergency: () => navigate('/emergency', { state: { back: here } }),
    });
    session.current = s;
    });
    return () => { cancelled = true; session.current?.stop(); };
    // Start once per visit; a language change mid-talk does not restart the conversation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = () => {
    if (busy) return;
    const s = session.current;
    if (s && typeof s.finish === 'function') s.finish();
    else {
      s?.stop();
      submit(cid ? {} : { ...sampleIntake(lang, script, name), transcript: linesRef.current.map(({ who, text }) => ({ who, text })) });
    }
  };

  const liveOn = !!voice.ready && !voice.dropped && !voice.finishing && !busy;
  const micLine = !liveOn ? null
    : voice.cleaner === false ? 'Noise cleaning is off on this phone. Speak close to it.'
    : voice.mic ? `${voice.mic.hold ? 'Hold to talk' : voice.mic.open ? 'Hearing you' : 'Not hearing the room'} · ${voice.mic.room === 'very-loud' ? 'very loud here: hold the phone close, or use Hold to talk' : voice.mic.room === 'noisy' ? 'noisy here: speak close to the phone' : 'quiet here'}`
    : null;
  const hold = (down) => { setHolding(down); session.current?.hold?.(down); };

  return (
    <Screen testid="talk" style={{ height: '100dvh', minHeight: 0 }} onPointerDown={() => session.current?.wake?.()}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ display: 'contents' }} onClickCapture={() => clearIntake('talk', cid)}><BackButton to={cid ? `/c/${cid}/summary` : '/'} /></span>
        <div style={{ flexGrow: 1, fontSize: 18, fontWeight: 600, color: C.dark }}>Aarogya</div>
        <LangChip back={here} testid="talk-language" />
      </div>
      <ChatColumn testid="talk-messages">
        {lines.map((m, i) => <ChatLine key={m.prior ? `p${i}` : `${m.index ?? i}-${m.who}`} who={m.who} text={m.text} />)}
      </ChatColumn>
      {voice.note ? <div role="note" data-testid="talk-voice-note" style={{ fontSize: 14, color: C.muted, textAlign: 'center' }}>{voice.note}</div> : null}
      {voice.dropped && !busy && !voice.finishing ? (
        <div role="alert" data-testid="talk-dropped" style={{ fontSize: 14, lineHeight: 1.4, color: C.dangerText, textAlign: 'center' }}>
          The line dropped. Tap the green button and I will use what you told me so far.
        </div>
      ) : voice.error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>{voice.error}</div> : null}
      {voice.sound && liveOn ? (
        <button type="button" data-testid="talk-sound" onClick={() => session.current?.soundOn?.()}
          style={{ minHeight: 48, borderRadius: 12, border: 0, background: C.dark, color: C.white, fontFamily: 'inherit', fontSize: 16, fontWeight: 600, flexShrink: 0 }}>
          Tap to turn on sound
        </button>
      ) : null}
      {error ? <ErrorBox error={error} onRetry={() => submit(intakeRef.current)} /> : null}
      <div role="status" aria-live="polite" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, height: 32 }}>
        {busy ? (
          <><Spinner size={24} /><div style={{ fontSize: 16, fontWeight: 600, color: C.dark }}>Finding your doctor…</div></>
        ) : (
          <>
            <span style={{ opacity: listening ? 1 : 0.45 }} data-testid={listening ? 'talk-listening' : 'talk-idle'}>
              {listening ? <ListeningBars /> : <StillBars />}
            </span>
            <div style={{ fontSize: 16, fontWeight: 600, color: C.dark }} data-testid="talk-status">
              {voice.connecting ? 'Connecting…' : voice.finishing ? 'Finishing…' : voice.dropped ? 'Not connected' : voice.speaking ? 'Aarogya is speaking' : 'Listening…'}
            </div>
          </>
        )}
      </div>
      {liveOn ? (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {micLine ? <div data-testid="talk-mic-line" style={{ fontSize: 13, color: C.muted, textAlign: 'center' }}>{micLine}</div> : null}
          {voice.cleaner === false ? null : (
            <button type="button" data-testid="talk-hold" aria-pressed={holding}
              onPointerDown={(e) => { e.preventDefault(); hold(true); }} onPointerUp={() => hold(false)} onPointerCancel={() => hold(false)} onPointerLeave={() => holding && hold(false)}
              onContextMenu={(e) => e.preventDefault()}
              style={{ minHeight: 44, padding: '0 18px', borderRadius: 22, border: `1px solid ${holding ? C.green : C.border}`, background: holding ? C.tint2 : C.white, color: C.dark,
                fontFamily: 'inherit', fontSize: 14, fontWeight: 600, touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}>
              {holding ? 'Listening… let go when done' : 'Loud room? Hold to talk'}
            </button>
          )}
        </div>
      ) : null}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Link to={cid ? `/reports/add?cid=${cid}&back=${encodeURIComponent(here)}` : '/reports/add?fresh=1&back=/talk'} style={sideBtn} data-testid="talk-add-report">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={C.green} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M12 11v6M9 14h6" /></svg>
          Add report
        </Link>
        <button
          type="button"
          onClick={finish}
          disabled={busy}
          aria-label="Finish speaking"
          data-testid="talk-finish"
          style={{ width: 88, height: 88, borderRadius: 44, background: C.green, border: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
            animation: listening ? 'pulse 1.6s ease-out infinite' : undefined }}
          data-anim
        >
          <Icon name="mic" size={38} color="#FFFFFF" />
        </button>
        <Link to={cid ? `/type?cid=${cid}` : '/type'} style={sideBtn} data-testid="talk-type">
          <Icon name="keyboard" size={22} color={C.green} />
          Type
        </Link>
      </div>
      <Link
        to="/emergency"
        state={{ back: here }}
        data-testid="talk-emergency"
        style={{ minHeight: 48, border: `1px solid ${C.dangerText}`, borderRadius: 12, background: C.white, fontFamily: 'inherit', fontSize: 16, fontWeight: 600,
          color: C.dangerText, display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', textDecoration: 'none', flexShrink: 0 }}
      >
        This is an emergency
      </Link>
    </Screen>
  );
}

function StillBars() {
  return (
    <span aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 4, height: 28 }}>
      {[0.4, 0.7, 1, 0.6, 0.9, 0.5, 0.35].map((h, i) => (
        <span key={i} style={{ width: 5, height: 28 * h, borderRadius: 3, background: C.green }} />
      ))}
    </span>
  );
}
