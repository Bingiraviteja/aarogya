// Talk (/talk): the patient tells the nurse what happened. Wireframe: wireframes/Talk.dc.html
// The conversation comes from voice/adapter.startIntake (scripted per language now; the live voice nurse later).
// When the intake is done: POST /api/consults {type:'call', intake} → Handoff (/c/:cid/doctor).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Screen, BackButton, ChatLine, ListeningBars, Icon, ErrorBox, Spinner, C } from '../../ui/index.js';
import { auth } from '../../api.js';
import { useLang, learnLanguage } from '../../i18n/index.js';
import { startIntake, voiceLive } from '../../voice/adapter.js';
import { sampleIntake } from '../../voice/scripts.js';
import { ChatColumn, LangChip, createConsultFromIntake } from './shared.jsx';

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
  const [voice, setVoice] = useState({}); // live voice state: connecting · speaking · finishing · note
  const session = useRef(null);
  const learned = useRef(false);
  const linesRef = useRef([]);
  const intakeRef = useRef(null);
  const speed = Number(new URLSearchParams(loc.search).get('speed')) || 1;
  const name = (auth.user('patient')?.name || '').split(' ')[0];

  const submit = useCallback(async (intake) => {
    intakeRef.current = intake;
    setBusy(true);
    setError(null);
    try {
      const { mode, ...rest } = intake || {};
      const c = await createConsultFromIntake(rest);
      navigate(mode === 'visit' ? `/visit/location?cid=${c.id}` : `/c/${c.id}/doctor`, { replace: true });
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }, [navigate]);

  useEffect(() => {
    linesRef.current = [];
    setLines([]);
    let cancelled = false;
    voiceLive().then((live) => {
    if (cancelled) return;
    const s = startIntake({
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
      },
      onListening: (on) => setListening(!!on),
      onDone: (intake) => submit(intake),
      onEmergency: () => navigate('/emergency', { state: { back: '/talk' } }),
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
      submit({ ...sampleIntake(lang, script, name), transcript: linesRef.current.map(({ who, text }) => ({ who, text })) });
    }
  };

  return (
    <Screen testid="talk" style={{ height: '100dvh', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <BackButton to="/" />
        <div style={{ flexGrow: 1, fontSize: 18, fontWeight: 600, color: C.dark }}>Aarogya</div>
        <LangChip back="/talk" testid="talk-language" />
      </div>
      <ChatColumn testid="talk-messages">
        {lines.map((m, i) => <ChatLine key={`${m.index ?? i}-${m.who}`} who={m.who} text={m.text} />)}
      </ChatColumn>
      {voice.note ? <div role="note" data-testid="talk-voice-note" style={{ fontSize: 14, color: C.muted, textAlign: 'center' }}>{voice.note}</div> : null}
      {voice.error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>{voice.error}</div> : null}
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
              {voice.connecting ? 'Connecting…' : voice.finishing ? 'Finishing…' : voice.speaking ? 'Aarogya is speaking' : 'Listening…'}
            </div>
          </>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Link to="/reports/add?back=/talk" style={sideBtn} data-testid="talk-add-report">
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
        <Link to="/type" style={sideBtn} data-testid="talk-type">
          <Icon name="keyboard" size={22} color={C.green} />
          Type
        </Link>
      </div>
      <Link
        to="/emergency"
        state={{ back: '/talk' }}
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
