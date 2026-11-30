// Today's queue (mock A): department picture, name and age, the one-line reason, language in its own
// script, token, online / in clinic, second opinion, a marigold dot until the brief is heard.
// Urgent patients sit on top with what they reported, in red. Older visits fold under "Earlier".
import { Chip, DeptPicture, Glyph, ClipboardPicture, SectionLabel } from '../ui/index.js';
import { endonym, prefix } from '../lib/i18n.js';
import { ago, isToday, languageEn, reasonLine, shownName, timeOfDay } from './format.js';

const heardLabel = (fb) => (fb ? (fb.accurate ? 'Brief heard, marked accurate' : 'Brief heard, correction asked') : 'Brief heard');

function VisitTags({ row }) {
  const fb = row.feedback;
  const online = row.mode === 'online';
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {row.urgent && (
        <Chip tone="redSolid" icon="alert" title="Urgent" className="!px-1.5">
          <span className="sr-only">Urgent</span>
        </Chip>
      )}
      {row.token && <Chip tone="teal" className="font-extrabold tracking-[.02em]">{row.token}</Chip>}
      {row.language && (
        <Chip lang={prefix(row.language)} title={languageEn(row.language)} className="font-display !font-semibold !text-[0.875rem] pt-px [&:lang(kn)]:pt-[3px] [&:lang(te)]:pt-[5px]">
          {endonym(row.language)}
        </Chip>
      )}
      {row.mode && !(row.urgent && !online) && (
        <Chip tone={online ? 'sky' : 'mari'} icon={online ? 'video' : 'clinic'} title={online ? 'Online' : 'In clinic'} className="!px-1.5">
          <span className="sr-only">{online ? 'Online' : 'In clinic'}</span>
        </Chip>
      )}
      {row.secondOpinion && <Chip tone="plum" title="Second opinion">2nd opinion</Chip>}
      {row.briefPlayed ? (
        <Chip tone={fb && !fb.accurate ? 'coral' : 'leaf'} icon={fb && !fb.accurate ? 'pencil' : 'check'} title={heardLabel(fb)} className="!px-1.5">
          <span className="sr-only">{heardLabel(fb)}</span>
        </Chip>
      ) : (
        <span className="sr-only">Brief not heard yet</span>
      )}
    </span>
  );
}

function QueueRow({ row, detail, selected, fresh, onSelect }) {
  const p = row.patient || {};
  const named = Boolean(p.name);
  const line = row.urgent ? row.urgentReason || reasonLine({ ...row, ...detail }) : reasonLine({ ...row, ...detail });
  const name = shownName(p, row.language);
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected || undefined}
        className={`doc-qi ${row.urgent ? 'is-urgent' : ''} ${selected ? 'is-sel' : ''} ${row.briefPlayed ? 'is-heard' : ''} ${fresh ? 'is-fresh' : ''}`}
      >
        {!row.briefPlayed && <span className="doc-newdot" aria-hidden />}
        <span className={`grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[13px] ${row.urgent ? 'bg-[#FDE0DA]' : 'bg-[#F3FAF5]'}`}>
          <DeptPicture department={row.department} size={33} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span className={`min-w-0 truncate text-[1rem] font-extrabold leading-snug ${named ? 'text-ink' : 'italic text-ink-2'}`} title={name}>
              {p.name || 'Walk-in patient'}
            </span>
            {p.age != null && <span className="shrink-0 text-caption text-ink-3">{p.age}</span>}
            <span className="ml-auto shrink-0 pl-1 text-[0.78125rem] font-semibold text-ink-3">{ago(row.createdAt)}</span>
          </span>
          {line && (
            <span className={`mt-0.5 block text-[0.84375rem] font-semibold leading-snug ${row.urgent ? 'line-clamp-3 text-red-deep' : 'truncate text-ink-2'}`} title={line}>
              {line}
            </span>
          )}
          <span className="mt-1.5 block">
            <VisitTags row={row} />
          </span>
        </span>
      </button>
    </li>
  );
}

function Skeleton() {
  return (
    <ul className="flex flex-col gap-2.5" aria-label="Loading the queue">
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="flex gap-3 rounded-[18px] bg-white/80 p-3 shadow-[0_0_0_1px_#D5EBDC]">
          <span className="shimmer h-[46px] w-[46px] shrink-0 rounded-[14px]" />
          <span className="flex flex-1 flex-col gap-2 pt-1">
            <span className="shimmer h-3.5 w-2/3 rounded-full" />
            <span className="shimmer h-3 w-11/12 rounded-full" />
            <span className="shimmer h-5 w-1/2 rounded-full" />
          </span>
        </li>
      ))}
    </ul>
  );
}

