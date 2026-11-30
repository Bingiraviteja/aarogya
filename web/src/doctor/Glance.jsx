// "At a glance" fact cards (from factsEn, with the fact pictures) and "In their own words" quotes.
import { FactCard, QuoteCard, Glyph, ClipboardPicture, SectionLabel, isNegativeFact } from '../ui/index.js';
import { cap1, groupFacts } from './format.js';

// "Poor sleep, fasting sugar about 250" (not "Poor sleep, Fasting…"); acronyms like "BP" stay.
const joinFacts = (texts) => cap1(texts.map((t, i) => (i && /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t)).join(', '));

// Kinds a doctor usually wants; the ones missing are listed so a gap reads as "not mentioned", not "no".
const EXPECTED = ['since', 'severity', 'tried', 'history', 'allergy'];
const MISSING_WORDS = { since: 'how long', severity: 'how bad', tried: 'what was tried', history: 'past history', allergy: 'allergies', where: 'where' };

export function AtAGlance({ visit }) {
  const groups = groupFacts(visit.factsEn);
  if (!groups.length) {
    return (
      <section>
        <SectionLabel aside="from what the patient said">At a glance</SectionLabel>
        <div className="flex items-center gap-4 rounded-lg bg-white/85 p-4 shadow-[0_0_0_1px_#D5EBDC]">
          <ClipboardPicture size={56} />
          <p className="text-body-sm text-ink-2">No summary cards for this visit. The spoken brief has everything the patient said.</p>
        </div>
      </section>
    );
  }
  // Problem and long facts span the row; a half-width card left alone in its row widens too (no holes).
  // Within a card, what the patient has comes before what they do not ("Wakes up breathless, no fever");
  // a card is set quieter only when every fact in it is a negative.
  const cards = groups.map((g) => {
    const pos = g.texts.filter((x) => !isNegativeFact(x));
    const neg = g.texts.filter((x) => isNegativeFact(x));
    const text = joinFacts([...pos, ...neg]);
    const negative = !pos.length;
    return { ...g, text, negative, wide: g.kind === 'problem' || text.length > 26 || text.split(' ').some((w) => w.length > 16) };
  });
  for (let i = 0; i < cards.length; i += 1) {
    if (cards[i].wide) continue;
    if (cards[i + 1] && !cards[i + 1].wide) i += 1;
    else cards[i].wide = true;
  }
  const missing = EXPECTED.filter((k) => !groups.some((g) => g.kind === k));
  return (
    <section>
      <SectionLabel aside="from what the patient said">At a glance</SectionLabel>
      <div className="grid grid-cols-2 gap-2">
        {cards.map((c) => (
          <FactCard key={c.kind} kind={c.kind} text={c.text} lang="en" wide={c.wide} negative={c.negative} className="min-h-[3.75rem]" />
        ))}
      </div>
      {(missing.length > 0 || visit.urgent) && (
        <p className="mt-2 flex items-start gap-1.5 px-1 text-caption text-ink-3">
          <Glyph name="dots" size={16} className="mt-px shrink-0" />
          <span>
            {visit.urgent ? 'Questions stopped at the red flag. ' : ''}
            {missing.length ? `Not mentioned: ${missing.map((k) => MISSING_WORDS[k]).join(', ')}.` : ''}
          </span>
        </p>
      )}
    </section>
  );
}

export function OwnWords({ visit }) {
  const quotes = (visit.quotes || []).filter((q) => q?.text);
  if (!quotes.length) return null;
  return (
    <section>
      <SectionLabel>In their own words</SectionLabel>
      <div className="flex flex-col gap-2">
        {quotes.map((q, i) => (
          <QuoteCard key={i} text={q.text} lang={q.language || visit.language} english={q.english ? `“${cap1(q.english)}”` : null} />
        ))}
      </div>
    </section>
  );
}
