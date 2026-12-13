// Two readings of the chart, both written by code (no model call):
//   travellingRecord  the one page the patient can take to any doctor
//   callPack          what Aarogya reads before a conversation: what is known, what to clear up, what is open
import { spokenPastDay, spokenSlot } from '../time.js';

const who = { doctor_signed: 'our doctor, signed', doctor: 'our doctor, on the call', outside_doctor: 'outside prescription', patient_correction: 'patient', patient: 'patient said', aarogya: 'Aarogya' };
const PARTS = { morning: 'morning', afternoon: 'afternoon', evening: 'evening', night: 'night', bedtime: 'bedtime' };
const FOOD = { before_food: 'before food', after_food: 'after food', with_food: 'with food', empty_stomach: 'on an empty stomach' };

export function medLine(m) {
  const v = m.value || {};
  const name = [v.name || m.key, v.strength].filter(Boolean).join(' ');
  const how = [v.how_much, v.as_needed ? `only when needed${v.as_needed_when ? ` (${v.as_needed_when})` : ''}` : (v.times || []).map((t) => PARTS[t]).join(' and ') || v.when_text, FOOD[v.food]].filter(Boolean).join(', ');
  const till = v.until ? `until ${v.until}` : v.change === 'continue' || /continu|ongoing|regular/i.test(v.for_how_long_text || '') ? 'ongoing' : v.for_how_long_text ? `for ${v.for_how_long_text}` : '';
  return v.name ? `${name}: ${[how, till].filter(Boolean).join(', ') || 'how to take it is not known'}${v.timing_from_patient ? ' (timing as the patient described it)' : ''}` : m.text;
}
const src = (x) => `${who[x.trust_label] || x.said_by}, ${x.updated}`;
const idv = (c, k) => c.identity[k]?.text;

// Everything still open for this person, in the order to raise it. One list, used by the notes (numbered), by the
// talker's "Pick up first" line and by the record writer, which says which numbers a conversation settled.
export function openList(c, now = new Date()) {
  const todayKey = now.toISOString().slice(0, 10), L = [];
  for (const a of c.appointments.filter((x) => x.state === 'past')) L.push({ kind: 'appointment', key: a.key, text: `They had a visit booked with ${a.value.doctor} (${spokenSlot(new Date(a.value.at), now)}, ${a.value.mode}): ask whether it happened and how it went` });
  for (const x of c.tests_advised) L.push({ kind: x.kind, key: x.key, text: `Test advised: ${x.text.split(',')[0]}${x.value.due ? ` (${x.value.due < todayKey ? 'was due' : 'due'} ${spokenPastDay(x.value.due, now)})` : ''}: is it done` });
  for (const x of c.follow_ups) L.push({ kind: x.kind, key: x.key, text: `${x.text}${x.value.due ? ` (${x.value.due < todayKey ? 'was due' : 'due'} ${spokenPastDay(x.value.due, now)}${x.value.due < todayKey ? ': did they go' : ''})` : ''}` });
  for (const x of [...c.open_items].sort((a, b) => b.updated.localeCompare(a.updated))) L.push({ kind: x.kind, key: x.key, text: `${x.text} (left open ${spokenPastDay(x.updated, now)})` });
  return L;
}
export const upcomingLine = (c, now = new Date()) => c.appointments.filter((x) => x.state === 'upcoming').map((a) => `${a.value.doctor}${a.value.department ? ` (${a.value.department})` : ''}, ${spokenSlot(new Date(a.value.at), now)}, ${a.value.mode}${a.value.reason ? `, for ${a.value.reason}` : ''}`);

