// Nudges: medicines, the doctor's advice, the person's own goals, tests and follow-ups that are due.
//
// Nothing here is a separate reminder list. Every nudge is worked out from the patient's chart each time
// (nudgePlans), so when memory changes (a medicine is stopped, a prescription is signed, the person says they now
// walk in the morning) the nudges change with it. What happens to each nudge (done, later, not today, no answer) is
// written to the same patient's memory folder (events.jsonl) and read back by the engine, by the call pack and so by
// the voice agent. That is the loop: memory → nudge → what they did → memory → a better nudge and a better call.
//
// The engine decides each time whether to send at all. It backs off when nudges are not answered, eases off when a
// habit has clearly formed, never sends in the person's sleeping hours, and hands a stuck nudge to the next
// conversation instead of repeating it.
import { readFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { flash } from '../flash.js';
import { istParts, istDate, istDateKey } from '../time.js';
import { medLine } from './views.js';
import { DATA } from '../paths.js';

const DIR = `${DATA}memory/`;
const WRITER = readFileSync(fileURLToPath(new URL('../../prompt/nudge_writer.md', import.meta.url)), 'utf8');
const fileFor = (id) => `${DIR}${id}/events.jsonl`;
export function readEvents(patientId) {
  if (!existsSync(fileFor(patientId))) return [];
  return readFileSync(fileFor(patientId), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
function appendEvent(patientId, e) { mkdirSync(`${DIR}${patientId}/`, { recursive: true }); appendFileSync(fileFor(patientId), JSON.stringify(e) + '\n'); return e; }

// ---- the person's day ----

const DEFAULT_DAY = { wake: '07:00', breakfast: '08:30', lunch: '13:30', work_end: '18:00', walk: '', dinner: '20:30', sleep: '22:30' };
const mins = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const hhmm = (m) => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((m % 1440) + 1440) % 1440 % 60).padStart(2, '0')}`;
export function dayOf(chart) {
  const day = { ...DEFAULT_DAY, known: [] };
  for (const r of chart.routine) if (r.value?.clock && r.value.moment in day) { day[r.value.moment] = r.value.clock; day.known.push(r.value.moment); }
  return day;
}
// When a medicine slot falls in this person's day.
function slotClock(day, part, before) {
  const at = { morning: before ? mins(day.wake) + 15 : mins(day.breakfast) + 30, afternoon: before ? mins(day.lunch) - 30 : mins(day.lunch) + 30,
    evening: mins(day.work_end), night: before ? mins(day.dinner) - 30 : mins(day.dinner) + 30, bedtime: mins(day.sleep) - 30 }[part];
  return hhmm(at);
}
const SLOT_WORDS = { morning: ['on waking', 'after breakfast'], afternoon: ['before lunch', 'after lunch'], evening: ['in the evening', 'in the evening'], night: ['before dinner', 'after dinner'], bedtime: ['at bedtime', 'at bedtime'] };
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);

// ---- plans: what could be nudged, straight from the chart ----

export function nudgePlans(chart, now = new Date()) {
  const day = dayOf(chart), today = istDateKey(now), plans = [];
  const sourceOf = (x) => (x.trust_label === 'doctor_signed' ? 'prescribed by our doctor' : x.outside ? 'from a prescription by an outside doctor' : x.said_by === 'patient' ? 'their own goal' : "their doctor's advice");

  // Medicines: only orders that are active (signed by our doctor, or from an outside prescription). Never a draft.
  // All medicines that fall at the same moment go in one nudge.
  const groups = new Map();
  for (const m of chart.medicines.prescribed) {
    if (m.status !== 'active' || m.value.as_needed || !(m.value.times || []).length) continue;
    if (m.value.heard_clearly === false) continue; // not read or heard clearly: no reminder until someone confirms it
    const before = ['before_food', 'empty_stomach'].includes(m.value.food);
    for (const part of m.value.times) {
      const id = `med:${part}:${before ? 'before' : 'after'}`;
      const g = groups.get(id) || { id, type: 'medicines', when: SLOT_WORDS[part][before ? 0 : 1], clock: slotClock(day, part, before), items: [], sources: new Set() };
      const total = m.value.duration_days || 0, n = daysBetween(m.since, today) + 1;
      g.items.push({ key: m.key, line: `${[m.value.name, m.value.strength].filter(Boolean).join(' ')}${m.value.how_much ? `, ${m.value.how_much}` : ''}${m.value.food ? `, ${m.value.food.replace(/_/g, ' ')}` : ''}`, day: total ? `day ${Math.min(n, total)} of ${total}` : '' });
      g.sources.add(sourceOf(m)); groups.set(id, g);
    }
  }
  for (const g of groups.values()) plans.push({ ...g, title: `Medicines ${g.when}`, source: [...g.sources].join('; '), repeat: 'daily' });

  // Habits: the doctor's advice and the person's own goals, where a nudge can help.
  for (const a of [...chart.advice, ...chart.goals]) {
    if (!a.value?.can_remind) continue;
    const age = daysBetween(a.updated, today);
    if (a.kind === 'advice' && age > 14) continue; // advice from one consultation is not nudged for ever
    const act = (a.value.activity || a.text).toLowerCase(), anchor = (a.value.anchor || '').toLowerCase();
    let clock = /dinner|night/.test(anchor) ? hhmm(mins(day.dinner) + 40) : /lunch|afternoon/.test(anchor) ? hhmm(mins(day.lunch) + 40) : /breakfast|morning|waking/.test(anchor) ? hhmm(mins(day.breakfast) + 45)
      : /evening/.test(anchor) ? day.work_end : /walk/.test(act) ? (day.walk ? hhmm(mins(day.walk) - 15) : day.work_end) : /water|fluid|drink/.test(act) ? '11:30' : '10:30';
    plans.push({ id: `habit:${a.key}`, type: 'habit', title: a.value.activity || a.text, clock, repeat: a.value.how_often || 'daily', started: a.updated,
      source: sourceOf(a), said: a.said || a.text, quote: a.quote || '', anchor: a.value.anchor || '' });
  }
  // One-offs: a test that is due, a follow-up that is due.
  // Tests due on the same day go in one nudge, on the morning they are due.
  const tests = new Map();
  for (const t of chart.tests_advised) if (t.value?.due && t.value.due >= today) tests.set(t.value.due, [...(tests.get(t.value.due) || []), t.text.split(',')[0].trim()]);
  for (const [due, names] of tests) plans.push({ id: `tests:${due}`, type: 'one_off', sub: 'tests', title: `Tests due: ${names.join('; ')}`, names, clock: hhmm(mins(day.breakfast) + 60), on: due, due, source: "their doctor's advice" });
  // A follow-up visit: the evening before.
  for (const f of chart.follow_ups) if (f.value?.due && f.value.due >= today) plans.push({ id: `followup:${f.key}:${f.value.due}`, type: 'one_off', sub: 'follow_up', title: 'Follow-up visit with the doctor', clock: '18:30', on: new Date(new Date(f.value.due).getTime() - 864e5).toISOString().slice(0, 10), due: f.value.due, source: "their doctor's advice" });

  // Reminders they asked Aarogya for: at exactly the time they said.
  for (const r of chart.reminders || []) {
    const once = r.value?.repeat === 'once', on = r.value?.on || (once ? istDateKey(new Date(r.updated)) : '');
    if (once && on < today) continue;
    plans.push({ id: `reminder:${r.key}`, type: once ? 'one_off' : 'habit', sub: 'reminder', title: r.value.activity, clock: r.value.clock, repeat: once ? 'once' : 'daily',
      ...(once ? { on, due: on } : {}), started: r.updated, source: 'they asked Aarogya for this reminder', said: r.text, quote: r.quote || '', anchor: '', fixed_clock: true, asked: true });
  }

  // What the person has said about a nudge, in a conversation, wins over everything the engine worked out:
  // stop it, keep it (which clears a pause), or move it to another time.
  const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  for (const p of plans) {
    const name = norm(p.type === 'medicines' ? `medicines ${p.when}` : p.title);
    const set = chart.nudge_settings.find((x) => x.key === name || name.includes(x.key) || x.key.includes(name));
    if (!set) continue;
    p.setting = { decision: set.value.decision, since: set.updated, at: set.updated };
    if (set.value.decision === 'change' && /^\d{2}:\d{2}$/.test(set.value.new_time || '')) { p.clock = set.value.new_time; p.fixed_clock = true; }
  }
  // Nothing is ever scheduled inside their sleeping hours.
  const wake = mins(day.wake), sleep = mins(day.sleep);
  for (const p of plans) { if (p.asked) continue; const c = mins(p.clock); if (c < wake + 10) p.clock = hhmm(wake + 10); else if (c > sleep - 20) p.clock = hhmm(sleep - 20); } // a time they chose is kept
  return plans;
}

// ---- how each nudge has gone so far ----

export function nudgeState(planId, events) {
  const sent = events.filter((e) => e.kind === 'nudge_sent' && e.plan_id === planId);
  const outcome = new Map(events.filter((e) => e.kind === 'nudge_outcome').map((e) => [e.sent_id, e]));
  const seq = sent.map((s) => ({ ...s, outcome: outcome.get(s.id)?.outcome || 'waiting', answered_at: outcome.get(s.id)?.at }));
  const tail = (o) => { let n = 0; for (let i = seq.length - 1; i >= 0 && seq[i].outcome === o; i--) n++; return n; };
  const settled = seq.filter((s) => s.outcome !== 'waiting');
  const trailing = (o) => { let n = 0; for (let i = settled.length - 1; i >= 0 && settled[i].outcome === o; i--) n++; return n; };
  // The time of day they actually act, from the "done" answers.
  const doneAt = settled.filter((s) => s.outcome === 'done' && s.answered_at).map((s) => { const p = istParts(new Date(s.answered_at)); return p.hour * 60 + p.minute; }).sort((a, b) => a - b);
  return { sent: seq, total: seq.length, done: settled.filter((s) => s.outcome === 'done').length, ignored_streak: trailing('ignored'), done_streak: trailing('done'), not_today_streak: trailing('not_today'),
    waiting: tail('waiting'), acts_at: doneAt.length >= 3 ? doneAt[Math.floor(doneAt.length / 2)] : null, last_wordings: seq.slice(-2).map((s) => s.message).filter(Boolean) };
}

// ---- the decision: which nudges go out now, which are held back and why ----

export function dueNudges(chart, events, now = new Date(), windowMin = 15) {
  const p = istParts(now), nowMin = p.hour * 60 + p.minute, today = istDateKey(now);
  const plans = nudgePlans(chart, now), send = [], held = [];
  const sentToday = events.filter((e) => e.kind === 'nudge_sent' && e.slot_date === today);
  const dosesToday = new Set(events.filter((e) => e.kind === 'dose' && e.date === today).map((e) => `${e.plan_id}:${e.key}`));
  const medPlans = plans.filter((x) => x.type === 'medicines').sort((a, b) => mins(a.clock) - mins(b.clock));
  const medQuiet = medPlans.some((x) => nudgeState(x.id, events).ignored_streak >= 3);
  let habitsToday = sentToday.filter((e) => e.type !== 'medicines').length;

  for (const plan of plans) {
    const st = nudgeState(plan.id, events);
    let clock = mins(plan.clock);
    // Drift towards the time they actually do it (habits only; a medicine keeps its place around food).
    if (plan.type === 'habit' && st.acts_at != null && !plan.fixed_clock) clock = Math.round((clock + (st.acts_at - 10)) / 2);
    if (plan.type === 'one_off' && plan.on !== today) continue;
    if (!(nowMin >= clock && nowMin < clock + windowMin)) continue;
    if (sentToday.some((e) => e.plan_id === plan.id)) continue;
    const hold = (why) => held.push({ plan, why });
    if (plan.setting?.decision === 'stop' && plan.type !== 'medicines') { hold('they asked Aarogya to stop this one'); continue; }
    // After they have talked it over with Aarogya, earlier unanswered nudges no longer count against it.
    if (plan.setting) { const fresh = st.sent.filter((x) => x.slot_date >= plan.setting.since); Object.assign(st, nudgeState(plan.id, events.filter((e) => (e.kind !== 'nudge_sent' || e.slot_date >= plan.setting.since)))); st.sent = fresh; }
    const dayIndex = plan.started ? daysBetween(plan.started, today) : 0;
    const lastSent = st.sent.length ? st.sent[st.sent.length - 1].slot_date : null, sinceLast = lastSent ? daysBetween(lastSent, today) : 99;

    if (plan.type === 'medicines') {
      const left = plan.items.filter((i) => !dosesToday.has(`${plan.id}:${i.key}`));
      if (!left.length) { hold('already marked as taken today'); continue; }
      // Three unanswered medicine nudges in a row: stop sending one per slot. One line a day, at the first slot,
      // and the next conversation asks how it is going.
      if (medQuiet && plan.id !== medPlans[0].id) { hold('medicine nudges were not being answered: down to one a day'); continue; }
      send.push({ plan: { ...plan, items: left, all_today: medQuiet ? medPlans.flatMap((m) => m.items) : null }, state: st, mode: medQuiet ? 'one_a_day' : 'normal' }); continue;
    }
    // A reminder they asked for goes out at its time: no backing off and no daily cap (they can stop it by saying so).
    if (plan.asked) { if (plan.repeat === 'once' && st.total) { hold('this one was for once'); continue; } send.push({ plan, state: st, mode: 'normal' }); continue; }
    if (plan.repeat === 'few_times_a_week' && dayIndex % 2) { hold('this one is for a few times a week'); continue; }
    if (plan.repeat === 'weekly' && dayIndex % 7) { hold('this one is weekly'); continue; }
    if (plan.repeat === 'once' && st.total) { hold('this one was for once'); continue; }
    if (st.not_today_streak >= 2) { hold('they said "not today" twice: paused until Aarogya has asked them what would work'); continue; }
    if (st.ignored_streak >= 4) { hold('no answer four times: paused until Aarogya has asked them about it'); continue; }
    if (st.ignored_streak >= 2 && sinceLast < 2) { hold('no answer twice: backing off to every other day'); continue; }
    if (st.done_streak >= 5 && sinceLast < 3) { hold('done five times running: the habit is there, easing off to every third day'); continue; }
    if (plan.type === 'habit' && habitsToday >= 2) { hold('two other nudges already went out today'); continue; }
    habitsToday++;
    send.push({ plan, state: st, mode: 'normal' });
  }
  return { send, held };
}

// ---- wording ----

// The exact medicine lines are written by code and shown under the model's opening line.
export function plainLine(due) {
  const { plan } = due;
  if (plan.type === 'medicines') return due.mode === 'one_a_day' ? "Today's medicines" : `Medicines ${plan.when}`;
  return plan.title;
}
const WRITE_SCHEMA = { type: 'OBJECT', required: ['message', 'done', 'later', 'not_today'], properties: { message: { type: 'STRING' }, done: { type: 'STRING' }, later: { type: 'STRING' }, not_today: { type: 'STRING' } } };
// Which answers each kind of nudge offers is decided here; the model only words them.
const chipsFor = (plan, w) => (plan.type === 'habit' ? [w.done, w.later, w.not_today] : [w.done, w.later]).filter(Boolean);

export async function writeNudge(chart, due, now = new Date()) {
  const { plan, state } = due, id = chart.identity;
  const about = [...chart.notes, ...chart.goals, ...chart.routine, ...chart.habits].map((x) => x.text).slice(0, 6);
  const how = state.total === 0 ? 'This is the first time this nudge is sent.' : `Sent ${state.total} time(s) so far; done ${state.done}. ${state.done_streak >= 2 ? `Done ${state.done_streak} times running.` : state.ignored_streak ? `The last ${state.ignored_streak} got no answer (do not mention this).` : ''}`;
  const what = plan.type === 'medicines'
    ? `Medicines ${due.mode === 'one_a_day' ? 'for today (one message for the whole day)' : plan.when}. ${(plan.all_today || plan.items).length} medicine(s)${plan.items.find((i) => i.day) ? `, ${plan.items.find((i) => i.day).day}` : ''}. The app lists them under your line.`
    : plan.sub === 'tests' ? `Tests their doctor asked for are due today: ${plan.names.join('; ')}.`
    : plan.sub === 'follow_up' ? `Their follow-up visit with the doctor is tomorrow (${plan.due}).`
    : plan.sub === 'reminder' ? `A reminder they asked Aarogya for, at this time: ${plan.title}. Say plainly what it is; it was their own choice.`
    : `${plan.title}. What was said: "${plan.quote || plan.said}".${plan.anchor ? ` Tied to: ${plan.anchor}.` : ''}`;
  const p = istParts(now);
  // Fixed instructions first (system); this person and this nudge last.
  const prompt = `Person: ${id.called?.text || id.name?.text || 'name not known'}${id.age ? `, ${id.age.text}` : ''}. Language: ${id.language?.text || chart.preferences.find((x) => /language/.test(x.key))?.text || 'English as spoken in India'}.\nTime now: ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}.\n\nThe nudge: ${what}\nWhere it came from: ${plan.source}.\nHow it has gone: ${how}\n\nA little about their life:\n${about.map((a) => `- ${a}`).join('\n') || '- nothing known yet'}\n\nLast messages sent for this same thing (write something different):\n${state.last_wordings.map((w) => `- ${w}`).join('\n') || '- none yet'}`;
  try {
    const r = await flash({ system: WRITER, prompt, schema: WRITE_SCHEMA, temperature: 0.9, noThinking: true });
    const lines = plan.type === 'medicines' ? (plan.all_today || plan.items).map((i) => `• ${i.line}`) : [];
    return { message: r.json.message, lines, chips: chipsFor(plan, r.json), usage: r.usage };
  } catch { return { message: plainLine(due), lines: plan.type === 'medicines' ? plan.items.map((i) => `• ${i.line}`) : [], chips: chipsFor(plan, { done: 'Done', later: 'Later', not_today: 'Not today' }) }; }
}

// ---- writing back what happened ----

export function markSent(patientId, due, wording, now = new Date()) {
  return appendEvent(patientId, { id: randomUUID().slice(0, 8), kind: 'nudge_sent', at: now.toISOString(), slot_date: istDateKey(now), plan_id: due.plan.id, type: due.plan.type, mode: due.mode,
    title: due.plan.title, message: wording.message, lines: wording.lines, items: (due.plan.all_today || due.plan.items || []).map((i) => i.key) });
}
// outcome: done | later | not_today | ignored. "done" on a medicine nudge also records each dose as taken.
export function recordOutcome(patientId, sent, outcome, now = new Date()) {
  appendEvent(patientId, { id: randomUUID().slice(0, 8), kind: 'nudge_outcome', at: now.toISOString(), sent_id: sent.id, plan_id: sent.plan_id, outcome });
  if (outcome === 'done' && sent.type === 'medicines') for (const key of sent.items) appendEvent(patientId, { id: randomUUID().slice(0, 8), kind: 'dose', at: now.toISOString(), date: istDateKey(now), plan_id: sent.plan_id, key, how: 'said done on the nudge' });
}
// A nudge with no answer after three hours counts as not answered.
export function sweepUnanswered(patientId, now = new Date()) {
  const ev = readEvents(patientId), answered = new Set(ev.filter((e) => e.kind === 'nudge_outcome').map((e) => e.sent_id));
  for (const s of ev.filter((e) => e.kind === 'nudge_sent' && !answered.has(e.id))) if (now - new Date(s.at) > 3 * 3600e3) recordOutcome(patientId, s, 'ignored', new Date(new Date(s.at).getTime() + 3 * 3600e3));
}

// ---- what the voice agent is told about nudges before a conversation ----

export function nudgeNotes(chart, events, now = new Date()) {
  const out = [], plans = nudgePlans(chart, now);
  for (const plan of plans) {
    if (plan.setting?.decision === 'stop') { out.push(`They asked to stop the nudge for ${plan.title.toLowerCase()}. Do not bring it up again unless they do.`); continue; }
    const st = nudgeState(plan.id, events.filter((e) => !plan.setting || e.kind !== 'nudge_sent' || e.slot_date >= plan.setting.since)); if (!st.total) continue;
    const name = plan.type === 'medicines' ? `medicines ${plan.when}` : plan.title.toLowerCase();
    if (st.not_today_streak >= 2) out.push(`They said "not today" to the nudge for ${name} twice. It is paused. Ask, without pressing, whether they want it at all and what time or way would suit them.`);
    else if (st.ignored_streak >= (plan.type === 'medicines' ? 3 : 4)) out.push(`Nudges for ${name} have gone unanswered ${st.ignored_streak} times. ${plan.type === 'medicines' ? 'Ask gently how the medicines are going; do not assume they were missed.' : 'It is paused. Ask whether it is useful and what would suit them better.'}`);
    else if (st.done_streak >= 3) out.push(`They have done ${name} ${st.done_streak} times running. Worth a word of recognition if it comes up.`);
    else if (st.total >= 3) out.push(`${name}: done ${st.done} of ${st.total} times nudged.`);
  }
  const doses = events.filter((e) => e.kind === 'dose');
  if (doses.length) out.push(`Doses they confirmed taking so far: ${doses.length}.`);
  return out;
}
