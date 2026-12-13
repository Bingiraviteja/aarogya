// Home (/): Main (nothing to do today) or MainActive ("Things to do today" from reminders + the doctor's advice).
// Wireframes: wireframes/Main.dc.html, wireframes/MainActive.dc.html
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Screen, Brand, Icon, Loading, ErrorBox, C, dayKey } from '../../ui/index.js';
import { useResource } from '../../api.js';
import { loadTicks, saveTicks } from './session.js';
import { startFreshIntake } from '../consult-request/intakeStore.js';

const CSS = `
.ob-ring{position:absolute;left:50%;top:50%;width:136px;height:136px;margin:-68px 0 0 -68px;border-radius:50%;background:#0B9E3A;opacity:0;animation:obwave 2.4s ease-out infinite;pointer-events:none}
.ob-ring2{animation-delay:.8s}.ob-ring3{animation-delay:1.6s}
@keyframes obwave{0%{transform:scale(1);opacity:.35}100%{transform:scale(1.7);opacity:0}}
.ob-shine{background:linear-gradient(100deg,#0B6B2B 0%,#0B6B2B 40%,#7BE0A0 50%,#0B6B2B 60%,#0B6B2B 100%);background-size:250% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:obshine 2.8s linear infinite}
@keyframes obshine{0%{background-position:100% 0}100%{background-position:0% 0}}
.ob-ticker{animation:obtick 17.5s ease-in-out infinite}
@keyframes obtick{0%,11%{transform:translateY(0)}14.28%,25.28%{transform:translateY(-44px)}28.57%,39.57%{transform:translateY(-88px)}42.85%,53.85%{transform:translateY(-132px)}57.14%,68.14%{transform:translateY(-176px)}71.42%,82.42%{transform:translateY(-220px)}85.71%,96.71%{transform:translateY(-264px)}100%{transform:translateY(-308px)}}
.ob-todo-strip{overflow-x:auto;overflow-y:hidden;scrollbar-width:none;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain}
.ob-todo-strip::-webkit-scrollbar{display:none}
.ob-todo-run{animation:obtodo 16s linear infinite}
.ob-todo-run:hover,.ob-todo-run:focus-within,.ob-todo-run:active{animation-play-state:paused}
@keyframes obtodo{0%{transform:translateX(0)}100%{transform:translateX(-50%)}}
@media (prefers-reduced-motion: reduce){.ob-ring,.ob-shine,.ob-ticker,.ob-todo-run{animation:none}.ob-shine{color:#0B6B2B;background:none}}
`;

// The rotating "Tell me your concern" line, in the wireframe's order.
const CONCERN = [
  ['en', 'Tell me your concern', null],
  ['hi', 'अपनी परेशानी बताइए', "'Noto Sans Devanagari', sans-serif"],
  ['te', 'మీ ఇబ్బంది చెప్పండి', "'Noto Sans Telugu', sans-serif"],
  ['ta', 'உங்கள் கவலையைச் சொல்லுங்கள்', "'Noto Sans Tamil', sans-serif"],
  ['kn', 'ನಿಮ್ಮ ತೊಂದರೆ ಹೇಳಿ', "'Noto Sans Kannada', sans-serif"],
  ['bn', 'আপনার অসুবিধা বলুন', "'Noto Sans Bengali', sans-serif"],
  ['mr', 'तुमचा त्रास सांगा', "'Noto Sans Devanagari', sans-serif"],
];

const TODO_ICON = { steps: 'pulse', water: 'drop', medicine: 'pill' };

function ConcernTicker() {
  const line = { height: 44, lineHeight: '44px', fontSize: 21, fontWeight: 600, textAlign: 'center', whiteSpace: 'nowrap' };
  return (
    <div aria-label="Tell me your concern" role="img" style={{ height: 44, overflow: 'hidden', width: '100%' }}>
      <div className="ob-ticker" style={{ display: 'flex', flexDirection: 'column' }}>
        {[...CONCERN, ['en', CONCERN[0][1], null, true]].map(([lang, text, font, dup], i) => (
          <div key={i} className="ob-shine" lang={lang} aria-hidden={dup ? 'true' : undefined} style={{ ...line, fontFamily: font || undefined }}>{text}</div>
        ))}
      </div>
    </div>
  );
}

