// The app as designed. Every screen is the design file itself (wire/screens.js, generated from wireframes/),
// drawn in a phone frame, with live data bound into it. `/` is the patient's app, `/doc` the doctor's app.
// The patient's conversation on the Talk screen is the real voice loop (listen, think, speak); what it
// learns is carried into the screens that follow and, through localStorage, into the doctor's app.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SCREENS } from './screens.js';
import { api } from '../api/index.js';
import { useVoiceLoop } from '../lib/useVoiceLoop.js';

const KEY = 'aarogya.consult';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const load = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || null;
  } catch {
    return null;
  }
};
const LANG = { 'hi-IN': 'Hindi', 'kn-IN': 'Kannada', 'ta-IN': 'Tamil', 'te-IN': 'Telugu', 'bn-IN': 'Bengali', 'mr-IN': 'Marathi', 'ml-IN': 'Malayalam', 'gu-IN': 'Gujarati', 'pa-IN': 'Punjabi', 'od-IN': 'Odia', 'en-IN': 'English' };
// The design's sample nurse lines are in Telugu; outside the live conversation they are shown in English.
const NURSE = {
  'Call ayipoindi Ravi garu. Idi mee summary.': 'The call is over. Here is your summary.',
  'Medicines nenu order chesthanu. Mee location kavali.': 'I will order the medicines. I need your location.',
  'Daggarlo hospitals chupisthanu. Mee location kavali.': 'I will show hospitals near you. I need your location.',
  'Ee QR reception lo chupinchandi.': 'Show this QR code at the reception.',
};
// Buttons that the design draws without a link: where each one leads.
const BUTTONS = {
  'Cancel request': 'Main', 'Cancel visit': 'Main', 'Cancel order': 'Main', 'Your history': 'AfterCall', 'Type my address instead': 'Pharmacy',
  'Type my area instead': 'Hospital', 'This is an emergency': 'Emergency', 'Type it instead': 'DocRx', 'No medicines': 'DocPdf', 'Say it again': 'DocAfter',
  'Suggest another time': 'DocRequests', 'See patient without notes': 'RoomLive', 'Add a report': null, 'Reminders': null,
};
const SAMPLE_BRIEF = 'Ravi, 34 years. Fever and cold for two days. Temperature 101, measured. Body pains and a little cough. No blood pressure or sugar problems.';
const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

