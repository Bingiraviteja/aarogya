// Was the brief accurate? Accurate / Needs correction (+ a note). The answer improves the next brief.
// It opens once the brief has been heard (or read, when there is no voice). Shows the saved state.
import { useEffect, useState } from 'react';
import { api } from '../api/index.js';
import { Glyph } from '../ui/index.js';

export default function Feedback({ visit, unlocked, onSaved }) {
  const initial = visit.feedback || null;
  const [saved, setSaved] = useState(initial);
  const [editing, setEditing] = useState(false); // writing a correction note
  const [note, setNote] = useState(initial?.note || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    setSaved(visit.feedback || null);
    setNote(visit.feedback?.note || '');
    setEditing(false);
    setError(false);
  }, [visit.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (accurate) => {
    setBusy(true);
    setError(false);
    try {
      const res = await api.feedback(visit.id, accurate, accurate ? undefined : note.trim() || undefined);
      setSaved(res?.feedback || { accurate, note: accurate ? null : note.trim() || null });
      setEditing(false);
      onSaved?.();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  if (saved && !editing) {
    return (
      <section className="anim-fade flex flex-wrap items-center gap-3 rounded-[20px] bg-white/75 px-4 py-3 shadow-[0_0_0_1px_#D5EBDC]" aria-live="polite">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${saved.accurate ? 'bg-teal-soft text-teal-deep' : 'bg-coral-soft text-coral-ink'}`}>
          <Glyph name={saved.accurate ? 'check' : 'pencil'} size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-label text-ink">{saved.accurate ? 'You marked this brief accurate' : 'You asked for a correction'}</p>
          <p className="text-caption text-ink-2">
            {saved.note ? <>“{saved.note}” · </> : null}
            Thank you. Aarogya uses this to make the next brief better.
          </p>
        </div>
        <button type="button" onClick={() => (saved.accurate ? setSaved(null) : setEditing(true))} className="btn btn-quiet btn-sm shrink-0 !min-h-11">
          Change
        </button>
      </section>
    );
  }

  return (
    <section className={`rounded-[20px] bg-white/70 px-4 py-3 shadow-[0_0_0_1px_#D5EBDC] ${unlocked ? '' : 'opacity-80'}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <div className="min-w-[12rem] flex-1">
          <h3 className="text-label text-ink">Was the brief accurate?</h3>
          <p className="text-caption text-ink-2">{unlocked ? 'Your answer improves the next brief.' : 'Listen to the brief first, then tell us.'}</p>
        </div>
        <div className="flex flex-1 flex-wrap gap-2 sm:flex-none">
          <button
            type="button"
            disabled={!unlocked || busy}
            onClick={() => save(true)}
            className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[14px] bg-gradient-to-b from-[#0B9E3A] to-[#0A8431] px-4 text-label text-white shadow-teal disabled:cursor-not-allowed disabled:from-teal-soft disabled:to-teal-soft disabled:text-teal-deep disabled:shadow-none sm:flex-none"
          >
            <Glyph name="check" size={20} />
            Accurate
          </button>
          <button
            type="button"
            disabled={!unlocked || busy}
            onClick={() => setEditing(true)}
            aria-expanded={editing}
            className={`flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[14px] px-4 text-label disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none ${
              editing ? 'bg-coral-soft text-coral-ink shadow-[inset_0_0_0_2px_#9CCFB0]' : 'bg-white text-coral-ink shadow-[inset_0_0_0_2px_#9CCFB0]'
            }`}
          >
            <Glyph name="pencil" size={18} />
            Needs correction
          </button>
        </div>
      </div>
      {editing && (
        <form
          className="anim-fade mt-3 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save(false);
          }}
        >
          <label htmlFor={`fb-${visit.id}`} className="text-caption text-ink-2">
            What should the brief have said? (optional)
          </label>
          <textarea id={`fb-${visit.id}`} autoFocus value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="For example: the pain is on the right side, not the left." className="field" />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setEditing(false)} className="btn btn-quiet btn-sm">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn btn-primary btn-sm px-6">
              Save correction
            </button>
          </div>
        </form>
      )}
      {error && <p className="mt-2 text-caption text-coral-ink" role="alert">Could not save. Check the connection and try again.</p>}
    </section>
  );
}
