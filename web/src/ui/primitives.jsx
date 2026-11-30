// Shared primitives for the patient, follow-up and doctor screens. Tailwind + the classes in index.css.
import { FactPicture, DeptPicture, Glyph, factKind } from './pictures.jsx';
import { endonym, prefix } from '../lib/i18n.js';

/** Big rounded button. variant: primary | secondary | change | quiet | danger. size: lg (62px) | md (54px) | sm (48px pill). */
export function Button({ variant = 'primary', size = 'lg', icon, iconSize, children, className = '', type = 'button', ...rest }) {
  return (
    <button type={type} className={`btn btn-${variant} btn-${size} ${className}`} {...rest}>
      {icon && <Glyph name={icon} size={iconSize || (size === 'sm' ? 20 : 26)} />}
      {children}
    </button>
  );
}

/** Surface. tone: paper (default, deep shadow) | soft (88% paper, lighter shadow) | white. */
export function Card({ as: Tag = 'div', tone = 'paper', className = '', children, ...rest }) {
  const cls = tone === 'soft' ? 'card-soft' : tone === 'white' ? 'rounded-xl bg-white shadow-2' : 'card';
  return (
    <Tag className={`${cls} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

const CHIP_TONES = {
  neutral: 'bg-sand text-ink-2',
  teal: 'bg-teal-soft text-teal-deep',
  mari: 'bg-mari-soft text-mari-ink',
  coral: 'bg-coral-soft text-coral-ink',
  sky: 'bg-sky-soft text-sky-ink',
  leaf: 'bg-leaf-soft text-leaf-ink',
  red: 'bg-red-soft text-red-deep',
  redSolid: 'bg-red text-white',
  plum: 'bg-plum-soft text-plum-ink',
  white: 'bg-white text-ink-2 shadow-1',
};
/** Small read-only pill (tag). size: sm (24px) | md (32px). `icon` = a Glyph name. */
export function Chip({ tone = 'neutral', icon, size = 'sm', lang, title, className = '', children }) {
  const sz = size === 'md' ? 'min-h-8 px-3 text-[0.9375rem] gap-1.5' : 'min-h-6 px-2.5 text-caption gap-1';
  return (
    <span lang={lang} title={title} className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full font-bold leading-tight ${sz} ${CHIP_TONES[tone] || CHIP_TONES.neutral} ${className}`}>
      {icon && <Glyph name={icon} size={size === 'md' ? 18 : 14} />}
      {children}
    </span>
  );
}

/**
 * A fact the assistant understood, as a chip: tinted picture + the patient's words.
 * isNew: teal ring + dot + pop-in. ghost: dashed "listening for…" placeholder. shimmer: thinking placeholder.
 */
export function FactChip({ kind, text, lang, isNew = false, ghost = false, shimmer = false, className = '' }) {
  if (shimmer) {
    return (
      <span aria-hidden className={`fact-chip fact-chip-ghost w-36 ${className}`}>
        <span className="shimmer block h-[34px] w-[34px] shrink-0 rounded-full" />
        <span className="shimmer block h-3.5 flex-1 rounded-full" />
      </span>
    );
  }
  if (ghost) {
    return (
      <span lang={lang} className={`fact-chip fact-chip-ghost pl-1 ${className}`}>
        {kind ? <span className="opacity-45 grayscale"><FactPicture kind={kind} size={34} /></span> : null}
        {text && <span className="pr-1">{text}</span>}
      </span>
    );
  }
  return (
    <span lang={lang} className={`fact-chip ${isNew ? 'fact-chip-new' : ''} ${className}`} data-kind={factKind(kind)}>
      <FactPicture kind={kind} size={34} />
      <span className="min-w-0 break-words">{text}</span>
      {isNew && <i aria-hidden className="ml-0.5 block h-2.5 w-2.5 shrink-0 rounded-full bg-teal-mid" style={{ boxShadow: '0 0 0 3px rgba(11,158,58,.25)' }} />}
    </span>
  );
}

export const FACT_LABELS_EN = {
  problem: 'Problem', where: 'Where', since: 'Since', severity: 'How bad', worse: 'Worse with', better: 'Better with',
  other_symptoms: 'Also has', tried: 'Already tried', history: 'Past history', allergy: 'Allergy', reports: 'Reports',
  second_opinion: 'Second opinion', name: 'Name', phone: 'Phone',
};