export function gaps(c) {
  const g = [];
  for (const k of ['name', 'age', 'sex']) if (!c.identity[k]) g.push(`their ${k}`);
  if (c.allergies.state === 'not_asked') g.push('whether they have any allergies (never asked)');
  if (!c.medicines.prescribed.length && !c.medicines.says_takes.length && !c.medicines.past.length) g.push('whether they take any regular medicines (never asked)');
  return g;
}
// Things already in memory that are incomplete or uncertain.
export function toClearUp(c) {
  const q = [];
  for (const x of c.all) {
    if (!['active', 'draft'].includes(x.status)) continue;
    if (x.missing) q.push(`${x.text} → still needed: ${x.missing}`);
    if (x.unsure) q.push(`${x.text} → unclear: ${x.unsure}`);
    for (const a of x.also_said) q.push(`${x.text} (${who[x.trust_label]}) → but the patient said on ${a.date}: "${a.quote || a.text}"`);
  }
  for (const x of c.corrected) for (const a of x.also_said) q.push(`Corrected earlier: "${x.text}" → yet the patient said again on ${a.date}: "${a.quote || a.text}"`);
  return q;
}

export function travellingRecord(c) {
  const L = [], h = (t) => L.push('', `## ${t}`), li = (t) => L.push(`- ${t}`);
  L.push(`# Patient record: ${idv(c, 'name') || 'name not recorded'}`);
  L.push([idv(c, 'age') && `Age ${idv(c, 'age')}`, idv(c, 'sex'), idv(c, 'city')].filter(Boolean).join(' · ') || 'Age and sex not recorded');
  L.push(`As of ${c.as_of.slice(0, 10)}. Kept by Aarogya from the patient's conversations and prescriptions. Each line says where it came from.`);

  h('Allergies');
  if (c.allergies.state === 'listed') c.allergies.items.forEach((a) => li(`${a.text} (${src(a)})`));
  else li(c.allergies.state === 'none_known' ? 'No known allergies (patient said)' : 'Not asked yet. This does not mean there are none.');

  h('Medicines now');
  const rx = c.medicines.prescribed;
  if (!rx.length && !c.medicines.says_takes.length) li('None recorded.');
  rx.filter((m) => m.status === 'active').forEach((m) => li(`${medLine(m)} (${src(m)})${m.value.heard_clearly === false ? ` · CHECK: not ${m.outside ? 'read' : 'heard'} clearly` : ''}`));
  rx.filter((m) => m.status === 'draft').forEach((m) => li(`${medLine(m)} (said by our doctor on the call ${m.updated}; prescription not signed yet)`));
  c.medicines.says_takes.forEach((m) => li(`${medLine(m)} (patient says they take this${m.not_reviewed_by_doctor ? '; no doctor here has reviewed it' : ''}, ${m.updated})`));

  h('Health problems');
  if (!c.conditions.length) li('None recorded.');
  c.conditions.forEach((x) => li(`${x.text} (${['doctor', 'doctor_signed', 'outside_doctor'].includes(x.trust_label) ? `${who[x.trust_label]}` : 'patient reports; not confirmed by a doctor'}, since ${x.since})`));

  if (c.past_illnesses.length) { h('Recent illnesses, now over'); c.past_illnesses.forEach((x) => li(`${x.text} (${x.since}${x.value.settled_how ? `; ${x.value.settled_how}` : ''})`)); }
  if (c.corrected.length) { h('Corrected'); c.corrected.forEach((x) => li(`Earlier recorded: "${x.text}" (${who[x.trust_label]}, ${x.since}). ${x.ended_by ? `Corrected ${x.ended}: ${x.ended_by.text}` : ''}`)); }
  if (c.medicines.past.length) { h('Medicines stopped or finished'); c.medicines.past.filter((m) => m.status !== 'refuted').forEach((m) => li(`${medLine(m)} (${m.status}${m.ended ? ` ${m.ended}` : ''})`)); }

  h('Recent consultations');
  if (!c.consultations.length) li('None.');
  c.consultations.slice(0, 5).forEach((t) => li(`${t.date}: ${t.concern || 'consultation'}${t.department ? ` → ${t.department}` : ''}. ${t.doctor_summary || t.aarogya_summary || ''}`));

  if (c.tests_advised.length || c.follow_ups.length) { h('Tests advised and follow-up'); c.tests_advised.forEach((x) => li(`Test: ${x.text}${x.value.due ? ` (by ${x.value.due})` : ''}`)); c.follow_ups.forEach((x) => li(`${x.text}${x.value.due ? ` (${x.value.due})` : ''}`)); }
  if (c.advice.length) { h("Doctor's advice"); c.advice.forEach((x) => li(`${x.text} (${x.updated})`)); }
  if (c.care_team.length) { h('Doctors and hospitals'); c.care_team.forEach((x) => li(x.text)); }
  const life = [...c.habits, ...c.routine, ...c.preferences, ...c.goals, ...c.notes];
  if (life.length) { h('About the patient'); life.forEach((x) => li(`${x.text} (${x.kind}, ${x.updated})`)); }
  const g = gaps(c); if (g.length) { h('Not recorded yet'); g.forEach(li); }
  return L.join('\n');
}

