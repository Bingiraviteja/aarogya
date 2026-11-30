// Prescriptions from every visit of this patient, each with its latest voice check-in, open alerts for
// this patient, and the add-prescription form. The empty state explains the voice check-in (mock A).
import { lazy, Suspense, useState } from 'react';
import { api } from '../api/index.js';
import { CheckinPicture, Glyph, SectionLabel, StatusPicture } from '../ui/index.js';
import { agoLong, languageEn } from './format.js';

const CheckinCall = lazy(() => import('../patient/CheckinCall.jsx'));

/** "Run check-in now": rings the patient's My health (if it is open); the demo can also run it on this device. */
function RunCheckin({ rx, visit }) {
  const [state, setState] = useState(null); // null | 'ringing' | 'failed' | 'here'
  const phone = visit.patient?.phone;
  const ring = async () => {
    setState('…');
    try {
      await api.ring(phone);
      setState('ringing');
    } catch {
      setState('failed');
    }
  };
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {state === 'ringing' ? (
        <span className="anim-fade flex min-h-9 items-center gap-1.5 rounded-full bg-leaf-soft px-3 text-caption font-extrabold text-leaf-ink">
          <Glyph name="phone" size={15} /> Ringing {visit.patient?.name?.split(' ')[0] || 'the patient'}’s phone
        </span>
      ) : (
        <button type="button" onClick={ring} disabled={!phone || state === '…'} title={phone ? 'Rings My health on the patient’s phone' : 'No phone number on this visit'} className="btn btn-secondary btn-sm !min-h-9 !px-3 !text-caption">
          <Glyph name="phone" size={16} /> {state === 'failed' ? 'Could not ring. Try again' : 'Run check-in now'}
        </button>
      )}
      <button type="button" onClick={() => setState('here')} className="min-h-9 rounded-full px-2 text-caption font-bold text-ink-3 underline decoration-dotted underline-offset-4 hover:text-teal-deep">
        Run on this device
      </button>
      {state === 'here' && (
        <Suspense fallback={null}>
          <CheckinCall
            rx={rx}
            language={visit.language}
            begin={() => api.checkinStart(rx.id)}
            send={(payload) => api.checkinTurn(payload, 'doctor')}
            onLater={() => setState(null)}
            onClose={() => setState(null)}
            closeLabel="Back to the patient"
          />
        </Suspense>
      )}
    </div>
  );
}

const STATUS = {
  taken: { label: 'Taken', cls: 'bg-leaf-soft text-leaf-ink' },
  missed: { label: 'Missed doses', cls: 'bg-mari-soft text-mari-ink' },
  side_effect: { label: 'Side effect', cls: 'bg-coral-soft text-coral-ink' },
  worse: { label: 'Feeling worse', cls: 'bg-coral-soft text-coral-ink' },
};
const ALERT_TYPES = {
  missed_doses: { label: 'Missed doses', status: 'missed' },
  feeling_worse: { label: 'Feeling worse', status: 'worse' },
  side_effect: { label: 'Side effect', status: 'side_effect' },
};

