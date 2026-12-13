// MySummary (/c/:cid/summary): what the doctor will know, read aloud on request. Wireframe: wireframes/MySummary.dc.html
// "Hear it in <language>": the recorded brief when the server has one, else the browser's speech synthesis.
import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Screen, TopBar, NurseSays, FactsCard, TextButton, Icon, C } from '../../ui/index.js';
import { fileUrl } from '../../api.js';
import { useSay } from '../../voice/say.js';
import { useLang, nurse } from '../../i18n/index.js';
import { useConsult, Pending } from './shared.jsx';

const BCP47 = { te: 'te-IN', hi: 'hi-IN', ta: 'ta-IN', kn: 'kn-IN', bn: 'bn-IN', mr: 'mr-IN', en: 'en-IN' };

/** What is read aloud: the nurse's line, then the facts. */
function spokenText(intake) {
  const i = intake || {};
  const facts = [
    i.concern && `${i.concern}${i.since ? `, ${i.since}` : ''}.`,
    i.fever && `Fever: ${i.fever}.`,
    i.also && `Also: ${i.also}.`,
    i.bpSugar && `BP or sugar: ${i.bpSugar}.`,
  ].filter(Boolean).join(' ');
  return `${nurse('MySummary.check')} ${facts || i.briefText || ''}`.trim();
}

function seconds(text) {
  const words = String(text).split(/\s+/).filter(Boolean).length;
  return Math.max(5, Math.round(words / 2.4 / 5) * 5);
}

