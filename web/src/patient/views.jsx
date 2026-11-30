// Patient screen states: start, confirm, visit pass, emergency, and the fallbacks (typing, mic blocked,
// no voice key, kiosk countdown).
import { useEffect, useRef, useState } from 'react';
import {
  ClinicScene, Kolam, KolamLabel, Glyph, ClipboardPicture, FactPicture, Button, Card,
  DeptTile, DoctorAvatar, ModeBadge, NextPicture, SentPicture, AmbulancePicture, TokenBadge, factKind, HealthPicture,
} from '../ui/index.js';
import { navigate } from '../lib/router.js';
import { GREETING_LANGS, greeting, prefix, t, uiLang } from '../lib/i18n.js';
import { useHideDemoNav } from '../components/DemoNav.jsx';
import { shownState, stateLabel } from './talk.jsx';

// ================================================================================================
// Start
// ================================================================================================
// Text that cycles through the greeting languages, in a box sized to the largest variant (all variants share
// one grid cell; only the current one is visible), so the screen never shifts as the language changes.
function Cycling({ current, text, as: Tag = 'span', className = '', sizeOf, anim = 'anim-fade' }) {
  return (
    <span className="grid">
      {GREETING_LANGS.map((l) => {
        const on = l === current;
        const Each = on ? Tag : 'span';
        return (
          <Each key={l} lang={l} aria-hidden={on ? undefined : true} className={`[grid-area:1/1] ${on ? anim : 'invisible'} ${className} ${sizeOf ? sizeOf(l) : ''}`}>
            {text(l)}
          </Each>
        );
      })}
    </span>
  );
}

// A greeting, one shining line that scrolls through the languages, and the microphone with its waves.
export function StartView({ v, cycleLang, noKey, sampleReady, onSample, big = false, land = false, short = false, doors = true }) {
  const cl = cycleLang;
  const micSize = big ? 300 : land ? 250 : short ? 164 : 224;
  return (
    <div className="flex min-h-0 flex-1 flex-col land:mx-auto land:w-full land:max-w-[40rem]">
      <div className="mt-3 shrink-0 short:mt-1">
        <Cycling as="h1" current={cl} text={(l) => greeting(l)} className="font-display text-[1.875rem] font-semibold leading-[1.35] text-ink short:text-[1.5rem] tall:text-[2.5rem]" />
        <Cycling as="p" current={cl} text={(l) => t('startThen', l)} className="mt-0.5 text-balance font-display text-[1.0625rem] font-medium leading-[1.5] text-ink-3 short:text-[0.9375rem] tall:text-[1.25rem]" />
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 text-center">
        {noKey ? (
          <NoKeyCard ready={sampleReady} onSample={onSample} />
        ) : (
          <>
            <Cycling
              current={cl}
              anim="anim-rise"
              text={(l) => t('troubling', l)}
              className="shine justify-self-center text-balance font-display text-[1.3125rem] font-semibold leading-[1.5] short:text-[1.125rem] tall:text-[1.75rem]"
            />
            <div className="relative flex flex-col items-center">
              <Kolam state="idle" levelRef={v.levelRef} size={micSize} onTap={v.tap} label={`${t('tap', cl)}${cl !== 'en' ? ` · ${t('tapToTalk', 'en')}` : ''}`} still={v.still} />
              {/* The label is a button too: people tap the words as often as the picture. */}
              <button type="button" onClick={v.tap} className="-mt-3 rounded-full transition-transform duration-fast hover:scale-[1.03] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-deep">
                <KolamLabel state="idle" lang={cl} live={false} sub={cl !== 'en' && !(short && t('tap', cl).length > 14) ? t('tapToTalk', 'en') : undefined} className="tall:min-h-[54px] tall:text-[1.375rem]">
                  <span key={cl} className="anim-fade">{t('tap', cl)}</span>
                </KolamLabel>
              </button>
            </div>
            {/* An example of what a patient might say, so the first words come easily. */}
            <p key={cl} lang={cl} className="anim-fade mt-2 flex max-w-full items-center gap-1.5 rounded-full bg-teal-wash px-3.5 py-1 short:hidden">
              <span className="shrink-0 text-teal-deep"><Glyph name="talk" size={17} /></span>
              <span className="truncate font-display text-[0.9375rem] leading-snug tall:text-[1.0625rem]">
                <span className="font-semibold text-ink-3">{t('forExample', cl)}: </span>
                <span className="font-semibold text-ink">{t('example', cl)}</span>
              </span>
            </p>
          </>
        )}
      </div>

      <div className="flex shrink-0 flex-col items-center">
        <PrivacyLine language={cl} />
        {doors && <Doors cycleLang={cl} big={big || land} />}
      </div>
    </div>
  );
}