function useScale() {
  const read = () => Math.min(1.3, window.innerWidth / 390, (window.innerHeight - (window.innerWidth > 520 ? 64 : 0)) / 844);
  const [s, setS] = useState(read);
  useEffect(() => {
    const on = () => setS(read());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return s;
}

// Puts the patient's own details into a design screen in place of its sample ones.
function personalise(el, c, screen) {
  const swaps = c
    ? [['Dr. Suresh Rao', c.doctor], ['General Physician', c.dept], ['MBBS, MD (General Medicine)', 'MBBS, MD'], ['Ravi garu', c.name], ['Ravi, 34', c.name], ['Ravi', c.name],
       ['fever and cold, 2 days', c.concern], ['Fever and cold for 2 days', c.concern], ['Fever and cold · 2 days', c.concern], ['your fever and cold', c.concern], ['speaks Telugu', `speaks ${LANG[c.language] || 'their language'}`]]
    : [['Namaste, Ravi', 'Namaste']];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const n of nodes) {
    let t = n.nodeValue;
    const k = t.trim();
    if (!k) continue;
    if (k === 'Sare Ravi garu. Ee doctor tho matladandi.') t = c?.reply || 'Here is the right doctor for you.';
    else if (NURSE[k]) t = NURSE[k];
    for (const [a, b] of swaps) if (b && t.includes(a)) t = t.split(a).join(b);
    if (t !== n.nodeValue) n.nodeValue = t;
    if (c?.facts?.length && k === 'Concern' && n.parentElement?.parentElement && screen !== 'DocPdf') {
      n.parentElement.parentElement.innerHTML = c.facts.map((f) => `<div style="grid-column:1/-1">${esc(f)}</div>`).join('');
    }
  }
}

export default function Wire({ path }) {
  const first = new URLSearchParams(location.search).get('s') || (path === '/doc' ? 'DocHome' : 'Main');
  const [screen, setScreen] = useState(SCREENS[first] ? first : 'Main');
  const [flags, setFlags] = useState({ notSet: true, isSet: false, showToast: false, notSent: true, sent: false });
  const [consult, setConsult] = useState(load);
  const [log, setLog] = useState([]);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [secs, setSecs] = useState(0);
  const [sample, setSample] = useState(null);
  const root = useRef(null);
  const session = useRef(null);
  const live = useRef(null);
  const scale = useScale();
  const doctorSide = screen.startsWith('Doc') || screen === 'Doctor' || screen.startsWith('Room');

  const v = useVoiceLoop({
    async begin() {
      session.current = (await api.session(false, false)).sessionId;
      return null; // the patient speaks first; the language is heard, not chosen
    },
    send: (payload) => api.turn({ sessionId: session.current, ...payload }, false),
    stream: () => (import.meta.env.VITE_MOCK !== '1' && !new URLSearchParams(location.search).has('rest') && session.current ? { sessionId: session.current, token: null } : null),
  });
  useEffect(() => {
    api.warm?.();
    api.health().then((h) => !h.voiceAI && v.setNoKey(true)).catch(() => {});
  }, []);
  useEffect(() => {
    if (v.noKey && !sample) api.sampleConversation().then(setSample).catch(() => {});
  }, [v.noKey, sample]);

  const go = useCallback((name) => {
    if (!SCREENS[name]) return;
    if (name === 'Main') {
      v.reset();
      setLog([]);
      live.current = null;
    }
    setTyping(false);
    setSecs(0);
    setScreen(name);
  }, [v.reset]);

  // ---- the conversation, kept as chat bubbles ----
  useEffect(() => {
    if (v.heard?.text) live.current = v.heard.text;
  }, [v.heard?.text]);
  useEffect(() => {
    const a = v.aiLine;
    if (!a?.text) return;
    const id = a.id ?? a.text;
    const said = live.current;
    setLog((l) => {
      const last = l[l.length - 1];
      if (last?.nurse && last.id === id) return [...l.slice(0, -1), { nurse: true, id, text: a.text }];
      return [...l, ...(said ? [{ text: said }] : []), { nurse: true, id, text: a.text }];
    });
    live.current = null;
  }, [v.aiLine?.id, v.aiLine?.text]);

  // ---- where the conversation leads ----
  useEffect(() => {
    if (screen !== 'Talk' || !v.result) return undefined;
    if (v.stage === 'urgent') {
      setScreen('Emergency');
      return undefined;
    }
    if (v.stage !== 'done') return undefined;
    const r = v.result;
    const facts = v.facts || [];
    const body = facts.filter((f) => f.kind !== 'name' && f.kind !== 'phone').map((f) => f.text);
    const c = { name: facts.find((f) => f.kind === 'name')?.text || 'You', doctor: r.doctor?.name || 'Your doctor', dept: r.department || 'General Medicine', reason: r.reason || '', reply: r.reply || '', token: r.token || '', facts: body, concern: body[0] || '', language: v.language || 'en-IN', at: Date.now() };
    try {
      localStorage.setItem(KEY, JSON.stringify(c));
    } catch { /* private window: the doctor's app shows its sample patient */ }
    setConsult(c);
    // Move on once the last reply has been spoken (or after a while if the speaker never reports back).
    const id = setTimeout(() => go('Handoff'), v.orb === 'done' ? 900 : 9000);
    return () => clearTimeout(id);
  }, [screen, v.stage, v.result, v.orb]);

  // ---- clocks and countdowns ----
  useEffect(() => {
    const id = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [screen]);
  useEffect(() => {
    if (screen === 'Waiting' && secs >= 10) go('Incoming');
  }, [screen, secs]);

  // ---- draw the design screen, then bind what changes ----
  useLayoutEffect(() => {
    const el = root.current;
    el.innerHTML = SCREENS[screen].html;
    personalise(el, consult, screen);
  }, [screen, consult]);
  useLayoutEffect(() => {
    const el = root.current;
    const set = (k, t) => el.querySelectorAll(`[data-bind="${k}"]`).forEach((n) => { if (n.textContent !== t) n.textContent = t; });
    set('chip', `${LANG[v.language] || 'Auto'} · Change`);
    const status = v.micBlocked ? 'Microphone is blocked. Tap Type.' : v.noKey && !v.sample ? 'Voice service not set up' : { listening: 'Listening…', thinking: 'Thinking…', speaking: 'Speaking…', done: 'Done' }[v.orb] || 'Tap the mic to talk';
    set('status', status);
    set('time', screen === 'Waiting' || screen === 'Queue' ? String(Math.max(0, 10 - secs)) : screen === 'RoomLive' ? clock(252 + secs) : clock(secs));
    if (v.result?.reply) set('emergency', v.result.reply);
    el.querySelectorAll('[data-if]').forEach((n) => { n.style.display = flags[n.getAttribute('data-if')] ? 'contents' : 'none'; });
    const slot = el.querySelector('[data-slot="msgs"]');
    if (slot) {
      const all = [...log, ...(v.heard?.text ? [{ text: v.heard.text }] : [])].slice(-7);
      const html = all.map((m) => (m.nurse ? SCREENS.Talk.nurse : SCREENS.Talk.user).replace('{{ m.text }}', esc(m.text))).join('');
      if (slot.__html !== html) {
        slot.innerHTML = html;
        slot.__html = html;
      }
    }
  });

  const speakBrief = () => {
    const text = consult ? [consult.name, ...consult.facts].join('. ') : SAMPLE_BRIEF;
    const lang = consult?.language || 'en-IN';
    const fallback = () => {
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = lang;
        speechSynthesis.cancel();
        speechSynthesis.speak(u);
      } catch { /* no voice on this device */ }
    };
    api.tts(text, lang).then((r) => new Audio(`data:${r.mime};base64,${r.audio}`).play()).catch(fallback);
  };

  const startTalk = (type) => {
    setLog([]);
    live.current = null;
    setSecs(0);
    setScreen('Talk');
    if (v.noKey) {
      if (sample) v.replay(sample);
      return;
    }
    v.tap();
    if (type) setTyping(true);
  };

  const onClick = (e) => {
    const a = e.target.closest('a,button');
    if (!a || !root.current.contains(a)) return;
    const href = a.getAttribute('href') || '';
    const to = href.match(/(\w+)\.dc\.html/)?.[1];
    if (!to && a.tagName === 'A') return; // tel: and map links behave as links
    e.preventDefault();
    const label = a.textContent.trim().replace(/\s+/g, ' ');
    const aria = a.getAttribute('aria-label') || '';
    const act = a.getAttribute('data-act');
    if (act === 'setReminders') {
      setFlags((f) => ({ ...f, notSet: false, isSet: true, showToast: true }));
      setTimeout(() => setFlags((f) => ({ ...f, showToast: false })), 3500);
      return;
    }
    if (act === 'send') return setFlags((f) => ({ ...f, notSent: false, sent: true }));
    if (screen === 'Talk') {
      if (aria === 'Finish speaking') return v.tap();
      if (label === 'Type') return setTyping(true);
    }
    if (screen === 'Main' && (to === 'Talk' || label === 'Type instead')) return startTalk(label === 'Type instead');
    if (aria === 'Profile') return go(consult ? 'AfterCall' : 'Main');
    if (aria.startsWith('Play') || label.startsWith('Play the brief') || label.startsWith('Hear his concern')) return speakBrief();
    if (aria === 'Decline call') return go('Waiting');
    if (label.includes('Farah')) return go('Room');
    const next = to || BUTTONS[label] || Object.keys(BUTTONS).find((k) => label.startsWith(k) && BUTTONS[k]) && BUTTONS[Object.keys(BUTTONS).find((k) => label.startsWith(k) && BUTTONS[k])];
    if (next) go(next);
  };

  const send = (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    v.submitText(text);
    setDraft('');
    setTyping(false);
  };

  const framed = typeof window !== 'undefined' && window.innerWidth > 520;
  return (
    <div style={{ minHeight: '100dvh', background: framed ? '#E3F4E8' : '#FFFFFF', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden' }}>
      <style>{SCREENS[screen].css}</style>
      <div style={{ width: 390 * scale, height: 844 * scale }}>
        <div style={{ width: 390, height: 844, transform: `scale(${scale})`, transformOrigin: '0 0', position: 'relative', background: '#FFFFFF', overflow: 'hidden', borderRadius: framed ? 30 : 0, boxShadow: framed ? '0 18px 50px rgba(11,107,43,.22)' : 'none' }}>
          <div ref={root} onClick={onClick} />
          {typing && screen === 'Talk' && (
            <form onSubmit={send} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, background: '#FFFFFF', borderTop: '1px solid #D5EBDC', display: 'flex', gap: 8, fontFamily: "'Poppins','Noto Sans',system-ui,sans-serif" }}>
              <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Type your answer" placeholder="Type your answer" style={{ flex: 1, minWidth: 0, height: 52, borderRadius: 12, border: '1px solid #0B9E3A', padding: '0 14px', fontSize: 16, fontFamily: 'inherit' }} />
              <button type="submit" style={{ height: 52, padding: '0 18px', borderRadius: 12, border: 0, background: '#0A8431', color: '#FFFFFF', fontSize: 16, fontWeight: 600, fontFamily: 'inherit' }}>Send</button>
              <button type="button" onClick={() => setTyping(false)} aria-label="Close" style={{ height: 52, width: 44, borderRadius: 12, border: '1px solid #D5EBDC', background: '#FFFFFF', fontSize: 18 }}>×</button>
            </form>
          )}
        </div>
      </div>
      {framed && (
        <a href={doctorSide ? '/' : '/doc'} style={{ fontFamily: "'Poppins',system-ui,sans-serif", fontSize: 14, fontWeight: 600, color: '#0B6B2B' }}>
          {doctorSide ? 'Open the patient’s app' : 'Open the doctor’s app'}
        </a>
      )}
    </div>
  );
}
