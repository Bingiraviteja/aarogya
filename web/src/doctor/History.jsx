// Visit history timeline (newest first). Every earlier brief can be played right here.
import { Chip, DeptPicture, Glyph, SectionLabel } from '../ui/index.js';
import { clock, dayMonth, isToday, reasonLine } from './format.js';
import { estimateSeconds } from '../lib/useSpeaker.js';

function MiniPlay({ v, player, lang }) {
  const id = `hist:${v.visitId}`;
  const active = player.activeId === id;
  const st = active ? player.state : 'idle';
  const icon = st === 'playing' ? 'pause' : st === 'unavailable' ? 'volumeOff' : 'play';
  const label = st === 'playing' ? 'Pause this brief' : 'Play this brief';
  return (
    <div className="flex shrink-0 flex-col items-center gap-0.5">
      <button
        type="button"
        onClick={() => player.toggle(id, v.brief, lang)}
        aria-label={label}
        title={st === 'unavailable' ? player.note || 'No voice' : label}
        className={`grid h-11 w-11 place-items-center rounded-full transition-colors duration-fast ${st === 'playing' || st === 'paused' ? 'bg-teal text-white shadow-teal' : 'bg-teal-soft text-teal-deep hover:bg-teal-light/60'}`}
      >
        {st === 'loading' ? <span className="doc-spin !h-5 !w-5 !border-[3px] !border-teal-light !border-t-teal-deep" aria-hidden /> : <Glyph name={icon} size={20} className={icon === 'play' ? 'translate-x-px' : ''} />}
      </button>
      <span className="font-ui text-[0.71875rem] font-bold tabular-nums text-ink-3">{active && st !== 'idle' && st !== 'finished' ? clock(player.seconds) : clock(estimateSeconds(v.brief))}</span>
    </div>
  );
}

export default function History({ history, currentId, player, briefLanguage, patient, me }) {
  const visits = history?.visits || [];
  const earlier = visits.filter((v) => v.visitId !== currentId);
  return (
    <section>
      <SectionLabel aside={earlier.length ? `${earlier.length} earlier visit${earlier.length > 1 ? 's' : ''}` : null}>History</SectionLabel>
      <div className="rounded-xl bg-white px-3 py-1.5 shadow-[0_0_0_1px_#D5EBDC,0_10px_20px_-18px_rgba(18,38,26,.6)] sm:px-4">
        {!history ? (
          <div className="flex flex-col gap-3 py-3">
            <span className="shimmer h-4 w-2/3 rounded-full" />
            <span className="shimmer h-4 w-1/2 rounded-full" />
          </div>
        ) : (
          <ol>
            {visits.map((v) => {
              const d = dayMonth(v.createdAt);
              const current = v.visitId === currentId;
              const rx = v.prescriptions || [];
              const thisYear = d.year === new Date().getFullYear();
              // A visit with another doctor: shown because this patient now has a visit with you, and labelled.
              const otherDoctor = me && v.doctorName && (v.doctorId || v.doctor?.id) ? (v.doctorId || v.doctor?.id) !== me.id : me && v.doctorName && v.doctorName !== me.name;
              return (
                <li key={v.visitId} className="flex items-center gap-3 border-b border-dashed border-line py-3 last:border-0">
                  <div className="w-11 shrink-0 text-center font-ui leading-tight">
                    <b className={`block text-[1.1875rem] font-extrabold ${current ? 'text-teal-deep' : 'text-ink-2'}`}>{d.day}</b>
                    <span className="text-[0.75rem] font-extrabold uppercase text-ink-3">{d.month}</span>
                    {!thisYear && <span className="block text-[0.6875rem] font-bold text-ink-3">{d.year}</span>}
                  </div>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#F3FAF5]">
                    <DeptPicture department={v.department} size={30} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.96875rem] font-bold leading-snug text-ink">
                      {current ? <span className="text-teal-deep">{isToday(v.createdAt) ? 'Today' : 'This visit'} · </span> : null}
                      {reasonLine(v) || v.department}
                    </p>
                    <p className="text-caption text-ink-3">{[v.department, v.doctorName].filter(Boolean).join(' · ')}</p>
                    {(rx.length > 0 || v.urgent || v.secondOpinion || otherDoctor) && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {otherDoctor && <Chip tone="sky" icon="person">Seen by {v.doctorName}</Chip>}
                        {v.urgent && <Chip tone="redSolid" icon="alert">Urgent</Chip>}
                        {v.secondOpinion && <Chip tone="plum">2nd opinion</Chip>}
                        {rx.map((r) => (
                          <Chip key={r.id} tone="teal" icon="pill">{r.medicine}</Chip>
                        ))}
                      </div>
                    )}
                    {current && !rx.length && <p className="text-caption text-ink-3">No prescription yet</p>}
                  </div>
                  {!current && v.brief && <MiniPlay v={v} player={player} lang={briefLanguage} />}
                </li>
              );
            })}
          </ol>
        )}
        {history && !earlier.length && (
          <p className="flex items-start gap-2 border-t border-dashed border-line py-3 text-caption text-ink-2">
            <Glyph name="calendar" size={18} className="mt-px shrink-0 text-sky" />
            {patient?.phone
              ? 'First visit. Next time, Aarogya will remember this one and the doctor will see it here.'
              : 'No phone number was given, so earlier visits cannot be linked to this patient.'}
          </p>
        )}
      </div>
    </section>
  );
}