/** The two quiet doors under the kolam: the patient side and the doctor side. */
function Doors({ cycleLang, big }) {
  const cl = cycleLang;
  const door = 'group flex min-h-[60px] min-w-0 flex-1 basis-0 items-center gap-2.5 rounded-[14px] bg-teal-wash py-1.5 pl-1.5 pr-3 text-left shadow-[0_0_0_1px_#D5EBDC] transition-colors duration-fast hover:bg-white';
  return (
    <nav aria-label="Aarogya" className={`mt-2 flex w-full flex-wrap gap-x-2.5 gap-y-1.5 short:mt-1 ${big ? 'max-w-[34rem]' : ''}`}>
      <p lang="en" className="w-full text-center font-ui text-[0.8125rem] font-bold uppercase tracking-[.08em] text-ink-3">Been here before? Sign in</p>
      <a href="/me" onClick={(e) => { e.preventDefault(); navigate('/me'); }} className={door}>
        <HealthPicture size={big ? 50 : 44} />
        <span className="min-w-0 flex-1 leading-tight">
          <b key={cl} lang={cl} className="anim-fade block truncate font-display text-[1.0625rem] font-bold leading-snug text-ink">{t('myHealth', cl)}</b>
          <span lang="en" className="block truncate font-ui text-[0.78125rem] font-semibold text-ink-3">Patient sign in</span>
        </span>
        <span className="text-ink-3 transition-transform duration-fast group-hover:translate-x-0.5"><Glyph name="arrow" size={18} /></span>
      </a>
      <a href="/doctor" onClick={(e) => { e.preventDefault(); navigate('/doctor'); }} className={door} lang="en">
        <span className="block h-[44px] w-[44px] shrink-0 overflow-hidden rounded-full bg-sky-soft" style={{ width: big ? 50 : 44, height: big ? 50 : 44 }}>
          <DoctorAvatar gender="f" size={big ? 50 : 44} />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <b className="block whitespace-nowrap font-ui text-[0.9375rem] font-extrabold leading-snug text-ink">{t('imDoctor', 'en')}</b>
          <span className="block truncate font-ui text-[0.78125rem] font-semibold text-ink-3">Doctor sign in</span>
        </span>
        <span className="text-ink-3 transition-transform duration-fast group-hover:translate-x-0.5"><Glyph name="arrow" size={18} /></span>
      </a>
    </nav>
  );
}

export function PrivacyLine({ language, className = '' }) {
  const ul = uiLang(language);
  return (
    <p lang={ul} className={`mt-1.5 flex items-center justify-center gap-1.5 text-center text-[0.84375rem] font-semibold leading-snug text-ink-3 tall:text-[1rem] ${className}`}>
      <Glyph name="shield" size={16} />
      {t('private', ul)}
    </p>
  );
}

