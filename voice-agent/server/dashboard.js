// Everything the dashboard page shows for one person, gathered from the same files the voice agent uses.
// Read-only, except: adding a prescription photo (which is read and filed like any other).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { listRecords } from './records.js';
import { readStatements, buildChart } from './memory/memory.js';
import { travellingRecord, openList, upcomingLine } from './memory/views.js';
import { nudgePlans, nudgeState, dueNudges, readEvents, writeNudge, dayOf } from './memory/nudges.js';
import { knownAbout, renderSessionContext } from './prompt.js';
import { loadUser } from './users.js';
import { istParts, istDate, spokenSlot } from './time.js';
import { DATA } from './paths.js';

const WHO = { doctor_signed: 'our doctor, signed', booked: 'Aarogya booked it', settled: 'the person settled it', doctor: 'our doctor, on the call', outside_doctor: 'outside prescription', patient_correction: 'the person', patient: 'the person said', aarogya: 'Aarogya noted' };
const KIND = { aarogya_consultation: 'Talked to Aarogya (consultation)', conversation: 'Talked to Aarogya', doctor_consultation: "Doctor's consultation", outside_prescription: 'Prescription photo added', past_visit: 'Earlier doctor visit (from old profile)', profile_import: 'Old profile brought in' };

export function dashboard(userId, now = new Date()) {
  const user = loadUser(userId), known = knownAbout(user, now), chart = known.chart;
  // Everything is shown as of `now`, so a past day can be looked at exactly as it stood.
  const iso = now.toISOString();
  const statements = readStatements(userId).filter((x) => x.at <= iso), events = readEvents(userId).filter((x) => x.at <= iso), records = listRecords(userId).filter((x) => x.created_at <= iso).sort((a, b) => a.created_at.localeCompare(b.created_at));

  // The story: each step, and what memory took from it.
  const story = records.map((r) => {
    const mine = statements.filter((s) => s.record_id === r.record_id && s.kind !== 'signature');
    return {
      id: r.record_id, at: r.created_at, when: spokenSlot(new Date(r.created_at), now), kind: r.kind, title: KIND[r.kind] || r.kind,
      what: r.kind === 'aarogya_consultation' ? r.consultation.main_concern_english : r.kind === 'doctor_consultation' ? `${r.doctor || 'Doctor'}: ${r.consultation.what_doctor_said_it_is?.text || 'consultation'}` : r.kind === 'outside_prescription' ? `${r.doctor || 'Outside doctor'}${r.date_on_it ? `, dated ${r.date_on_it}` : ''}` : '',
      summary: r.summary || '', for_whom: r.for_whom || 'self',
      brief: r.consultation?.doctor_brief || '', department: r.consultation?.department?.name || '', not_covered: r.consultation?.not_covered || [],
      booking: r.booking ? `${r.booking.doctor}, ${r.booking.when}, ${r.booking.mode}` : '',
      signed: r.kind === 'doctor_consultation' ? r.prescription.status : '',
      learned: mine.filter((s) => s.action === 'assert' && s.trust_label !== 'settled').map((s) => ({ kind: s.kind, text: s.label || s.text, by: WHO[s.trust_label] || s.said_by, quote: s.quote, unsure: s.unsure, missing: s.missing, corrects: s.replaces_keys || [] })),
      closed: mine.filter((s) => s.action !== 'assert' || s.trust_label === 'settled').map((s) => ({ kind: s.kind, text: s.text, how: s.value?.settled_how || (s.action === 'refute' ? 'said to be not true' : 'stopped'), by: WHO[s.trust_label] || s.said_by, quote: s.quote })),
    };
  });

  // Nudges: where each comes from, what today looks like hour by hour, and what has happened so far.
  const plans = nudgePlans(chart, now).map((p) => { const st = nudgeState(p.id, events); return { id: p.id, title: p.title, type: p.type, clock: p.clock, source: p.source, items: (p.items || []).map((i) => `${i.line}${i.day ? ` (${i.day})` : ''}`), on: p.on || '', setting: p.setting?.decision || '',
    sent: st.total, done: st.done, unanswered_running: st.ignored_streak, done_running: st.done_streak }; });
  const p0 = istParts(now), today = [];
  for (let m = 0; m < 1440; m += 15) { const t = istDate(p0.year, p0.month, p0.day, 0, m); const d = dueNudges(chart, events, t);
    const clock = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    for (const x of d.send) today.push({ clock, title: x.plan.title, decision: 'send', why: x.mode === 'one_a_day' ? 'one message for the whole day' : '', items: (x.plan.all_today || x.plan.items || []).map((i) => i.line), plan_id: x.plan.id });
    for (const x of d.held) today.push({ clock, title: x.plan.title, decision: 'hold', why: x.why, items: [], plan_id: x.plan.id }); }
  const outcome = new Map(events.filter((e) => e.kind === 'nudge_outcome').map((e) => [e.sent_id, e.outcome]));
  const history = events.filter((e) => e.kind === 'nudge_sent').slice(-40).reverse().map((e) => ({ at: e.at, when: spokenSlot(new Date(e.at), now), title: e.title, message: e.message, lines: e.lines || [], outcome: outcome.get(e.id) || 'waiting' }));

  // Prescriptions read from photos.
  const prescriptions = records.filter((r) => r.kind === 'outside_prescription').reverse().map((r) => ({ id: r.record_id, when: spokenSlot(new Date(r.created_at), now), doctor: r.doctor, details: r.doctor_details || '', clinic: r.department?.name || '', date_on_it: r.date_on_it || '', image: r.image ? `/api/file?user=${userId}&path=${encodeURIComponent(r.image)}` : '',
    read_ms: r.written_by?.ms, could_not_read: r.prescription.could_not_read || [], tests: r.prescription.tests_advised.map((t) => t.name), advice: r.consultation?.advice || [], follow_up: r.consultation?.follow_up?.when || '',
    medicines: r.prescription.medicines.map((m) => ({ name: m.name, strength: m.strength, how_much: m.how_much, when: m.when, for_how_long: m.for_how_long, as_written: m.quote, clear: m.heard_clearly !== false, doubt: m.doubt || '' })) }));

  // Recent calls: the cards she was given, and how fast she was.
  const calls = [];
  if (existsSync(`${DATA}sessions/`)) for (const f of readdirSync(`${DATA}sessions/`)) { let s; try { s = JSON.parse(readFileSync(`${DATA}sessions/${f}`, 'utf8')); } catch { continue; }
    if (s.user_id !== userId || s.source !== 'browser' || (s.transcript || []).length < 2 || s.started_at > iso) continue;
    calls.push({ at: s.started_at, when: spokenSlot(new Date(s.started_at), now), turns: s.transcript.filter((l) => l.role === 'agent').length, cost_inr: s.cost?.inr, reply_ms: s.latency?.p50 || null, ended: s.end_reason,
      first_line: s.transcript.find((l) => l.role === 'agent')?.text || '', cards: (s.tools || []).filter((t) => t.name === 'consult_card').map((t) => ({ waited_ms: t.ms, card: t.result?.card || '' })),
      booked: s.booking ? `${s.booking.doctor}, ${s.booking.when}` : '', cautions_cut: (s.events || []).filter((e) => e.kind === 'caution_cut').length, transcript: s.transcript.map((l) => ({ who: l.role === 'agent' ? 'Aarogya' : 'Person', text: l.text })) }); }
  calls.sort((a, b) => b.at.localeCompare(a.at));

  const day = dayOf(chart);
  return {
    user_id: userId, as_of: now.toISOString(),
    headline: [chart.identity.name?.text || 'Name not known', chart.identity.age?.text, chart.identity.sex?.text].filter(Boolean).join(', '),
    counts: { steps: story.length, statements: statements.filter((s) => s.kind !== 'signature').length, corrected: chart.corrected.length, settled: chart.settled.length, nudges_sent: events.filter((e) => e.kind === 'nudge_sent').length, doses: events.filter((e) => e.kind === 'dose').length },
    story, record: travellingRecord(chart), upcoming: upcomingLine(chart, now), open: openList(chart, now).map((o) => o.text),
    corrected: chart.corrected.map((x) => ({ was: x.text, by: WHO[x.kept_trust || x.trust_label] || '', now: x.ended_by?.text || '', quote: x.ended_by?.quote || '', also_said: x.also_said.map((a) => a.quote || a.text) })),
    settled: chart.settled.map((x) => ({ text: x.text, how: x.value?.settled_how || '', quote: x.ended_by?.quote || '', on: x.ended })),
    nudges: { plans, today, history, day: { wake: day.wake, breakfast: day.breakfast, lunch: day.lunch, dinner: day.dinner, sleep: day.sleep, known: day.known } },
    prescriptions, calls: calls.slice(0, 6),
    before_next_call: { story: renderSessionContext(user, chart, now), notes: known.brief },
  };
}

// The wording Aarogya would use for one nudge right now (one small model call).
export async function nudgeWording(userId, planId, now = new Date()) {
  const chart = knownAbout(loadUser(userId), now).chart, events = readEvents(userId);
  const plan = nudgePlans(chart, now).find((p) => p.id === planId);
  if (!plan) return { error: 'no such nudge' };
  const w = await writeNudge(chart, { plan, state: nudgeState(plan.id, events), mode: 'normal' }, now);
  return { message: w.message, lines: w.lines, chips: w.chips };
}