function TodoChip({ item, done, onTick, hidden }) {
  const label = item.text;
  return (
    <span aria-hidden={hidden ? 'true' : undefined} data-testid={hidden ? undefined : `home-todo-${item.kind}`} data-done={done ? '1' : '0'}
      style={{ height: 44, padding: '0 14px 0 2px', borderRadius: 22, border: `1px solid ${done ? C.border : C.green}`, background: done ? C.white : C.tint,
        display: 'flex', alignItems: 'center', gap: 2, whiteSpace: 'nowrap', flexShrink: 0, boxSizing: 'border-box' }}>
      <button type="button" tabIndex={hidden ? -1 : undefined} onClick={onTick} aria-pressed={done}
        aria-label={done ? `Not done yet: ${label}` : `Mark done: ${label}`} data-testid={hidden ? undefined : `home-todo-tick-${item.kind}`}
        style={{ width: 44, height: 44, margin: '0 -6px 0 -2px', border: 0, background: 'transparent', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 22, cursor: 'pointer' }}>
        <Icon name={done ? 'check' : TODO_ICON[item.kind] || 'check'} size={16} color={done ? C.green : C.dark} />
      </button>
      <Link to={item.to} tabIndex={hidden ? -1 : undefined} data-testid={hidden ? undefined : `home-todo-link-${item.kind}`}
        style={{ height: 44, display: 'flex', alignItems: 'center', fontSize: 13, fontWeight: 600, color: done ? C.muted : C.dark, textDecoration: done ? 'line-through' : 'none' }}>
        {label}
      </Link>
    </span>
  );
}

const KIND_ICON = { visit: 'building', order: 'cart', call: 'phone' };

/** What is going on right now (a callback being waited for, a visit, medicines on the way), each opening its screen. */
function Ongoing({ items }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="home-ongoing">
      {items.map((o) => (
        <Link key={`${o.kind}${o.id}`} to={o.to} data-testid={`home-ongoing-${o.kind}`}
          style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, padding: '10px 14px', border: `1px solid ${C.green}`, borderRadius: 14,
            background: C.tint, color: C.text, textDecoration: 'none', boxSizing: 'border-box' }}>
          <Icon name={KIND_ICON[o.kind] || 'clock'} size={22} color={C.green} />
          <span style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.3 }}>{o.title}</span>
            {o.sub ? <span style={{ fontSize: 13, color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.sub}</span> : null}
          </span>
          <Icon name="chevron" size={20} color={C.dark} />
        </Link>
      ))}
    </div>
  );
}

/**
 * Today, from Aarogya's memory (GET /api/today): medicines from a signed or an outside prescription, the doctor's
 * advice, tests that are due. Shown instead of the older "things to do" strip whenever memory has something.
 */
function TodayCard({ today }) {
  const open = today.items.filter((i) => !['done', 'not_today'].includes(i.state));
  const next = open.find((i) => i.state === 'waiting' || i.state === 'later') || open[0];
  return (
    <Link to={next?.sentId ? `/today?n=${next.sentId}` : '/today'} data-testid="home-today"
      style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, padding: '10px 14px', border: `1px solid ${C.border}`, borderRadius: 14,
        background: C.white, color: C.text, textDecoration: 'none', boxSizing: 'border-box' }}>
      <Icon name={open.length ? 'bell' : 'check'} size={22} color={C.green} />
      <span style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.3 }}>{open.length ? `Today: ${open.length} thing${open.length > 1 ? 's' : ''} to do` : 'Today: all done'}</span>
        <span style={{ fontSize: 13, color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {next ? `${next.state === 'coming' ? `At ${next.time}: ` : ''}${next.title}` : 'Well done. See you tomorrow.'}
        </span>
      </span>
      <Icon name="chevron" size={20} color={C.dark} />
    </Link>
  );
}