// nudgeLines: how the nudges have been going (nudgeNotes in nudges.js), so the conversation can pick it up.
export function callPack(c, now = new Date(), nudgeLines = []) {
  const L = [], h = (t) => L.push('', `${t}:`), li = (t) => L.push(`- ${t}`);
  const basics = ['name', 'called', 'age', 'sex', 'city', 'language'].filter((k) => c.identity[k]).map((k) => `${k}: ${c.identity[k].text}`);
  L.push(basics.length ? basics.join(' · ') : 'Nothing basic is known yet (no name, age or sex).');

  h('Health problems');
  c.conditions.length ? c.conditions.forEach((x) => li(`${x.text} (${['doctor', 'doctor_signed', 'outside_doctor'].includes(x.trust_label) ? 'a doctor said this' : 'they said this themselves; no doctor has confirmed it'})`)) : li('none known');
  h('Medicines now');
  const meds = [...c.medicines.prescribed.map((m) => `${medLine(m)} (${m.status === 'draft' ? 'doctor said it on the call; prescription not signed yet' : m.outside ? 'from a prescription by an outside doctor' : 'prescribed'})`),
    ...c.medicines.says_takes.map((m) => `${medLine(m)} (they say they take this)`)];
  meds.length ? meds.forEach(li) : li('none known');
  if ((c.reminders || []).length) { h('Reminders they asked you for'); c.reminders.forEach((x) => li(x.text)); }
  h('Allergies'); li(c.allergies.state === 'listed' ? c.allergies.items.map((a) => a.text).join('; ') : c.allergies.state === 'none_known' ? 'they said they have none' : 'never asked');

  if (c.corrected.length) { h('Corrected earlier. Do not bring these back as facts'); c.corrected.forEach((x) => li(`"${x.text}" was recorded from what ${x.said_by === 'patient' ? 'they' : 'someone'} said; ${x.ended_by?.text || 'a doctor corrected it'}`)); }
  const q = [...toClearUp(c), ...gaps(c).map((g) => `Not known: ${g}`)];
  if (q.length) { h('Worth clearing up when it fits naturally, most useful first'); q.slice(0, 6).forEach(li); }

  const up = upcomingLine(c, now);
  if (up.length) { h('Upcoming visit, already booked (do not book it again)'); up.forEach(li); }
  const open = openList(c, now);
  if (open.length) { h('Open from before'); open.forEach((o, i) => L.push(`[${i + 1}] ${o.text}`)); }

  if (c.consultations.length) { h('Recent consultations, newest first'); c.consultations.slice(0, 3).forEach((t) => {
    li(`${spokenPastDay(t.date, now)}: ${t.concern}${t.department ? ` → ${t.department}` : ''}. ${t.doctor_summary || t.aarogya_summary}${!t.doctor_summary && t.not_covered?.length ? ` Not covered then: ${t.not_covered.join('; ')}.` : ''}`); }); }
  if (c.conversations.length) { h('Other recent conversations with Aarogya'); c.conversations.slice(0, 3).forEach((t) => li(`${spokenPastDay(t.date, now)}: ${t.summary}`)); }
  if (nudgeLines.length) { h('How the nudges between conversations have been going'); nudgeLines.forEach(li); }
  if (c.advice.length) { h("Doctor's advice they were given"); c.advice.forEach((x) => li(x.text)); }
  const life = [...c.care_team.map((x) => `Their doctor: ${x.text}`), ...c.preferences.map((x) => `Prefers (${x.key}): ${x.text}`), ...c.routine.map((x) => x.text), ...c.habits.map((x) => x.text), ...c.goals.map((x) => `Their own goal: ${x.text}`), ...c.notes.map((x) => x.text)];
  if (life.length) { h('About them'); life.forEach(li); }
  return L.join('\n');
}

