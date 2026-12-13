// Language (/start): choose the nurse's language, or say it. Wireframe: wireframes/Language.dc.html
import React, { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Screen, Spacer, Brand, BackButton, Icon, ListeningBars, Spinner, C, T } from '../../ui/index.js';
import { auth } from '../../api.js';
import { useLang, LANGS } from '../../i18n/index.js';
import { useVoiceInput } from '../../voice/useVoiceInput.js';
import { markLangChosen } from './session.js';

// Order and fonts exactly as the wireframe grid.
const ORDER = ['en', 'hi', 'te', 'ta', 'kn', 'bn', 'mr'];
const GRID = ORDER.map((code) => LANGS.find((l) => l.code === code));

const tile = {
  height: 72, borderRadius: 14, border: `1px solid ${C.border}`, background: C.white, display: 'flex', alignItems: 'center',
  justifyContent: 'center', fontSize: 20, fontWeight: 600, color: C.text, textDecoration: 'none', boxSizing: 'border-box', cursor: 'pointer', padding: 0,
};

// SPEC: a setting chooses native script or transliterated (Latin) text. Shown once a signed-in patient
// has an Indian language, so they can switch e.g. Telugu between "Mee peru" and "మీ పేరు".
function ScriptChoice({ lang, script, onChange }) {
  const l = LANGS.find((x) => x.code === lang);
  if (!l) return null;
  const opts = [
    { id: 'native', title: l.native, sub: `${l.name} letters`, font: `${l.font.split(',')[0]}, inherit` },
    { id: 'latin', title: 'ABC', sub: `${l.name} in English letters`, font: 'inherit' },
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 id="script-label" style={{ margin: 0, fontSize: 15, fontWeight: 600, color: C.text }}>How Aarogya writes</h2>
      <div role="group" aria-labelledby="script-label" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
        {opts.map((o) => {
          const on = script === o.id;
          return (
            <button key={o.id} type="button" data-testid={`language-script-${o.id}`} aria-pressed={on} onClick={() => onChange(o.id)}
              style={{ minHeight: 56, borderRadius: 12, border: on ? `2px solid ${C.green}` : `1px solid ${C.border}`, background: on ? C.tint : C.white,
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, padding: '6px 8px', boxSizing: 'border-box',
                color: C.text, fontFamily: 'inherit', cursor: 'pointer' }}>
              <span lang={o.id === 'native' ? lang : 'en'} style={{ fontSize: 16, fontWeight: 600, fontFamily: o.font }}>{o.title}</span>
              <span style={{ fontSize: 12, color: C.muted }}>{o.sub}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function Language() {
  const navigate = useNavigate();
  const loc = useLocation();
  const { lang, script, setLang, setScript } = useLang();
  const signedIn = auth.signedIn('patient');
  const [error, setError] = useState(null);

  const done = (code) => {
    setLang(code); // saves to /api/me when signed in
    markLangChosen();
    if (signedIn) navigate(loc.state?.back || '/profile', { replace: true });
    else navigate('/login', { state: loc.state, replace: true });
  };

  const voice = useVoiceInput({
    task: 'language',
    maxMs: 6000,
    onResult: (r) => {
      if (r && r.language) done(r.language);
      else setError('I could not catch that. Tap a language above.');
    },
  });

  const sayIt = () => {
    setError(null);
    voice.toggle();
  };

  const busy = voice.listening || voice.thinking;

  // Signed in and not opened on purpose (Profile, the language chip on Talk / Type pass `back`): this is a stale
  // history entry from before signing in, e.g. Back from Home. Go home instead of asking for the language again.
  if (signedIn && !loc.state?.back) return <Navigate to="/" replace />;

  return (
    <Screen testid="language-screen" gap={20}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {signedIn ? <BackButton to={loc.state?.back || '/profile'} testid="language-back" /> : null}
        <Brand />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 style={T.h1Big}>Choose your language</h1>
        <div style={T.body}>Aarogya speaks and writes in it. You can change it any time.</div>
      </div>
      <div role="group" aria-label="Languages" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
        {GRID.map((l) => {
          const on = signedIn && l.code === lang;
          return (
            <button key={l.code} type="button" lang={l.code} data-testid={`language-${l.code}`} aria-pressed={on}
              aria-label={l.code === 'en' ? 'English' : `${l.native} (${l.name})`}
              onClick={() => done(l.code)}
              style={{ ...tile, fontFamily: l.code === 'en' ? 'inherit' : `${l.font.split(',')[0]}, inherit`, ...(on ? { border: `2px solid ${C.green}`, background: C.tint } : null) }}>
              {l.native}
            </button>
          );
        })}
      </div>
      {signedIn && lang !== 'en' ? <ScriptChoice lang={lang} script={script} onChange={setScript} /> : null}
      <Spacer />
      {error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText, textAlign: 'center' }}>{error}</div> : null}
      <button type="button" data-testid="language-say" onClick={sayIt} disabled={voice.thinking} aria-pressed={voice.listening}
        style={{ display: 'flex', alignItems: 'center', gap: 14, minHeight: 72, boxSizing: 'border-box', padding: '12px 16px', borderRadius: 14,
          background: C.tint, border: `1px solid ${C.green}`, color: C.text, textAlign: 'left', width: '100%', fontFamily: 'inherit' }}>
        <span aria-hidden="true" style={{ width: 48, height: 48, borderRadius: 24, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {voice.thinking ? <Spinner size={22} color={C.white} /> : <Icon name="mic" size={24} color={C.white} />}
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flexGrow: 1 }}>
          <span style={{ fontSize: 17, fontWeight: 600 }}>{voice.listening ? 'Listening…' : voice.thinking ? 'One moment…' : 'Or just say it'}</span>
          <span style={{ fontSize: 14, color: C.muted }}>{busy ? 'Tap again when you are done' : 'Tap and say the name of your language'}</span>
        </span>
        {voice.listening ? <ListeningBars count={5} height={22} /> : null}
      </button>
    </Screen>
  );
}