function NoKeyCard({ ready, onSample }) {
  return (
    <Card tone="white" className="flex w-full flex-col items-center gap-2 px-4 py-4 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-full bg-mari-soft text-mari-ink"><Glyph name="volumeOff" size={26} /></span>
      <p lang="hi" className="font-display text-[1.125rem] font-bold leading-snug text-ink">{t('noVoiceTitle', 'hi')}</p>
      <p lang="en" className="-mt-1 font-ui text-[0.9375rem] font-semibold text-ink-2">{t('noVoiceTitle', 'en')}</p>
      <Button size="md" icon="play" disabled={!ready} onClick={onSample} className="mt-1 w-full">
        <span lang="hi">{t('watchSample', 'hi')}</span>
      </Button>
      <span lang="en" className="font-ui text-caption text-ink-3">{t('watchSample', 'en')}</span>
    </Card>
  );
}

// ================================================================================================
// Waiting for the first words
// ================================================================================================
export function FirstWords({ cycleLang }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-2 text-center">
      <p key={cycleLang} lang={cycleLang} className="anim-fade font-display text-[1.875rem] font-bold leading-[1.4] text-ink">{t('troubling', cycleLang)}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-1.5">
        {GREETING_LANGS.filter((l) => l !== cycleLang).slice(0, 4).map((l) => (
          <span key={l} lang={l} className="rounded-full bg-white/70 px-3 py-0.5 font-display text-[0.9375rem] font-semibold text-ink-3">{greeting(l)}</span>
        ))}
      </div>
    </div>
  );
}

// ================================================================================================
// Confirm (read-back)
// ================================================================================================
const words = (s) => String(s || '').toLowerCase().split(/[\s,.;:!?।]+/).filter((w) => w.length > 1);

/** Read-back points with a picture each: matched to the closest fact by shared words; identity first. */
function checklist(readback, facts) {
  const fs = facts || [];
  const name = fs.find((f) => f.kind === 'name');
  const phone = fs.find((f) => f.kind === 'phone');
  const rows = [];
  if (name || phone) rows.push({ kind: name ? 'name' : 'phone', text: name?.text || phone?.text, sub: name && phone ? phone.text : null, identity: true });
  const covered = new Set();
  const points = readback?.length ? readback : fs.filter((f) => f.kind !== 'name' && f.kind !== 'phone').map((f) => f.text);
  for (const p of points) {
    const pw = words(p);
    if ((name && p.includes(name.text)) || (phone && p.replace(/\D/g, '').includes(String(phone.text).replace(/\D/g, '')) && pw.length < 6)) continue; // already the identity row
    let best = null;
    let bestScore = 0;
    for (const f of fs) {
      if (f.kind === 'name' || f.kind === 'phone') continue;
      const fw = words(f.text);
      const score = fw.filter((w) => pw.some((x) => x.startsWith(w.slice(0, Math.max(3, w.length - 2))) || w.startsWith(x.slice(0, Math.max(3, x.length - 2))))).length / Math.max(1, fw.length);
      if (score > bestScore) { bestScore = score; best = f; }
    }
    const fact = fs.find((f) => f.text === p);
    const matched = fact || (bestScore >= 0.34 ? best : null);
    if (matched) covered.add(matched);
    rows.push({ kind: matched ? matched.kind : rows.length ? 'other_symptoms' : 'problem', text: p });
  }
  // A short read-back still shows everything that was understood: add facts no point covered.
  for (const f of fs) {
    if (f.kind === 'name' || f.kind === 'phone' || covered.has(f)) continue;
    const fw = words(f.text);
    const inSome = rows.some((r) => { const rw = words(r.text); return fw.length && fw.filter((w) => rw.some((x) => x.startsWith(w.slice(0, Math.max(3, w.length - 2))))).length / fw.length >= 0.5; });
    if (!inSome) rows.push({ kind: f.kind, text: f.text });
  }
  return rows.slice(0, 8);
}

