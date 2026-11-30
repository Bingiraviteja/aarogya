// My health home: greeting, today's medicines (big tap-to-mark doses by morning / afternoon / night), the next
// check-in call, the open visit pass, prescriptions with day N of M, past visits, "Talk to Aarogya".
// Phone: one column. Tablet or laptop held wide: two columns.
import { greeting, prefix, t, tf, uiLang } from '../lib/i18n.js';
import {
  Button, CheckinPicture, DeptPicture, DeptTile, Glyph, HealthPicture, Kolam, SlotPicture, TokenBadge, VisitsPicture,
} from '../ui/index.js';

const SLOTS = ['morning', 'afternoon', 'night'];
const card = 'rounded-[26px] bg-paper shadow-[0_0_0_1px_#D5EBDC,0_14px_26px_-22px_rgba(18,38,26,.7)]';

function Heading({ children, ul, icon, aside }) {
  return (
    <h2 lang={ul} className="mb-2 mt-1 flex items-center gap-2 px-1 font-display text-[1.1875rem] font-bold leading-snug text-ink">
      {icon && <span className="text-teal">{icon}</span>}
      {children}
      {aside && <span className="ml-auto font-ui text-[0.8125rem] font-bold text-ink-3">{aside}</span>}
    </h2>
  );
}