export default function MySummary() {
  const { cid } = useParams();
  const [params] = useSearchParams();
  const res = useConsult(cid);
  const { lang, name: langName } = useLang();
  const [note, setNote] = useState(null);
  // "Hear it": Aarogya's own voice, in the patient's language (never the phone's reading voice when voice is on).
  const say = useSay(`/api/consults/${cid}/summary-audio?lang=${lang}`, { role: 'patient', fallbackText: spokenText(res.data?.intake), fallbackLang: BCP47[lang] || 'en-IN' });
  const playing = say.playing;

  // Back goes Home: going back into Talk would start a second talk and a second consultation.
  if (!res.data) return <Pending res={res} title="Your summary" back="/" />;
  const c = res.data;
  const text = spokenText(c.intake);
  const reports = c.reports || [];

  const hear = () => { setNote(null); say.toggle(); };
  // The choice: see a doctor in person (real doctors near them for this department) or a doctor calls back.
  // Whatever they asked Aarogya for during the talk comes first.
  const inPersonFirst = params.get('next') === 'visit' || c.type === 'visit';
  const department = c.intake?.department || '';
  const inPerson = (
    <ChoiceButton to={`/visit/location?cid=${cid}`} icon="building" testid="summary-inperson" primary={inPersonFirst}
      title="In person" sub={`${department && !/general/i.test(department) ? `${department} doctors` : 'Doctors'} near you · pick one and book a visit`} />
  );
  const online = (
    <ChoiceButton to={`/c/${cid}/doctor`} icon="phone" testid="summary-online" primary={!inPersonFirst}
      title="Online" sub="A doctor calls you back on this phone" />
  );

  return (
    <Screen testid="mysummary">
      <TopBar back="/" title="Your summary" />
      <NurseSays k="MySummary.check" />
      <button type="button" onClick={hear} data-testid="summary-hear" aria-pressed={playing}
        style={{ display: 'flex', alignItems: 'center', gap: 14, minHeight: 72, padding: '12px 16px', border: `1px solid ${C.green}`, borderRadius: 14, background: C.tint,
          fontFamily: 'inherit', textAlign: 'left', color: C.text, cursor: 'pointer' }}>
        <span style={{ width: 48, height: 48, borderRadius: 24, background: C.green, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {playing ? <Icon name="pause" size={18} color="#FFFFFF" fill="#FFFFFF" /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true"><path d="M8 5l11 7-11 7z" /></svg>}
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 17, fontWeight: 600 }}>{say.preparing ? 'Getting it ready…' : playing ? 'Playing…' : `Hear it in ${langName}`}</span>
          <span style={{ fontSize: 14, color: C.muted }}>{say.error || (say.preparing ? 'About 15 seconds the first time' : playing ? 'Tap to stop' : `${seconds(text)} seconds`)}</span>
        </span>
      </button>
      {note ? <div role="status" style={{ fontSize: 14, color: C.muted }}>{note}</div> : null}
      {c.intake?.forPatient ? (
        <div data-testid="summary-paragraph" style={{ padding: 16, borderRadius: 16, background: C.tint, fontSize: 16, lineHeight: 1.6 }}>{c.intake.forPatient}</div>
      ) : null}
      {c.intake?.forPatient ? (
        <details style={{ border: `1px solid ${C.border}`, borderRadius: 14, padding: '0 14px' }}>
          <summary style={{ minHeight: 48, display: 'flex', alignItems: 'center', fontSize: 15, fontWeight: 600, color: C.dark, cursor: 'pointer' }}>Short facts the doctor also sees</summary>
          <div style={{ paddingBottom: 14 }}><FactsCard intake={c.intake} title="" /></div>
        </details>
      ) : <FactsCard intake={c.intake} />}
      {c.intake?.department ? (
        <div data-testid="summary-department" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 16, borderRadius: 16, border: `1px solid ${C.green}`, background: C.white }}>
          <div style={{ fontSize: 13, color: C.muted }}>Aarogya suggests</div>
          <div style={{ fontSize: 19, fontWeight: 600, color: C.dark }}>{c.intake.department}</div>
          {c.intake.departmentReason ? <div style={{ fontSize: 15, lineHeight: 1.5, color: C.text }}>{c.intake.departmentReason}</div> : null}
          {c.intake.seeToday ? <div style={{ fontSize: 14, fontWeight: 600, color: C.dangerText }}>A doctor should see you today.</div> : null}
        </div>
      ) : null}
      <Link to={`/reports/add?cid=${cid}&back=/c/${cid}/summary`} data-testid="summary-reports"
        style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, boxSizing: 'border-box', padding: '10px 16px', border: `1px solid ${C.border}`, background: C.white,
          borderRadius: 12, color: C.text, textDecoration: 'none' }}>
        <Icon name="file" size={22} color={C.green} />
        <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>Reports</span>
          <span style={{ fontSize: 14, color: C.muted }} data-testid="summary-reports-count">
            {reports.length ? `${reports.length} added · add more` : 'None added · add one'}
          </span>
        </span>
        <Icon name="chevron" size={20} color={C.dark} />
      </Link>
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 600, color: C.text }}>How do you want to see the doctor?</div>
        {inPersonFirst ? <>{inPerson}{online}</> : <>{online}{inPerson}</>}
        <TextButton to={`/${c.intake?.via === 'type' ? 'type' : 'talk'}?cid=${cid}`} size={15} testid="summary-wrong">Something is wrong? Tell Aarogya</TextButton>
      </div>
    </Screen>
  );
}

/** One of the two ways to see a doctor: a big tappable row (icon, title, one line). */
function ChoiceButton({ to, icon, title, sub, testid, primary }) {
  return (
    <Link to={to} data-testid={testid}
      style={{ display: 'flex', alignItems: 'center', gap: 14, minHeight: 72, padding: '12px 16px', boxSizing: 'border-box', borderRadius: 14, textDecoration: 'none',
        background: primary ? C.primary : C.white, color: primary ? C.white : C.text, border: primary ? 0 : `1px solid ${C.green}` }}>
      <span style={{ width: 44, height: 44, borderRadius: 22, background: primary ? 'rgba(255,255,255,0.18)' : C.tint, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Icon name={icon} size={22} color={primary ? C.white : C.green} />
      </span>
      <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 17, fontWeight: 600 }}>{title}</span>
        <span style={{ fontSize: 14, lineHeight: 1.4, opacity: primary ? 0.92 : 1, color: primary ? C.white : C.muted }}>{sub}</span>
      </span>
      <Icon name="chevron" size={20} color={primary ? C.white : C.dark} />
    </Link>
  );
}