export function ConfirmView({ v, onYes, onChange }) {
  const ul = uiLang(v.language);
  const lp = prefix(v.language);
  const rows = checklist(v.result?.readback || v.turn?.readback, v.facts);
  const state = shownState(v);
  const speaking = state === 'speaking' || state === 'thinking';
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-2 tall:justify-center">
      <div className="mt-2 flex items-center gap-3 px-0.5">
        <ClipboardPicture size={54} />
        <div className="min-w-0">
          <h2 lang={ul} className="font-display text-[1.5rem] font-bold leading-[1.3] text-ink">{t('confirmTitle', ul)}</h2>
          <p lang={ul} className="font-display text-[0.96875rem] font-medium leading-snug text-ink-2">{t('confirmSub', ul)}</p>
        </div>
      </div>
      <Card className="anim-rise mt-3 px-4 py-1">
        <ul>
          {rows.map((r, i) => (
            <li key={i} className="flex items-center gap-3 border-b-[1.5px] border-dashed border-[#D5EBDC] py-2 last:border-0">
              <FactPicture kind={factKind(r.kind)} size={38} />
              <span lang={lp} className="min-w-0 flex-1 font-display text-[1.125rem] font-semibold leading-[1.4] text-ink">
                {r.text}
                {r.sub && <small className="block text-[0.9375rem] font-medium text-ink-2">{r.sub}</small>}
              </span>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-teal-soft text-teal"><Glyph name="check" size={16} /></span>
            </li>
          ))}
        </ul>
      </Card>
      <div className="mt-3 flex flex-col gap-2">
        <Button icon="check" onClick={onYes} disabled={speaking && state === 'thinking'} lang={ul}>{t('yes', ul)}</Button>
        <Button variant="change" size="md" icon="pencil" onClick={onChange} disabled={state === 'thinking'} lang={ul}>{t('change', ul)}</Button>
      </div>
      <div className="mt-auto flex items-center justify-center gap-1 pt-3">
        <Kolam state={state} levelRef={v.levelRef} size={88} onTap={v.tap} label={stateLabel(v, state)} still={v.still} />
        <p lang={ul} className={`font-display text-[1.0625rem] font-bold leading-snug ${state === 'speaking' ? 'text-coral-ink' : state === 'thinking' ? 'text-mari-ink' : 'text-teal-deep'}`}>
          {state === 'confirming' || state === 'listening' ? t('sayYes', ul) : stateLabel(v, state)}
          {ul !== 'en' && (state === 'confirming' || state === 'listening') && <small lang="en" className="block font-ui text-[0.84375rem] font-semibold text-ink-3">{t('sayYes', 'en')}</small>}
        </p>
      </div>
    </div>
  );
}

// ================================================================================================
// Visit pass
// ================================================================================================
function today(lang) {
  try {
    return new Intl.DateTimeFormat(lang || 'en-IN', { day: 'numeric', month: 'long' }).format(new Date());
  } catch {
    return new Date().toDateString();
  }
}

const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The department in the patient's words and in English, each said once. The server may send the local name
 * with the English one in brackets ("ನರರೋಗ ವಿಭಾಗ (Neurology)"), with it appended ("Heart care - Cardiology"),
 * or only the English name; brackets never reach the screen, and a local name that is just the English one
 * is dropped so the English line is not repeated.
 */
