// Folded away by default: the structured record and the whole conversation, for when the doctor wants
// to check a detail. Patient-language lines keep their script.
import { Glyph } from '../ui/index.js';
import { prefix } from '../lib/i18n.js';

const humanize = (k) => k.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (c) => c.toUpperCase());
const isPhrases = (k) => /phrase|own_words|quote/i.test(k);
const show = (v) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? Object.entries(v).filter(([, x]) => x != null && x !== '').map(([k, x]) => `${humanize(k)}: ${x}`).join(' · ') : String(v));

export default function FullRecord({ visit }) {
  const entries = Object.entries(visit.record || {}).filter(([k, v]) => !isPhrases(k) && v != null && v !== '' && !(Array.isArray(v) && !v.length));
  const turns = (visit.transcript || []).filter((t) => t?.text);
  if (!entries.length && !turns.length) return null;
  return (
    <details className="group rounded-xl bg-white/70 shadow-[0_0_0_1px_#D5EBDC]">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-ui text-[0.8125rem] font-extrabold uppercase tracking-[.08em] text-ink-3 hover:text-ink-2">
        <Glyph name="menu" size={18} />
        Full record and conversation
        <span className="font-semibold normal-case tracking-normal">· {turns.length} turns</span>
        <Glyph name="arrow" size={18} className="ml-auto transition-transform group-open:rotate-90" />
      </summary>
      <div className="flex flex-col gap-5 px-4 pb-4">
        {entries.length > 0 && (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[minmax(9rem,auto)_1fr]">
            {entries.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-caption text-ink-3 sm:pt-0.5">{humanize(k)}</dt>
                <dd className="text-body-sm text-ink">{show(v)}</dd>
              </div>
            ))}
          </dl>
        )}
        {turns.length > 0 && (
          <ol className="flex flex-col gap-2">
            {turns.map((t, i) => {
              const pt = t.role === 'patient' || t.role === 'user';
              return (
                <li key={i} className={`max-w-[90%] rounded-[16px] px-3.5 py-2 ${pt ? 'self-end bg-coral-wash' : 'self-start bg-teal-wash'}`}>
                  <span className={`block font-ui text-[0.71875rem] font-extrabold uppercase tracking-[.06em] ${pt ? 'text-coral-ink' : 'text-teal-deep'}`}>{pt ? 'Patient' : 'Aarogya'}</span>
                  <span lang={prefix(t.language || visit.language)} className="font-display text-[1rem] font-medium leading-relaxed text-ink">
                    {t.text}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </details>
  );
}