// The same memory, condensed for the talker: a dozen short lines in the order she needs them. The fuller callPack
// goes to the background reader and the record writer, which are not paying for it on every spoken turn.
export function briefPack(c, now = new Date(), nudgeLines = []) {
  const L = [], id = c.identity, doc = (x) => ['doctor', 'doctor_signed', 'outside_doctor'].includes(x.trust_label);
  const who = [id.called?.text || id.name?.text, id.age?.text, id.sex?.text, id.city?.text].filter(Boolean).join(', ');
  L.push(who ? `${who}${id.name && id.called && id.called.text !== id.name.text ? ` (full name ${id.name.text})` : ''}` : 'A new person: name, age and sex not known yet.');
  const missing = ['name', 'age'].filter((k) => !id[k]); if (who && missing.length) L.push(`Not known yet: ${missing.join(', ')}.`);
  if (c.conditions.length) L.push(`Health: ${c.conditions.map((x) => `${x.text} (${doc(x) ? 'a doctor said' : 'their own account'})`).join(' · ')}`);
  const meds = [...c.medicines.prescribed.map((m) => `${medLine(m)}${m.status === 'draft' ? ' [not signed yet, not theirs to take]' : m.outside ? ' [outside doctor]' : ''}`), ...c.medicines.says_takes.map((m) => `${medLine(m)} [they say they take it]`)];
  L.push(`Takes: ${meds.join(' · ') || (c.medicines.past.length ? 'nothing now' : 'never asked')}`);
  L.push(`Allergies: ${c.allergies.state === 'listed' ? c.allergies.items.map((a) => a.text).join('; ') : c.allergies.state === 'none_known' ? 'none, they said' : 'never asked'}`);

  const up = upcomingLine(c, now);
  if (up.length) L.push(`Upcoming visit, already booked: ${up.join(' · ')}`);
  const first = openList(c, now).map((o) => o.text);
  // One thing only: handed three, she asks three in one breath. The rest reach her on the consult card.
  if (first.length) L.push(`Pick up first (one question, near the start): ${first[0]}${first.length > 1 ? ` · and ${first.length - 1} more open, for later in the call` : ''}`);
  if (c.past_illnesses.length) L.push(`Recent illnesses, now over: ${c.past_illnesses.slice(-3).map((x) => x.text).join(' · ')}`);
  if (c.corrected.length) L.push(`Never say as fact (a doctor corrected these): ${c.corrected.map((x) => `"${x.text}"`).join(', ')}. What the doctor said: ${c.corrected[0].ended_by?.text || ''}`);
  const fits = toClearUp(c).filter((q) => !q.startsWith('Corrected earlier')).slice(0, 2).map((q) => q.replace(' → still needed: ', ': ').replace(' → unclear: ', ': unclear, '));
  if (fits.length) L.push(`If it fits: ${fits.join(' · ')}`);
  const life = [...c.routine, ...c.habits, ...c.goals, ...c.notes, ...c.preferences].map((x) => x.text).slice(0, 5);
  if (life.length) L.push(`Their life: ${life.join(' · ')}`);
  if (c.care_team.length) L.push(`Their doctors: ${c.care_team.map((x) => x.text).slice(0, 3).join(' · ')}`);
  if (nudgeLines.length) L.push(`Between calls: ${nudgeLines.filter((n) => !/^Doses/.test(n)).slice(0, 3).map((n) => n.replace(/ Worth a word of recognition if it comes up\./, '').replace(/^Nudges for /, 'nudges for ')).join(' · ')}`);
  return L.join('\n');
}