function departmentNames(local, english) {
  const en = String(english || '').trim() || null;
  let loc = String(local || '')
    .replace(/\s*[(（[][^()（）[\]]*[)）\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (en) loc = loc.replace(new RegExp(`\\s*(?:[-–—:|/·,]\\s*)?${escapeRe(en)}\\s*$`, 'i'), '').trim();
  loc = loc.replace(/[\s\-–—:|/·,]+$/, '').trim();
  if (!loc || (en && loc.toLowerCase() === en.toLowerCase())) loc = null;
  return { local: loc, english: en, localIsLatin: Boolean(loc) && !/[^\u0000-\u024F]/.test(loc) };
}

export function PassView({ result, facts, language, footer }) {
  const ul = uiLang(language);
  const lp = prefix(language);
  const r = result || {};
  const name = (facts || []).find((f) => f.kind === 'name')?.text;
  const doctor = r.doctor;
  const online = doctor?.mode === 'online';
  const dept = departmentNames(r.departmentLocal, r.department);
  const next = online
    ? [{ kind: 'wait', key: 'next1Online' }, { kind: 'listens', key: 'next2' }, { kind: 'video', key: 'next3Online' }]
    : [{ kind: 'wait', key: 'next1' }, { kind: 'listens', key: 'next2' }, { kind: 'called', key: 'next3' }];
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-2 pt-2 tall:justify-center">
      <article className="anim-rise relative shrink-0" style={{ filter: 'drop-shadow(0 22px 26px rgba(18,38,26,.28))' }}>
        {/* ticket top */}
        <div className="relative overflow-hidden rounded-t-[28px] px-4 pb-4 pt-3.5 text-white" style={{ background: 'linear-gradient(160deg,#0B9E3A 0%,#0B6B2B 100%)' }}>
          <div aria-hidden className="absolute -right-12 -top-14 h-[180px] w-[180px] rounded-full" style={{ background: 'radial-gradient(circle,rgba(255,213,138,.5),rgba(255,213,138,0) 65%)' }} />
          <div className="relative flex items-start justify-between gap-2">
            <div className="min-w-0">
              <small lang={ul} className="block font-display text-[0.9375rem] font-semibold leading-snug">{t('yourToken', ul)}</small>
              <TokenBadge token={r.token || '—'} size="lg" tone="white" className="mt-0.5" />
              <p lang={lp} className="mt-1.5 truncate font-display text-[1rem] font-semibold leading-snug opacity-95">
                {name ? `${name} · ` : ''}<span lang={ul}>{t('today', ul)}, {today(ul === 'en' ? 'en-IN' : language)}</span>
              </p>
            </div>
            <span className="grid h-[84px] w-[84px] shrink-0 place-items-center rounded-full bg-[#FFFFFF]" style={{ boxShadow: '0 0 0 4px rgba(255,255,255,.18), 0 10px 18px -8px rgba(0,0,0,.4)' }}>
              <Kolam variant="seal" size={76} />
            </span>
          </div>
          <div className="relative mt-3 flex items-center gap-3 rounded-[20px] bg-white/[.13] py-2 pl-2 pr-3">
            <DeptTile department={r.department} size={60} />
            <div className="min-w-0">
              <b lang={dept.local ? (dept.localIsLatin ? 'en' : lp) : 'en'} className="block font-display text-[1.3125rem] font-bold leading-[1.3]">{dept.local || dept.english}</b>
              {dept.local && dept.english && <span lang="en" className="block font-ui text-[0.9375rem] font-semibold leading-snug">{dept.english}</span>}
            </div>
          </div>
        </div>
        {/* middle */}
        <div className="bg-paper px-4 pb-3 pt-3">
          {r.reason && (
            <>
              <div lang={ul} className="font-display text-[0.8125rem] font-bold leading-snug text-ink-3">{t('whyHere', ul)}</div>
              <p lang={lp} className="font-display text-[1.0625rem] font-medium leading-[1.55] text-ink">{r.reason}</p>
            </>
          )}
          {doctor && (
            <div className="mt-3 flex items-center gap-3">
              <span className="block h-[52px] w-[52px] shrink-0 overflow-hidden rounded-full" style={{ boxShadow: '0 0 0 3px #fff, 0 4px 10px -4px rgba(0,0,0,.25)' }}>
                <DoctorAvatar gender={doctor.gender === 'f' ? 'f' : 'm'} size={52} />
              </span>
              <div className="min-w-0 flex-1">
                {/* The doctor's name in the patient's script when the server sends it (doctor.nameLocal), Latin beneath. */}
                <b lang={doctor.nameLocal ? lp : 'en'} className="block font-display text-[1.125rem] font-bold leading-snug text-ink">{doctor.nameLocal || doctor.name}</b>
                {doctor.nameLocal && doctor.nameLocal !== doctor.name && <span lang="en" className="block font-ui text-[0.84375rem] font-semibold leading-snug text-ink-2">{doctor.name}</span>}
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span lang={ul} className="font-display text-[0.875rem] font-medium leading-snug text-ink-2">{t(doctor.gender === 'f' ? 'willSeeF' : 'willSee', ul)}</span>
                  <ModeBadge mode={doctor.mode} text={t(online ? 'online' : 'inClinic', ul)} lang={ul} className="!min-h-8" />
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="tear relative h-[26px] bg-paper">
          <div className="absolute left-[22px] right-[22px] top-3 border-t-[2.5px] border-dashed border-[#BFDCC8]" />
        </div>
        {/* bottom */}
        <div className="rounded-b-[28px] bg-paper px-3.5 pb-3.5 pt-0.5">
          <div lang={ul} className="mx-0.5 mb-1.5 font-display text-[0.9375rem] font-bold leading-snug text-ink-2">{t('whatNext', ul)}</div>
          <ol className="flex gap-2">
            {next.map((n, i) => (
              <li key={i} className="relative flex-1 rounded-[18px] bg-[#F3FAF5] px-1.5 pb-2.5 pt-2 text-center">
                <b className="absolute left-2 top-1.5 font-ui text-[0.75rem] font-extrabold text-ink-3">{i + 1}</b>
                <NextPicture kind={n.kind} size={40} className="mx-auto mb-0.5 block" />
                <p lang={ul} className="font-display text-[0.875rem] font-semibold leading-[1.35] text-ink">{t(n.key, ul)}</p>
              </li>
            ))}
          </ol>
        </div>
      </article>
      <div className="anim-rise mx-0.5 mt-3 flex items-center gap-3 rounded-[20px] bg-white/70 px-3.5 py-2.5" style={{ boxShadow: '0 0 0 1px #D5EBDC', animationDelay: '200ms' }}>
        <SentPicture size={40} />
        <div lang={ul}>
          <b className="block font-display text-[1rem] font-bold leading-snug text-teal-deep">{t('sent', ul)}</b>
          <small className="block font-display text-[0.875rem] font-medium leading-snug text-ink-2">{t('doctorHears', ul)}</small>
        </div>
      </div>
      {footer}
    </div>
  );
}

// ================================================================================================
// Emergency (stage "urgent"): calm, full screen, one huge Call 108. Staff close it with a long press.
// ================================================================================================
const HOLD_MS = 1500;

/** Staff-only close: press and hold (pointer, or Enter/Space held) for 1.5 s; a ring fills while holding. */
function StaffClose({ language, onClose }) {
  const ul = uiLang(language);
  const [holding, setHolding] = useState(false);
  const timer = useRef(null);
  const start = () => {
    clearTimeout(timer.current);
    setHolding(true);
    timer.current = setTimeout(onClose, HOLD_MS);
  };
  const stop = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const onKey = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (e.type === 'keydown' && !e.repeat) start();
    if (e.type === 'keyup') stop();
  };
  const R = 15;
  const C = 2 * Math.PI * R;
  return (
    <button
      type="button"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={onKey}
      onKeyUp={onKey}
      onBlur={stop}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={t('staffClose', ul)}
      className="mx-auto mt-3 flex min-h-12 select-none items-center gap-2.5 rounded-full px-3.5 text-left text-ink-3 transition-colors duration-fast hover:bg-white/60"
      style={{ touchAction: 'none', WebkitUserSelect: 'none' }}
    >
      <span className="relative grid h-9 w-9 shrink-0 place-items-center" aria-hidden>
        <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90">
          <circle cx="18" cy="18" r={R} fill="rgba(255,255,255,.7)" stroke="#D5EBDC" strokeWidth="2.5" />
          <circle
            cx="18" cy="18" r={R} fill="none" stroke="#9E1C16" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={C}
            strokeDashoffset={holding ? 0 : C}
            style={{ transition: holding ? `stroke-dashoffset ${HOLD_MS}ms linear` : 'stroke-dashoffset 150ms ease-out' }}
          />
        </svg>
        <Glyph name="close" size={16} />
      </span>
      <span lang={ul} className="font-display text-[0.875rem] font-semibold leading-snug">
        {t('staffClose', ul)}
        {ul !== 'en' && <span lang="en" className="block font-ui text-[0.75rem] font-semibold leading-tight">{t('staffClose', 'en')}</span>}
      </span>
    </button>
  );
}

export function Emergency({ text, language, token, onClose }) {
  const ul = uiLang(language);
  const lp = prefix(language);
  const [desk, setDesk] = useState(false);
  const root = useRef(null);
  useHideDemoNav();
  useEffect(() => {
    root.current?.focus();
  }, []);
  return (
    <div ref={root} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby="em-title" aria-describedby="em-text" className="world world-alarm anim-fade-slow fixed inset-0 z-50 overflow-y-auto outline-none">
      <div className="mx-auto flex min-h-full max-w-[34rem] flex-col px-4 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] tall:max-w-[40rem] land:max-w-[64rem] land:px-8">
        <div className="my-auto grid gap-x-10 py-2 land:grid-cols-2 land:items-center">
          <div className="flex flex-col">
            <AmbulancePicture className="mx-auto h-[180px] w-[232px] shrink-0 short:h-[140px] short:w-[180px] tall:h-[230px] tall:w-[296px]" />
            <h2 id="em-title" lang={ul} className="mt-1 text-center font-display text-[2rem] font-extrabold leading-[1.3] text-red-deep short:text-[1.625rem] tall:text-[2.5rem]">{t('getHelp', ul)}</h2>
            <p id="em-text" lang={lp} className="mx-1 mt-1.5 text-center font-display text-[1.1875rem] font-medium leading-[1.55] text-ink short:text-[1.0625rem] tall:text-[1.375rem]">{text}</p>
          </div>
          <div className="flex flex-col">
            <a href="tel:108" className="btn btn-danger relative mt-6 min-h-[104px] rounded-[30px] px-4 land:mt-0" lang={ul}>
              <span aria-hidden className="anim-calm pointer-events-none absolute -inset-2 rounded-[38px] border-[3px] border-[rgba(195,38,31,.35)]" />
              <span className="grid h-[60px] w-[60px] shrink-0 place-items-center rounded-full bg-white/20"><Glyph name="phone" size={34} /></span>
              <span className="text-left">
                <b className="block text-[1.875rem] font-extrabold leading-[1.15] short:text-[1.5rem]">{t('call', ul)}</b>
                <span className="text-[1rem] font-semibold opacity-95">{t('freeAmbulance', ul)}</span>
              </span>
            </a>
            <button type="button" onClick={() => setDesk(true)} aria-expanded={desk} className="btn mt-3.5 min-h-[62px] rounded-[22px] bg-white text-[1.25rem] text-ink" style={{ boxShadow: '0 0 0 2px #F2CFC8 inset, 0 10px 20px -14px rgba(160,40,30,.5)' }} lang={ul}>
              <span className="text-coral-ink"><Glyph name="person" size={28} /></span>
              {t('person', ul)}
            </button>
            {desk && <p role="status" lang={ul} className="anim-rise mt-3 rounded-[18px] bg-white px-4 py-3 text-center font-display text-[1.25rem] font-bold leading-snug text-ink shadow-2">{t('frontDesk', ul)}</p>}
            <div className="mt-4 flex items-center gap-3 rounded-[20px] bg-white/75 px-3.5 py-3">
              <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full bg-teal-soft text-teal"><Glyph name="check" size={20} /></span>
              <p lang={ul} className="font-display text-[0.96875rem] font-medium leading-[1.45] text-ink-2">
                <b className="font-bold text-ink">{t('doctorTold', ul)}</b>
                {!desk && <> {t('frontDesk', ul)}</>}
                {token && <> · {t('token', ul)} <b className="font-ui font-extrabold text-ink">{token}</b></>}
              </p>
            </div>
          </div>
        </div>
        <StaffClose language={language} onClose={onClose} />
      </div>
    </div>
  );
}

// ================================================================================================
// Fallbacks
// ================================================================================================
export function TypeSheet({ language, onSend, onClose }) {
  const ul = uiLang(language);
  const [text, setText] = useState('');
  useHideDemoNav();
  const submit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSend(text);
    setText('');
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };
  return (
    <form onSubmit={submit} onKeyDown={onKeyDown} aria-label={t('type', ul)} className="anim-sheet fixed inset-x-0 bottom-0 z-40 mx-auto max-w-[34rem] rounded-t-[28px] bg-paper px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-3" lang={ul}>
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-2 font-display text-[1rem] font-bold text-teal-deep"><Glyph name="keyboard" size={22} />{t('type', ul)}</span>
        <button type="button" onClick={onClose} aria-label={t('close', ul)} className="grid h-12 w-12 place-items-center rounded-full text-ink-3"><Glyph name="close" size={22} /></button>
      </div>
      <div className="flex items-center gap-2">
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('typeHere', ul)}
          aria-label={t('typeHere', ul)}
          className="h-14 min-w-0 flex-1 rounded-full border-2 border-line bg-white px-5 font-display text-[1.125rem] text-ink placeholder:text-ink-3 focus:border-teal-mid focus:outline-none"
        />
        <button type="submit" aria-label={t('send', ul)} disabled={!text.trim()} className="grid h-14 w-14 shrink-0 place-items-center rounded-full text-white shadow-teal disabled:opacity-50" style={{ background: 'linear-gradient(180deg,#0B9E3A,#0A8431)' }}>
          <Glyph name="send" size={24} />
        </button>
      </div>
    </form>
  );
}

export function MicBlockedCard({ language, onRetry, onType }) {
  const ul = uiLang(language);
  return (
    <Card tone="white" className="anim-rise flex w-full flex-col items-center gap-2 px-4 py-4 text-center" lang={ul}>
      <span className="grid h-14 w-14 place-items-center rounded-full bg-coral-soft text-coral-ink"><Glyph name="micOff" size={30} /></span>
      <p className="font-display text-[1.25rem] font-bold leading-snug text-ink">{t('micOff', ul)}</p>
      <p className="font-display text-[1rem] font-medium leading-snug text-ink-2">{t('micOffBody', ul)}</p>
      <div className="mt-1 flex w-full flex-col gap-2">
        <Button size="md" icon="keyboard" onClick={onType}>{t('type', ul)}</Button>
        <Button variant="secondary" size="sm" icon="refresh" onClick={onRetry}>{t('tryAgain', ul)}</Button>
      </div>
    </Card>
  );
}

const KIOSK_SECONDS = 20;
export function KioskNext({ language, onReset }) {
  const ul = uiLang(language);
  const [left, setLeft] = useState(KIOSK_SECONDS);
  useEffect(() => {
    if (left <= 0) return onReset();
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [left, onReset]);
  const R = 26;
  const C = 2 * Math.PI * R;
  return (
    <button type="button" onClick={onReset} className="btn btn-quiet min-h-[60px] gap-3 rounded-full pl-1.5 pr-5 text-[1.125rem]" lang={ul}>
      <span className="relative grid h-[52px] w-[52px] place-items-center text-teal">
        <svg viewBox="0 0 60 60" className="absolute inset-0 -rotate-90" aria-hidden>
          <circle cx="30" cy="30" r={R} fill="#fff" stroke="#D5EBDC" strokeWidth="4" />
          <circle cx="30" cy="30" r={R} fill="none" stroke="#0B9E3A" strokeWidth="4" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - left / KIOSK_SECONDS)} style={{ transition: 'stroke-dashoffset 1s linear' }} />
        </svg>
        <b className="relative font-ui text-[1rem] font-extrabold">{left}</b>
      </span>
      {t('next', ul)}
    </button>
  );
}