function AddForm({ visitId, onAdded, onCancel }) {
  const [form, setForm] = useState({ medicine: '', dose: '', days: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const ok = form.medicine.trim() && form.dose.trim() && Number(form.days) > 0;
  const submit = async (e) => {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    setError(false);
    try {
      const rx = await api.addPrescription(visitId, { medicine: form.medicine.trim(), dose: form.dose.trim(), days: Number(form.days) });
      onAdded(rx);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="anim-fade flex flex-col gap-2.5 rounded-xl bg-white p-3.5 shadow-[0_0_0_1px_#D5EBDC]" aria-label="Add prescription">
      <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2.5">
        <label className="col-span-2 flex flex-col gap-1">
          <span className="text-caption text-ink-2">Medicine</span>
          <input autoFocus className="field" placeholder="e.g. Pantoprazole 40 mg" aria-label="Medicine" value={form.medicine} onChange={set('medicine')} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-caption text-ink-2">Dose</span>
          <input className="field" placeholder="1 tablet before breakfast" aria-label="Dose" value={form.dose} onChange={set('dose')} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-caption text-ink-2">Days</span>
          <input className="field" placeholder="14" aria-label="Days" inputMode="numeric" type="number" min="1" value={form.days} onChange={set('days')} />
        </label>
      </div>
      {error && <p className="text-caption text-coral-ink" role="alert">Could not save the prescription. Try again.</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn btn-quiet btn-sm">
          Cancel
        </button>
        <button type="submit" disabled={!ok || busy} className="btn btn-primary btn-sm px-6">
          <Glyph name="check" size={20} />
          Add prescription
        </button>
      </div>
    </form>
  );
}

export function AlertRow({ alert, onOpen, onResolve, compact = false }) {
  const t = ALERT_TYPES[alert.type] || ALERT_TYPES.missed_doses;
  const [busy, setBusy] = useState(false);
  return (
    <div className={`flex gap-3 rounded-xl bg-white p-3 shadow-[0_0_0_1.5px_#F6D7A8,0_10px_20px_-18px_rgba(18,38,26,.6)] ${alert.resolved ? 'opacity-70' : ''}`}>
      <StatusPicture status={t.status} size={compact ? 38 : 44} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-label text-ink">
          {t.label}
          <span className="text-caption font-semibold text-ink-3">{agoLong(alert.createdAt)}</span>
          {alert.resolved && <span className="text-caption text-leaf-ink">Resolved</span>}
        </p>
        <p className="mt-0.5 text-body-sm text-ink-2">{alert.detail}</p>
        {!alert.resolved && (onOpen || onResolve) && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {onOpen && (
              <button type="button" onClick={onOpen} className="btn btn-secondary btn-sm !min-h-11 flex-1 whitespace-nowrap">
                <Glyph name="person" size={18} />
                Open patient
              </button>
            )}
            {onResolve && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onResolve();
                  } finally {
                    setBusy(false);
                  }
                }}
                className={`btn btn-quiet btn-sm !min-h-11 whitespace-nowrap ${onOpen ? 'flex-1' : ''}`}
              >
                <Glyph name="check" size={18} />
                Mark resolved
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Prescriptions({ items, visit, alerts, onChanged, onResolve }) {
  const [adding, setAdding] = useState(false);
  const [justAdded, setJustAdded] = useState(null);
  const lang = languageEn(visit.language);
  const who = visit.patient?.name ? visit.patient.name.split(' ')[0] : 'the patient';
  const open = (alerts || []).filter((a) => !a.resolved);

  return (
    <section>
      <SectionLabel aside="checked by a voice call">Prescriptions</SectionLabel>
      <div className="flex flex-col gap-2.5">
        {open.map((a) => (
          <AlertRow key={a.id} alert={a} onResolve={() => onResolve(a)} compact />
        ))}

        {items === null ? (
          <div className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-[0_0_0_1px_#D5EBDC]">
            <span className="shimmer h-4 w-1/2 rounded-full" />
            <span className="shimmer h-4 w-1/3 rounded-full" />
          </div>
        ) : items.length ? (
          <ul className="rounded-xl bg-white px-3.5 py-1 shadow-[0_0_0_1px_#D5EBDC,0_10px_20px_-18px_rgba(18,38,26,.6)]">
            {items.map((rx) => {
              const st = STATUS[rx.lastStatus];
              return (
                <li key={rx.id} className={`flex items-center gap-3 border-b border-dashed border-line py-3 last:border-0 ${justAdded === rx.id ? 'anim-rise' : ''}`}>
                  {st ? <StatusPicture status={rx.lastStatus} size={40} /> : (
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-teal-soft text-teal-deep">
                      <Glyph name="pill" size={22} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.96875rem] font-extrabold leading-snug text-ink">{rx.medicine}</p>
                    <p className="text-caption text-ink-2">
                      {rx.dose} · {rx.days} days{rx.visitId !== visit.id ? ' · earlier visit' : ''}
                    </p>
                    <RunCheckin rx={rx} visit={visit} />
                  </div>
                  <div className="shrink-0 text-right">
                    {st ? (
                      <>
                        <span className={`inline-flex min-h-6 items-center rounded-full px-2.5 text-caption font-extrabold ${st.cls}`}>{st.label}</span>
                        {rx.lastAt && <span className="mt-0.5 block text-[0.75rem] font-semibold text-ink-3">check-in {agoLong(rx.lastAt)}</span>}
                      </>
                    ) : (
                      <span className="text-caption text-ink-3">No check-in yet</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          !adding && (
            <div className="flex items-center gap-3 rounded-xl bg-white py-3 pl-1.5 pr-4 shadow-[0_0_0_1px_#D5EBDC,0_10px_20px_-18px_rgba(18,38,26,.6)]">
              <CheckinPicture className="h-[84px] w-[110px] shrink-0" />
              <div className="min-w-0">
                <p className="text-label text-ink">No prescription yet</p>
                <p className="mt-0.5 text-[0.875rem] font-semibold leading-relaxed text-ink-2">
                  Add one after the consult. Aarogya will call {who} in {lang || 'their language'} to check the medicine is being taken, and alert you about missed doses or
                  feeling worse.
                </p>
              </div>
            </div>
          )
        )}

        {adding ? (
          <AddForm
            visitId={visit.id}
            onCancel={() => setAdding(false)}
            onAdded={(rx) => {
              setAdding(false);
              setJustAdded(rx?.id || null);
              onChanged();
            }}
          />
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="flex min-h-12 border-2 border-dashed border-line-dash items-center justify-center gap-2 rounded-[16px] font-ui text-label text-ink-2 hover:bg-white/70 hover:text-teal-deep">
            <Glyph name="pill" size={20} />
            Add prescription
          </button>
        )}
        {justAdded && !adding && (
          <p className="anim-fade flex items-center gap-1.5 px-1 text-caption text-leaf-ink" aria-live="polite">
            <Glyph name="check" size={16} />
            Saved. The voice check-in will be in {lang || 'the patient’s language'}.
          </p>
        )}
      </div>
    </section>
  );
}