// A fact that is wholly a negative ("No allergies", "Does not smoke") reads quieter than a positive finding.
export const isNegativeFact = (text) => /^(no|not|none|nil|never|denies|without|does not|doesn't|did not|has not|is not)\b/i.test(String(text || '').trim());

/**
 * Glanceable fact card (doctor "At a glance"): picture, small label, the fact. wide = spans 2 grid columns.
 * Long facts wrap in full (nothing clinical is cut off); a wholly negative fact is set in a quieter weight.
 */
export function FactCard({ kind, label, text, lang, wide = false, negative, className = '' }) {
  const k = factKind(kind);
  const quiet = negative ?? isNegativeFact(text);
  return (
    <div className={`flex min-w-0 items-start gap-2.5 rounded-md bg-white p-2.5 ${wide ? 'col-span-2' : ''} ${className}`} style={{ boxShadow: '0 0 0 1px #D5EBDC, 0 6px 12px -10px rgba(18,38,26,.5)' }}>
      <FactPicture kind={k} size={34} />
      <div className="min-w-0 flex-1">
        <div className="font-ui text-[0.71875rem] font-extrabold uppercase leading-snug tracking-[.05em] text-ink-3">{label || FACT_LABELS_EN[k]}</div>
        <div lang={lang} className={`text-[0.9375rem] leading-snug [overflow-wrap:anywhere] ${quiet ? 'font-semibold text-ink-2' : 'font-bold text-ink'}`}>{text}</div>
      </div>
    </div>
  );
}

/** The patient's own words, large, with the English beneath. */
export function QuoteCard({ text, lang, english, className = '' }) {
  return (
    <figure className={`relative rounded-md bg-white py-2.5 pl-11 pr-3.5 ${className}`} style={{ boxShadow: '0 0 0 1px #D5EBDC' }}>
      <span aria-hidden className="absolute left-3 top-0 font-serif text-[3rem] leading-none text-coral-light">“</span>
      <blockquote lang={prefix(lang)} className="font-display text-[1.125rem] font-semibold leading-normal text-ink">{text}</blockquote>
      {english && <figcaption lang="en" className="font-ui text-[0.84375rem] font-semibold leading-snug text-ink-2">{english}</figcaption>}
    </figure>
  );
}

/** Queue token (e.g. G-014). size sm: inline tag; md: header; lg: visit pass hero. tone teal | white (on teal) | red. */
export function TokenBadge({ token, size = 'sm', tone = 'teal', className = '' }) {
  if (!token) return null;
  if (size === 'lg') {
    return <b className={`block font-ui text-[3.5rem] font-extrabold leading-none tracking-[.02em] ${tone === 'white' ? 'text-white' : tone === 'red' ? 'text-red-deep' : 'text-teal-deep'} ${className}`}>{token}</b>;
  }
  const tones = { teal: 'bg-teal-soft text-teal-deep', white: 'bg-white/90 text-teal-deep', red: 'bg-red text-white' };
  const sz = size === 'md' ? 'h-9 px-3.5 text-[1.25rem] rounded-[12px]' : 'h-6 px-2 text-caption rounded-full';
  return <span className={`inline-flex items-center font-ui font-extrabold tracking-[.03em] ${sz} ${tones[tone] || tones.teal} ${className}`}>{token}</span>;
}

/** The detected language in its own script (never a picker). */
export function LanguageBadge({ language, size = 'md', className = '' }) {
  if (!language) return null;
  const lp = prefix(language);
  if (size === 'sm') {
    return (
      <span lang={lp} className={`inline-flex h-6 items-center rounded-full bg-sand px-2.5 text-[0.875rem] font-semibold leading-tight text-ink-2 ${className}`}>
        {endonym(language)}
      </span>
    );
  }
  return (
    <span lang={lp} className={`glass-pill inline-flex h-10 items-center gap-1.5 pl-2.5 pr-3.5 text-[1rem] font-semibold leading-tight text-ink-2 ${className}`}>
      <Glyph name="talk" size={20} />
      {endonym(language)}
    </span>
  );
}

/** Doctor mode: in clinic (marigold) or online (sky). `text` is the localised word. */
export function ModeBadge({ mode, text, lang, className = '' }) {
  const online = mode === 'online';
  return (
    <span lang={lang} className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 font-display text-[0.9375rem] font-bold leading-tight ${online ? 'bg-sky-soft text-sky-ink' : 'bg-mari-soft text-mari-ink'} ${className}`}>
      <Glyph name={online ? 'video' : 'clinic'} size={18} />
      {text || (online ? 'Online' : 'In clinic')}
    </span>
  );
}

/** Department tile: picture on a warm rounded square. */
export function DeptTile({ department, size = 62, className = '' }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-[18px] bg-[#F3FAF5] ${className}`} style={{ width: size, height: size, boxShadow: '0 6px 12px -6px rgba(0,0,0,.25)' }}>
      <DeptPicture department={department} size={Math.round(size * 0.8)} />
    </span>
  );
}

/** Small uppercase section heading (Latin UI only: doctor and follow-up). `aside` = a quiet note beside it. */
export function SectionLabel({ as: Tag = 'h3', icon, children, aside, className = '' }) {
  return (
    <Tag className={`mx-0.5 mb-2.5 flex items-center gap-2 font-ui text-[0.8125rem] font-extrabold uppercase leading-snug tracking-[.08em] text-ink-3 ${className}`}>
      {icon && <Glyph name={icon} size={16} />}
      {children}
      {aside && <span className="text-[0.78125rem] font-semibold normal-case tracking-normal">{aside}</span>}
    </Tag>
  );
}