const smallLink = { flex: 1, minHeight: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '0 10px', border: `1px solid ${C.border}`, borderRadius: 12,
  background: C.white, color: C.dark, fontSize: 14, fontWeight: 600, textDecoration: 'none', boxSizing: 'border-box', textAlign: 'center' };

function ThingsToDo({ todo }) {
  const day = dayKey(new Date());
  const [ticks, setTicks] = useState(() => loadTicks(day));
  const key = (t) => `${t.kind}:${t.text}`;
  const toggle = (t) => {
    const k = key(t);
    const next = ticks.includes(k) ? ticks.filter((x) => x !== k) : [...ticks, k];
    setTicks(next);
    saveTicks(day, next);
  };
  const left = todo.filter((t) => !ticks.includes(key(t))).length;

  // The strip drifts like the wireframe's marquee only while the chips overflow and nobody has touched it.
  // The first touch, hover, focus or wheel stops it for good, at the same spot, and it becomes a swipeable row,
  // so a finger never chases a moving target.
  const stripRef = useRef(null);
  const rowRef = useRef(null);
  const [loop, setLoop] = useState(false);
  const [touched, setTouched] = useState(false);
  const offsetRef = useRef(0);
  const moving = loop && !touched;
  useLayoutEffect(() => {
    if (touched) return undefined;
    const measure = () => {
      const strip = stripRef.current;
      const row = rowRef.current;
      if (!strip || !row) return;
      const one = loop ? row.scrollWidth / 2 : row.scrollWidth;
      setLoop(one > strip.clientWidth + 1);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [todo.length, loop, touched]);
  const stop = () => {
    if (!moving) return;
    const row = rowRef.current;
    let x = 0;
    try { x = new DOMMatrixReadOnly(getComputedStyle(row).transform).m41 || 0; } catch { x = 0; }
    offsetRef.current = -x;
    setTouched(true);
  };
  // Swap the transform for the same scroll offset before paint, so nothing jumps under the finger.
  useLayoutEffect(() => {
    if (touched && stripRef.current) stripRef.current.scrollLeft = offsetRef.current;
  }, [touched]);

  const chips = (hidden) => todo.map((t, i) => (
    <TodoChip key={`${hidden ? 'h' : 'v'}${i}`} item={t} hidden={hidden} done={ticks.includes(key(t))} onTick={() => toggle(t)} />
  ));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: C.text }}>Things to do today</h2>
        <div data-testid="home-todo-left" aria-live="polite" style={{ fontSize: 13, color: C.muted }}>{left ? `${left} left` : 'All done'}</div>
      </div>
      <div ref={stripRef} className="ob-todo-strip" data-testid="home-todo-strip" data-moving={moving ? '1' : '0'}
        onPointerDown={stop} onPointerEnter={stop} onTouchStart={stop} onFocus={stop} onWheel={stop}
        style={{ margin: '0 -24px', WebkitMaskImage: 'linear-gradient(90deg, transparent, #000 24px, #000 calc(100% - 24px), transparent)',
          maskImage: 'linear-gradient(90deg, transparent, #000 24px, #000 calc(100% - 24px), transparent)' }}>
        <div ref={rowRef} className={moving ? 'ob-todo-run' : undefined} style={{ display: 'flex', gap: 8, width: 'max-content', padding: '0 24px' }}>
          {chips(false)}
          {loop ? chips(true) : null}
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  const { data, error, loading, refetch } = useResource('/api/patient/home', {
    live: ['consult.updated', 'rx.ready', 'order.updated', 'visit.confirmed', 'call.ended', 'call.ringing', 'call.missed'],
  });

  const talked = !!useLocation().state?.talked;
  const features = useResource('/api/features').data || {};
  const today = useResource(features.voice ? '/api/today' : null, { live: ['nudge.sent', 'rx.ready', 'report.added'] }).data;
  const fromMemory = !!(today && today.on && today.items.length);
  const active = !!(data && data.latestResult && data.todo && data.todo.length);
  const firstName = useMemo(() => String(data?.patient?.name || '').trim().split(/\s+/)[0], [data]);

  if (!data && loading) return <Screen testid="home-loading"><Loading /></Screen>;
  if (!data && error) return <Screen testid="home-error"><ErrorBox error={error} onRetry={refetch} /></Screen>;
  if (data && !data.patient?.name) return <Navigate to="/login?step=about" replace />;

  const lv = data.lastVisit;
  let historySub = 'Your consultations will show here';
  if (lv) {
    historySub = active
      ? `${lv.doctorName} · ${lv.type === 'visit' ? 'visit' : 'call'} on ${lv.date}`
      : `Last visit: ${lv.specialty} · ${lv.date}`;
  }

  return (
    <Screen testid={active ? 'home-active' : 'home-main'} gap={active ? 20 : 24}>
      <style>{CSS}</style>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Brand />
        <Link to="/profile" aria-label="Profile" data-testid="home-profile"
          style={{ width: 48, height: 48, borderRadius: 24, border: `1px solid ${C.border}`, background: C.white, display: 'flex', alignItems: 'center',
            justifyContent: 'center', padding: 0, boxSizing: 'border-box', textDecoration: 'none' }}>
          <Icon name="user" size={22} />
        </Link>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 data-testid="home-greeting" style={{ margin: 0, fontSize: 30, fontWeight: 600, lineHeight: 1.3, color: C.text }}>Namaste, {firstName}</h1>
        <p style={{ margin: 0, fontSize: 17, lineHeight: 1.6, color: C.muted }}>How are you feeling today?</p>
      </div>
      {talked ? (
        <div role="status" data-testid="home-talked" style={{ padding: '12px 14px', borderRadius: 14, background: C.tint, fontSize: 15, lineHeight: 1.5 }}>
          Good talking to you. Nothing was sent to a doctor. I will remember what you told me.
        </div>
      ) : null}
      {data.ongoing?.length ? <Ongoing items={data.ongoing} /> : null}
      {fromMemory ? <TodayCard today={today} /> : active ? <ThingsToDo todo={data.todo} /> : null}
      <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <ConcernTicker />
        <div style={{ position: 'relative', width: 232, height: 232, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="ob-ring" aria-hidden="true" />
          <div className="ob-ring ob-ring2" aria-hidden="true" />
          <div className="ob-ring ob-ring3" aria-hidden="true" />
          <Link to="/talk" onClick={startFreshIntake} aria-label="Talk to Aarogya" data-testid="home-talk"
            style={{ position: 'relative', width: 136, height: 136, borderRadius: 68, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}>
            <Icon name="mic" size={56} color={C.white} />
          </Link>
        </div>
        <div style={{ fontSize: 22, fontWeight: 600, color: C.text }}>Talk to Aarogya</div>
        <div style={{ fontSize: 16, lineHeight: 1.5, color: C.muted, textAlign: 'center' }}>I'll guide you to the right doctor.</div>
        <Link to="/type" onClick={startFreshIntake} data-testid="home-type"
          style={{ height: 48, padding: '0 16px', fontSize: 16, color: C.dark, textDecoration: 'underline', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
          Type instead
        </Link>
      </div>
      <Link to="/history" data-testid="home-history"
        style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 68, padding: '12px 16px', border: `1px solid ${C.border}`, borderRadius: 12, background: C.tint,
          textAlign: 'left', color: C.text, boxSizing: 'border-box', textDecoration: 'none' }}>
        <Icon name="file" size={24} color={C.green} />
        <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>Your history</span>
          <span data-testid="home-history-sub" style={{ fontSize: 14, color: C.muted }}>{historySub}</span>
        </span>
        <Icon name="chevron" size={20} />
      </Link>
      {features.voice || features.nearby ? (
        <div style={{ display: 'flex', gap: 8 }}>
          {features.voice ? <Link to="/memory" data-testid="home-memory" style={smallLink}><Icon name="user" size={18} color={C.green} />My health record</Link> : null}
          {features.nearby ? <Link to="/nearby" data-testid="home-nearby" style={smallLink}><Icon name="location" size={18} color={C.green} />Find nearby</Link> : null}
        </div>
      ) : null}
    </Screen>
  );
}
