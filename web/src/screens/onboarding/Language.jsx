// Language (/start): choose the nurse's language, or say it. Wireframe: wireframes/Language.dc.html
import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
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

export default function Language() {
  const navigate = useNavigate();
  const loc = useLocation();
  const { lang, setLang } = useLang();
  const signedIn = auth.signedIn('patient');
  const [error, setError] = useState(null);

  const done = (code) => {
    setLang(code); // saves to /api/me when signed in
    markLangChosen();
    if (signedIn) navigate(loc.state?.back || '/profile', { replace: true });
    else navigate('/login', { state: loc.state });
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

  return (
    <Screen testid="language-screen" gap={20}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {signedIn ? <BackButton to={loc.state?.back || '/profile'} testid="language-back" /> : null}
        <Brand />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 style={T.h1Big}>Choose your language</h1>
        <div style={T.body}>The nurse speaks and writes in it. You can change it any time.</div>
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