function clockTime(iso, lang) {
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : lang, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
  } catch {
    return '';
  }
}
function dayMonth(iso, lang) {
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : lang, { day: 'numeric', month: 'short' }).format(new Date(iso));
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------------------------------------
function Dose({ med, dose, ul, onDose }) {
  const st = dose.status;
  const taken = st === 'taken';
  const tone = taken
    ? 'bg-leaf-soft shadow-[0_0_0_2px_#9FD9B8]'
    : st === 'due'
      ? 'bg-white shadow-[0_0_0_2.5px_#F2A93B,0_10px_20px_-14px_rgba(196,127,18,.8)]'
      : st === 'missed'
        ? 'bg-white shadow-[0_0_0_2px_#9CCFB0]'
        : 'bg-white/70 shadow-[0_0_0_1px_#D5EBDC]';
  const label = taken ? t('takenDose', ul) : st === 'due' ? t('due', ul) : st === 'missed' ? t('missedDose', ul) : t('upcoming', ul);
  return (
    <button
      type="button"
      disabled={taken}
      onClick={() => onDose(med.prescriptionId, dose.slot)}
      aria-label={`${med.medicine}, ${t(dose.slot, ul)}: ${label}`}
      className={`flex min-h-[68px] w-full items-center gap-3 rounded-[20px] py-2 pl-2.5 pr-3 text-left transition-transform active:scale-[.98] ${tone}`}
    >
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-[15px] ${taken ? 'bg-leaf text-white' : 'bg-teal-soft text-teal-deep'}`}>
        {taken ? <span className="anim-tick"><Glyph name="check" size={28} /></span> : <Glyph name="pill" size={26} />}
      </span>
      <span className="min-w-0 flex-1">
        <b className="block truncate font-ui text-[1.0625rem] font-extrabold leading-snug text-ink">{med.medicine}</b>
        <span className="line-clamp-2 block font-ui text-[0.875rem] font-semibold leading-snug text-ink-2">{med.dose}</span>
      </span>
      <span lang={ul} className={`shrink-0 rounded-full px-3 py-1 font-display text-[0.9375rem] font-bold ${taken ? 'text-leaf-ink' : st === 'due' ? 'bg-mari-soft text-mari-ink' : st === 'missed' ? 'bg-coral-soft text-coral-ink' : 'text-ink-3'}`}>
        {label}
      </span>
    </button>
  );
}

function TodayMedicines({ medicines, ul, onDose }) {
  const bySlot = SLOTS.map((slot) => ({ slot, doses: medicines.flatMap((m) => (m.today || []).filter((d) => d.slot === slot).map((d) => ({ med: m, dose: d }))) })).filter((g) => g.doses.length);
  const all = bySlot.flatMap((g) => g.doses);
  const allTaken = all.length && all.every((x) => x.dose.status === 'taken');
  return (
    <section>
      <Heading ul={ul} icon={<Glyph name="pill" size={22} />} aside={all.length ? `${all.filter((x) => x.dose.status === 'taken').length}/${all.length}` : null}>{t('todayMeds', ul)}</Heading>
      {!medicines.length ? (
        <Empty picture={<CheckinPicture className="h-[78px] w-[104px] shrink-0" />} title={t('noMeds', ul)} body={t('noMedsSub', ul)} ul={ul} />
      ) : (
        <div className={`${card} flex flex-col gap-3 p-3`}>
          {allTaken ? (
            <p lang={ul} className="anim-rise flex items-center gap-2 rounded-[16px] bg-leaf-soft px-3 py-2 font-display text-[1rem] font-bold text-leaf-ink">
              <Glyph name="check" size={20} /> {t('allDoneToday', ul)}
            </p>
          ) : (
            <p lang={ul} className="flex items-center gap-1.5 px-1 font-display text-[0.9375rem] font-semibold text-ink-2">
              <Glyph name="check" size={17} className="text-teal" /> {t('tapWhenTaken', ul)}
            </p>
          )}
          {bySlot.map((g) => (
            <div key={g.slot} className="flex gap-3">
              <div className="flex w-[64px] shrink-0 flex-col items-center pt-1 text-center">
                <SlotPicture slot={g.slot} size={48} />
                <span lang={ul} className="mt-0.5 font-display text-[0.875rem] font-bold leading-tight text-ink-2">{t(g.slot, ul)}</span>
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {g.doses.map(({ med, dose }) => <Dose key={med.prescriptionId + dose.slot} med={med} dose={dose} ul={ul} onDose={onDose} />)}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function NextCall({ next, meds, ul }) {
  if (!next) return null;
  const rx = meds.find((m) => m.prescriptionId === next.prescriptionId);
  return (
    <section className={`${card} flex items-center gap-3 py-2.5 pl-2 pr-4`}>
      <CheckinPicture className="h-[74px] w-[98px] shrink-0" />
      <div className="min-w-0 flex-1" lang={ul}>
        <p className="font-display text-[1.0625rem] font-bold leading-snug text-ink">{t('nextCall', ul)}</p>
        <p className="font-display text-[1.5rem] font-bold leading-tight text-teal-deep">{new Date(next.dueAt).toDateString() === new Date().toDateString() || new Date(next.dueAt) < new Date() ? '' : `${dayMonth(next.dueAt, ul)} · `}{new Date(next.dueAt) < new Date() ? t('now', ul) : clockTime(next.dueAt, ul)}</p>
        <p className="font-display text-[0.875rem] font-medium leading-snug text-ink-2">{t('nextCallSub', ul)}{rx ? ` · ${rx.medicine}` : ''}</p>
      </div>
    </section>
  );
}

function VisitPass({ visit, ul, lp }) {
  if (!visit) return null;
  const doc = visit.doctor || {};
  return (
    <section>
      <Heading ul={ul} icon={<Glyph name="clinic" size={22} />}>{t('yourVisit', ul)}</Heading>
      <div className="relative overflow-hidden rounded-[26px] p-4 text-white" style={{ background: 'linear-gradient(160deg,#0B9E3A 0%,#0B6B2B 100%)', boxShadow: '0 18px 28px -18px rgba(11,107,43,.8)' }}>
        <div aria-hidden className="absolute -right-12 -top-14 h-[170px] w-[170px] rounded-full" style={{ background: 'radial-gradient(circle,rgba(255,213,138,.45),rgba(255,213,138,0) 65%)' }} />
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <small lang={ul} className="block font-display text-[0.9375rem] font-semibold">{t('yourToken', ul)}</small>
            <TokenBadge token={visit.token || '—'} size="lg" tone="white" className="mt-0.5" />
          </div>
          <span className="grid h-[70px] w-[70px] shrink-0 place-items-center rounded-full bg-[#FFFFFF]"><Kolam variant="seal" size={62} /></span>
        </div>
        <div className="relative mt-3 flex items-center gap-3 rounded-[18px] bg-white/[.13] py-2 pl-2 pr-3">
          <DeptTile department={visit.department} size={54} />
          <div className="min-w-0">
            <b lang={visit.departmentLocal ? lp : 'en'} className="block font-display text-[1.1875rem] font-bold leading-[1.3]">{visit.departmentLocal || visit.department}</b>
            <span className="block truncate font-ui text-[0.875rem] font-semibold opacity-90">{doc.nameLocal && doc.nameLocal !== doc.name ? `${doc.nameLocal} · ` : ''}{doc.name}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function Prescriptions({ items, ul }) {
  if (!items.length) return null;
  return (
    <section>
      <Heading ul={ul} icon={<Glyph name="calendar" size={22} />}>{t('myPrescriptions', ul)}</Heading>
      <ul className={`${card} px-3.5 py-1`}>
        {items.map((m) => {
          const n = Math.max(1, Math.min(m.dayNumber || 1, m.days || 1));
          const done = m.days && (m.dayNumber || 0) >= m.days && m.active === false;
          return (
            <li key={m.prescriptionId} className="border-b border-dashed border-line py-3 last:border-0">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-teal-soft text-teal-deep"><Glyph name="pill" size={24} /></span>
                <div className="min-w-0 flex-1">
                  <b className="block truncate font-ui text-[1rem] font-extrabold text-ink">{m.medicine}</b>
                  <span className="block truncate font-ui text-[0.8125rem] font-semibold text-ink-2">{m.dose}</span>
                </div>
                <span className="flex shrink-0 -space-x-1.5">{(m.times || []).map((s) => <SlotPicture key={s} slot={s} size={30} />)}</span>
              </div>
              {m.days ? (
                <div className="mt-2 pl-14">
                  <div className="flex items-center justify-between font-display text-[0.875rem] font-semibold text-ink-2" lang={ul}>
                    <span>{done ? t('finished', ul) : tf('dayOf', ul, { n, m: m.days })}</span>
                    {m.doctorName && <span lang="en" className="truncate pl-2 font-ui text-[0.75rem] font-bold text-ink-3">{m.doctorName}</span>}
                  </div>
                  <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-sand" role="progressbar" aria-valuemin={1} aria-valuemax={m.days} aria-valuenow={n}>
                    <div className="h-full rounded-full bg-teal-mid" style={{ width: `${(n / m.days) * 100}%` }} />
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Visits({ visits, ul, lp }) {
  return (
    <section>
      <Heading ul={ul} icon={<Glyph name="clinic" size={22} />}>{t('pastVisits', ul)}</Heading>
      {!visits.length ? (
        <Empty picture={<VisitsPicture size={68} />} title={t('noVisits', ul)} body={t('noVisitsSub', ul)} ul={ul} />
      ) : (
        <ol className={`${card} px-3.5 py-1`}>
          {visits.map((v) => (
            <li key={v.visitId} className="flex items-center gap-3 border-b border-dashed border-line py-3 last:border-0">
              <span className="w-12 shrink-0 text-center font-display text-[0.9375rem] font-bold leading-tight text-ink-2" lang={ul}>{dayMonth(v.date || v.createdAt, ul)}</span>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] bg-[#F3FAF5]"><DeptPicture department={v.department} size={34} /></span>
              <div className="min-w-0 flex-1">
                <b lang={v.departmentLocal ? lp : 'en'} className="block truncate font-display text-[1rem] font-bold leading-snug text-ink">{v.departmentLocal || v.department}</b>
                <span className="block truncate font-ui text-[0.8125rem] font-semibold text-ink-2">{[v.doctorName, v.reasonLine].filter(Boolean).join(' · ')}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Empty({ picture, title, body, ul }) {
  return (
    <div className={`${card} flex items-center gap-3 py-3 pl-2 pr-4`} lang={ul}>
      {picture}
      <div className="min-w-0">
        <p className="font-display text-[1.0625rem] font-bold leading-snug text-ink">{title}</p>
        <p className="font-display text-[0.9375rem] font-medium leading-snug text-ink-2">{body}</p>
      </div>
    </div>
  );
}

function TalkCard({ ul, onTalk }) {
  return (
    <button type="button" onClick={onTalk} className="group flex w-full items-center gap-3 rounded-[26px] py-2.5 pl-2.5 pr-4 text-left text-white transition-transform active:scale-[.99]" style={{ background: 'linear-gradient(180deg,#0B9E3A,#0A8431)', boxShadow: '0 1px 0 rgba(255,255,255,.3) inset, 0 16px 26px -14px rgba(10,107,43,.9)' }} lang={ul}>
      <span className="grid h-[68px] w-[68px] shrink-0 place-items-center rounded-full bg-[#FFFFFF]"><Kolam state="idle" size={62} disc={false} /></span>
      <span className="min-w-0 flex-1">
        <b className="block font-display text-[1.3125rem] font-bold leading-snug">{t('talk', ul)}</b>
        <span className="block font-display text-[0.9375rem] font-medium leading-snug opacity-90">{t('talkSub', ul)}</span>
      </span>
      <Glyph name="arrow" size={24} className="transition-transform group-hover:translate-x-0.5" />
    </button>
  );
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-4 pt-3" aria-label="Loading">
      <span className="shimmer h-10 w-2/3 rounded-full" />
      <span className="shimmer h-48 rounded-[26px]" />
      <span className="shimmer h-24 rounded-[26px]" />
    </div>
  );
}

export default function Home({ data, error, lang, onDose, onTalk, onSignOut, onRetry }) {
  const ul = uiLang(lang);
  const lp = prefix(lang);
  if (!data) {
    return error ? (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center" lang={ul}>
        <p className="font-display text-[1.125rem] font-bold text-ink">{t('offline', ul)}</p>
        <Button variant="secondary" size="sm" icon="refresh" onClick={onRetry}>{t('tryAgain', ul)}</Button>
      </div>
    ) : <Skeleton />;
  }
  const p = data.patient || {};
  const name = p.nameNative || p.name;
  const meds = data.medicines || [];
  return (
    <div className="anim-fade flex flex-col gap-4 pb-6 pt-1">
      <div className="flex items-center gap-3 px-1">
        <HealthPicture size={56} />
        <div className="min-w-0 flex-1">
          <h1 lang={lp} className="font-display text-[1.625rem] font-bold leading-[1.25] text-ink">
            {greeting(ul) || t('hello', ul)}{name ? `, ${name}` : ''}
          </h1>
          <p lang={ul} className="font-display text-[0.96875rem] font-semibold text-ink-3">{t('myHealth', ul)}{ul !== 'en' ? ' · My health' : ''}</p>
        </div>
      </div>
      <div className="flex flex-col gap-4 land:grid land:grid-cols-2 land:items-start land:gap-6">
        <div className="flex flex-col gap-4">
          <TalkCard ul={ul} onTalk={onTalk} />
          <TodayMedicines medicines={meds} ul={ul} onDose={onDose} />
          <NextCall next={data.nextCheckin} meds={meds} ul={ul} />
        </div>
        <div className="flex flex-col gap-4">
          <VisitPass visit={data.openVisit} ul={ul} lp={lp} />
          <Prescriptions items={data.prescriptions?.length ? data.prescriptions : meds} ul={ul} />
          <Visits visits={data.visits || []} ul={ul} lp={lp} />
        </div>
      </div>
      <Button variant="quiet" size="sm" icon="logout" onClick={onSignOut} className="self-center" lang={ul}>{t('signOut', ul)}</Button>
    </div>
  );
}
