// Patient header (mock A + C): department tile, Latin name with the native-script name beside it, age,
// phone and visit count, chips, the token shown large; then the one-line REASON strip with the red-flag
// status. The urgent reason says what the patient reported, never a diagnosis.
import { DeptPicture, DeptTile, Glyph } from '../ui/index.js';
import { endonym, prefix } from '../lib/i18n.js';
import { agoLong, languageEn, ordinal, phoneLabel, reasonLine, shownName, timeOfDay } from './format.js';

function Chip({ children, tone = '', lang, icon }) {
  return (
    <span lang={lang} className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-white/85 px-3 text-[0.9375rem] font-bold leading-tight text-ink-2 shadow-[0_0_0_1px_#D5EBDC] ${tone}`}>
      {icon && <Glyph name={icon} size={17} />}
      {children}
    </span>
  );
}

export function ReasonStrip({ visit }) {
  if (visit.urgent) {
    return (
      <div role="alert" className="flex items-start gap-3 rounded-[20px] bg-red px-4 py-3 text-white shadow-red sm:px-5">
        <Glyph name="alert" size={26} className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[1.0625rem] font-bold leading-snug">
            <span className="font-extrabold">Urgent</span>
            <span className="mx-1.5 opacity-70">·</span>
            {visit.urgentReason || 'Red flag reported during intake'}
          </p>
          <p className="mt-0.5 text-[0.84375rem] font-semibold leading-snug text-white/90">What the patient reported, not a diagnosis · told to get emergency care now · {agoLong(visit.createdAt)}</p>
        </div>
      </div>
    );
  }
  const reason = reasonLine(visit);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[20px] bg-white/80 px-4 py-3 shadow-[0_1px_0_#fff_inset,0_0_0_1px_#D5EBDC,0_10px_20px_-18px_rgba(18,38,26,.6)] sm:px-5">
      <span className="font-ui text-[0.8125rem] font-extrabold uppercase tracking-[.08em] text-ink-3">Reason</span>
      <p className="min-w-[13rem] flex-1 text-[1.0625rem] font-extrabold leading-snug text-ink">{reason || 'Not stated'}</p>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-leaf-soft px-3 py-1 text-[0.9375rem] font-bold text-leaf-ink">
        <Glyph name="shield" size={18} />
        No red flags reported
      </span>
    </div>
  );
}

export default function PatientHeader({ visit, history, onBack }) {
  const p = visit.patient || {};
  const named = Boolean(p.name);
  const lp = prefix(visit.language);
  const visits = history?.visits?.length || 0;
  const meta = [
    p.age != null ? `${p.age} yrs` : 'Age not given',
    p.phone ? phoneLabel(p.phone) : 'No phone given',
    visits > 1 ? `${ordinal(visits)} visit` : history ? 'First visit' : null,
    `arrived ${timeOfDay(visit.createdAt)}`,
  ].filter(Boolean);

  return (
    <header className="flex flex-col gap-3">
      <div className="flex items-start gap-3 sm:gap-4">
        {onBack && (
          <button type="button" onClick={onBack} aria-label="Back to the queue" className="-ml-1 grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/80 text-ink shadow-1 md:hidden">
            <Glyph name="back" size={24} />
          </button>
        )}
        <DeptTile department={visit.department} size={64} className={`hidden sm:grid ${visit.urgent ? '!bg-[#FDE0DA]' : ''}`} />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 leading-tight">
            <span className={`break-words font-ui text-[1.5rem] font-extrabold text-ink sm:text-[1.75rem] ${named ? '' : 'italic text-ink-2'}`}>{shownName(p, visit.language)}</span>
            {p.nameNative && p.nameNative !== p.name && (
              <span lang={lp} className="font-display text-[1.25rem] font-semibold text-ink-2 sm:text-[1.375rem]">
                {p.nameNative}
              </span>
            )}
          </h1>
          <p className="mt-1 text-[0.9375rem] font-semibold text-ink-2">{meta.join(' · ')}</p>
          {history?.patient?.conditions?.length > 0 && (
            <p className="mt-1 flex items-start gap-1.5 text-[0.875rem] font-semibold text-sky-ink">
              <Glyph name="calendar" size={16} className="mt-0.5 shrink-0" />
              <span>On record: {history.patient.conditions.join(' · ')}</span>
            </p>
          )}
        </div>
        {visit.token && (
          <div className="shrink-0 text-right">
            <div className="font-ui text-[0.75rem] font-extrabold uppercase tracking-[.12em] text-ink-3">Token</div>
            <b className={`block font-ui text-[1.75rem] font-extrabold leading-none tracking-[.02em] lg:text-[2.5rem] xl:text-[3rem] ${visit.urgent ? 'text-red-deep' : 'text-teal-deep'}`}>{visit.token}</b>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5 sm:pl-20">
        {!named && <Chip tone="!bg-sand" icon="person">Name not given</Chip>}
        <Chip>
          <DeptPicture department={visit.department} size={22} />
          {visit.department}
        </Chip>
        {visit.language && (
          <Chip icon="talk">
            <span lang={lp} className="font-display font-semibold">{endonym(visit.language)}</span>
            {!lp.startsWith('en') && <span className="text-ink-3">· {languageEn(visit.language)}</span>}
          </Chip>
        )}
        {visit.mode === 'online' ? (
          <Chip icon="video" tone="!bg-sky-soft !text-sky-ink">Online</Chip>
        ) : (
          <Chip icon="clinic" tone="!bg-mari-soft !text-mari-ink">In clinic</Chip>
        )}
        {visit.secondOpinion && <Chip tone="!bg-plum-soft !text-plum-ink">2nd opinion</Chip>}
        {visit.doctor?.name && <Chip icon="person">{visit.doctor.name}</Chip>}
      </div>
      <ReasonStrip visit={visit} />
    </header>
  );
}