function EmptyQueue() {
  return (
    <div className="mx-1 mt-2 flex flex-col items-center rounded-xl bg-white/80 px-5 py-7 text-center shadow-[0_0_0_1px_#D5EBDC]">
      <ClipboardPicture size={76} />
      <h3 className="mt-3 text-heading text-ink">No patients yet today</h3>
      <p className="mt-1 max-w-[17rem] text-body-sm text-ink-2">
        When a patient finishes talking to Aarogya, they appear here with a 30-second spoken brief. This list refreshes by itself.
      </p>
    </div>
  );
}

export default function QueuePanel({ queue, details, selectedId, fresh, error, updatedAt, onSelect, onRefresh }) {
  const today = (queue || []).filter((r) => isToday(r.createdAt) || r.urgent);
  const earlier = (queue || []).filter((r) => !(isToday(r.createdAt) || r.urgent));
  const notHeard = today.filter((r) => !r.briefPlayed).length;
  const urgentN = today.filter((r) => r.urgent).length;
  const rows = (list) => (
    <ul className="flex flex-col gap-2.5" aria-label="Patient queue">
      {list.map((row) => (
        <QueueRow key={row.visitId} row={row} detail={details[row.visitId]} selected={row.visitId === selectedId} fresh={fresh.has(row.visitId)} onSelect={() => onSelect(row.visitId)} />
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col gap-3 px-3 pb-24 pt-4">
      <div className="px-1.5">
        <div className="flex items-center gap-2">
          <SectionLabel as="h2" className="!m-0">Today’s queue</SectionLabel>
          <span className="ml-auto flex items-center gap-1.5 text-[0.75rem] font-bold text-ink-3">
            <i className={`h-2 w-2 rounded-full ${error ? 'bg-coral' : 'bg-leaf'}`} aria-hidden />
            {error ? 'Offline' : 'Live'}
            {!error && updatedAt && <span className="hidden xl:inline">· {timeOfDay(updatedAt)}</span>}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh the queue"
            className="-my-1.5 -mr-1.5 grid h-11 w-11 place-items-center rounded-full text-ink-3 hover:bg-white hover:text-teal-deep"
          >
            <Glyph name="refresh" size={20} />
          </button>
        </div>
        {queue && (
          <div className="mt-1 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-teal-soft px-2.5 py-0.5 text-caption font-extrabold text-teal-deep">
              {today.length} {today.length === 1 ? 'patient' : 'patients'}
            </span>
            {notHeard > 0 && (
              <span className="flex items-center gap-1.5 rounded-full bg-mari-soft px-2.5 py-0.5 text-caption font-extrabold text-mari-ink">
                <i className="h-2.5 w-2.5 rounded-full bg-mari" aria-hidden />
                {notHeard} not heard yet
              </span>
            )}
            {urgentN > 0 && (
              <span className="flex items-center gap-1 rounded-full bg-red-soft px-2.5 py-0.5 text-caption font-extrabold text-red-deep">
                <Glyph name="alert" size={14} />
                {urgentN} urgent
              </span>
            )}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="mx-0.5 flex items-start gap-2.5 rounded-lg bg-white px-3.5 py-3 text-body-sm text-ink shadow-[0_0_0_1.5px_#F2CFC8]">
          <Glyph name="alert" size={20} className="mt-0.5 shrink-0 text-coral-ink" />
          <div className="min-w-0 flex-1">
            <p className="font-bold">Can’t reach the clinic server</p>
            <p className="text-caption text-ink-2">{queue ? 'Showing the last list. ' : ''}Trying again every few seconds.</p>
          </div>
          <button type="button" onClick={onRefresh} className="btn btn-quiet btn-sm shrink-0 !min-h-11 !px-3">
            Retry
          </button>
        </div>
      )}

      {!queue ? !error && <Skeleton /> : !today.length && !earlier.length ? <EmptyQueue /> : today.length ? rows(today) : <EmptyQueue />}

      {earlier.length > 0 && (
        <details className="group mt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 font-ui text-[0.8125rem] font-extrabold uppercase tracking-[.08em] text-ink-3 hover:text-ink-2">
            <Glyph name="calendar" size={18} />
            Earlier visits
            <span className="rounded-full bg-sand px-2 py-0.5 text-caption normal-case tracking-normal text-ink-2">{earlier.length}</span>
            <Glyph name="arrow" size={18} className="ml-auto transition-transform group-open:rotate-90" />
          </summary>
          <div className="mt-2">{rows(earlier)}</div>
        </details>
      )}
    </div>
  );
}
