// TypeChat (/type): typed chat with the nurse. Wireframe: wireframes/TypeChat.dc.html
// Each answer goes to POST /api/ai/nurse (Gemini, or the scripted fallback walking the same questions as Talk).
// When the nurse has what she needs: POST /api/consults {type:'call', intake} → Handoff (/c/:cid/doctor).
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Screen, BackButton, ChatLine, NurseSays, Icon, ErrorBox, Dots, C } from '../../ui/index.js';
import { api, auth } from '../../api.js';
import { useLang, useNurse, learnLanguage, getLang } from '../../i18n/index.js';
import { ChatColumn, LangChip, createConsultFromIntake } from './shared.jsx';

const roundBtn = {
  width: 52, height: 52, borderRadius: 26, display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: 0, padding: 0,
};
const lowerBtn = {
  height: 52, borderRadius: 12, border: `1px solid ${C.border}`, background: C.white, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  fontSize: 16, fontWeight: 600, textDecoration: 'none', boxSizing: 'border-box', flex: 1,
};

export default function TypeChat() {
  const navigate = useNavigate();
  const n = useNurse();
  useLang();
  const name = (auth.user('patient')?.name || '').split(' ')[0] || 'Ravi';
  const [history, setHistory] = useState([]); // after the greeting: [{who, text}]
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [pendingIntake, setPendingIntake] = useState(null);

  const greet = n('Talk.greet', { name });

  const finishWith = async (intake) => {
    setPendingIntake(intake);
    setSending(true);
    setError(null);
    try {
      const c = await createConsultFromIntake(intake);
      navigate(`/c/${c.id}/doctor`, { replace: true });
    } catch (e) {
      setError(e);
      setSending(false);
    }
  };

  const send = async (e) => {
    e.preventDefault();
    const msg = text.trim();
    if (!msg || sending) return;
    if (!history.some((h) => h.who === 'patient')) learnLanguage(msg);
    const before = [{ who: 'nurse', text: greet }, ...history];
    setHistory((h) => [...h, { who: 'patient', text: msg }]);
    setText('');
    setSending(true);
    setError(null);
    try {
      const { lang, script } = getLang();
      const out = await api.post('/api/ai/nurse', { history: before, text: msg, language: lang, script });
      setHistory((h) => [...h, { who: 'nurse', text: out.reply }]);
      if (out.emergency) {
        navigate('/emergency', { state: { back: '/type' } });
        return;
      }
      if (out.done) {
        await finishWith(out.intake || {});
        return;
      }
      setSending(false);
    } catch (err) {
      setError(err);
      setSending(false);
      setText(msg);
      setHistory((h) => h.slice(0, -1));
    }
  };

  return (
    <Screen testid="typechat" style={{ height: '100dvh', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <BackButton to="/" />
        <div style={{ flexGrow: 1, fontSize: 18, fontWeight: 600, color: C.dark }}>Aarogya</div>
        <LangChip back="/type" testid="type-language" />
      </div>
      <ChatColumn testid="type-messages">
        <ChatLine who="nurse" text={greet} />
        {history.map((m, i) => <ChatLine key={i} who={m.who} text={m.text} />)}
        {sending && !pendingIntake ? <NurseSays maxWidth={262}><span data-testid="type-thinking"><Dots color={C.green} /></span></NurseSays> : null}
      </ChatColumn>
      {error ? <ErrorBox error={error} onRetry={pendingIntake ? () => finishWith(pendingIntake) : undefined} /> : null}
      <form onSubmit={send} style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}>
        <Link to="/reports/add?back=/type" aria-label="Add a report" data-testid="type-add-report" style={{ ...roundBtn, border: `1px solid ${C.border}`, background: C.white }}>
          <Icon name="plus" size={22} color={C.dark} />
        </Link>
        <label htmlFor="tc-msg" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>Your message</label>
        <input
          id="tc-msg"
          data-testid="type-input"
          type="text"
          autoComplete="off"
          placeholder="Type your answer"
          value={text}
          onChange={(e) => setText(e.target.value)}
          style={{ height: 52, flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '0 16px', border: `1px solid ${C.input}`, borderRadius: 26, background: C.white,
            fontFamily: 'inherit', fontSize: 17, color: C.text }}
        />
        <button type="submit" aria-label="Send" data-testid="type-send" disabled={!text.trim() || sending}
          style={{ ...roundBtn, border: 0, background: C.green, cursor: text.trim() ? 'pointer' : 'default' }}>
          <Icon name="send" size={22} color="#FFFFFF" />
        </button>
      </form>
      <div style={{ display: 'flex', gap: 12 }}>
        <Link to="/talk" data-testid="type-speak" style={{ ...lowerBtn, color: C.dark }}>
          <Icon name="mic" size={20} color={C.dark} />Speak instead
        </Link>
        <Link to="/emergency" state={{ back: '/type' }} data-testid="type-emergency" style={{ ...lowerBtn, borderColor: C.dangerText, color: C.dangerText }}>
          Emergency
        </Link>
      </div>
    </Screen>
  );
}
