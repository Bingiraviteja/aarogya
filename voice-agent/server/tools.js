// The voice agent's tools: declarations for the Live setup (each says when to call it), and the handlers.
// Slots and bookings are thin stand-ins so a conversation can run to its end; real backends come with app integration.
//
// Knowledge reaches the agent through one tool, consult_card. A reader (Gemini Flash, prompt/consult_reader.md)
// follows the conversation in the background: it picks the clinical guide, removes what the person's memory or the
// conversation already answers, and keeps a short card current: what to ask this person next, and which doctor fits.
// The agent asks for the card when the problem is clear and again before naming a doctor; because the reader has
// already run, the answer is there without a pause.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { departmentById, renderDepartmentChoices } from './kb.js';
import { guideFor, testGuideFor, renderGuideIndex } from './clinical.js';
import { outOfRange } from './users.js';
import { spokenSlot, spokenPastDay, istParts, istDate, istDateKey } from './time.js';
import { flash, createCache } from './flash.js';
import { voiceDeclarations, voiceHandlers } from './plugins.js';

// One fixed block for every conversation (instructions + guide list + departments): cacheable. The person's notes
// and the chosen guides follow, fixed for one conversation; the conversation so far goes last.
const READER = readFileSync(fileURLToPath(new URL('../prompt/consult_reader.md', import.meta.url)), 'utf8')
  .replace('{{guide_index}}', renderGuideIndex()).replace('{{departments}}', renderDepartmentChoices());
const S = { type: 'STRING' }, ITEMS = { type: 'ARRAY', items: { type: 'OBJECT', required: ['ask_about', 'why'], properties: { ask_about: S, why: S } } };
const CARD_SCHEMA = { type: 'OBJECT', required: ['guide_ids', 'problem', 'danger_first', 'still_needed', 'from_their_notes', 'already_known', 'enough', 'department_id', 'department_reason', 'see_today'],
  properties: { guide_ids: { type: 'ARRAY', items: S }, problem: S, danger_first: ITEMS, still_needed: ITEMS, from_their_notes: { type: 'ARRAY', items: S }, already_known: { type: 'ARRAY', items: S },
    enough: { type: 'BOOLEAN' }, department_id: S, department_reason: S, see_today: { type: 'BOOLEAN' } } };

export const declarations = [
  {
    name: 'consult_card',
    description: 'Your reference for this person and this problem: what to ask next (danger checks first), what you already know and need not ask, and which kind of doctor fits. Call it (1) as soon as the main problem is clear, (2) when a new, different problem or a striking new symptom comes up, and (3) every time just before you tell the person which kind of doctor to see. Never in an emergency. Silent: never mention it.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: { main_problem: { type: 'string', description: 'The problem in one short English line.' } }, required: ['main_problem'] },
  },
  {
    name: 'get_report',
    description: 'Values of one saved report of this person, each with its reference range, whether it is outside the range, the earlier value of the same test if one exists, and a plain explanation of the test. Call before saying anything specific about a report.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: { report_id: { type: 'string', description: 'A report id from your notes.' } }, required: ['report_id'] },
  },
  {
    name: 'find_slots',
    description: 'Shows the person the best rated doctors of this kind near them, on the next screen, where they choose a call or a visit in person. Call only after they have agreed to see the doctors. Never name a doctor, hospital or time yourself.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: {
      department_id: { type: 'string', description: 'The department id given by consult_card.' },
      mode: { type: 'string', enum: ['online', 'in_clinic'], description: 'Only if the person said which they prefer.' },
    }, required: ['department_id'] },
  },
  {
    name: 'book_visit',
    description: 'Books one slot that find_slots returned in this conversation. Call only after the person has clearly chosen that slot. Then tell them the doctor, day and time exactly as returned.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: {
      slot_id: { type: 'string' }, department_id: { type: 'string' },
      for_whom: { type: 'string', description: '"self", or the relation and age of the person the visit is for.' },
      reason: { type: 'string', description: 'The problem in one short English line.' },
    }, required: ['slot_id', 'department_id', 'for_whom', 'reason'] },
  },
  {
    name: 'cancel_visit',
    description: 'Cancels a visit that is already booked (your notes list it as an upcoming visit). Call only when the person clearly asks to cancel it or to move it to another time. To move it: cancel it, then find times and book the new one.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: { doctor: { type: 'string', description: 'The doctor of the visit to cancel, as written in your notes. Leave empty if there is only one upcoming visit.' } } },
  },
  {
    name: 'raise_emergency',
    description: 'Shows emergency help (call buttons) on the person\'s screen. Call the moment you recognise an emergency danger sign or talk of self-harm (not for problems that only need a doctor today), then speak to them at once.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: {
      kind: { type: 'string', enum: ['medical', 'mental_health'] },
      what_they_said: { type: 'string', description: 'The danger sign in a few English words.' },
    }, required: ['kind', 'what_they_said'] },
  },
  {
    name: 'set_language',
    behavior: 'BLOCKING',
    description: 'Changes the language and accent of your voice. Call it the moment the person speaks a full sentence in a language different from the one your voice is set to, and keep talking in their language. Not for single words like haan or ok, and not between Hindi and English (one voice covers both).',
    parameters: { type: 'object', properties: {
      language: { type: 'string', enum: ['English', 'Hindi', 'Kannada', 'Tamil', 'Telugu', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi', 'Odia', 'Urdu'] },
    }, required: ['language'] },
  },
  {
    name: 'set_reminder',
    behavior: 'BLOCKING',
    description: 'Saves a reminder the person asks for ("remind me at 10 pm to take my tablet", "remind me to drink water at 11 every day"). The app sends it at that time. Only what they ask to be reminded of, or what their doctor prescribed: never choose a medicine, dose or time for them. Confirm it in one short line after it is saved.',
    parameters: { type: 'object', properties: {
      what: { type: 'string', description: 'What to remind them of, in a few plain English words, as they said it ("take the paracetamol tablet", "drink a glass of water").' },
      time: { type: 'string', description: '24-hour time HH:MM, India time, e.g. "22:00".' },
      repeat: { type: 'string', enum: ['daily', 'once'], description: 'daily unless they said only once, today or tomorrow.' },
      date: { type: 'string', description: 'For once: the date YYYY-MM-DD if they said a day. Leave empty for the next time this clock time comes.' },
      quote: { type: 'string', description: 'Their own words asking for it.' },
    }, required: ['what', 'time', 'repeat'] },
  },
  {
    name: 'end_conversation',
    description: 'Closes the conversation. Call only after the person has said goodbye or made clear they are done, and after your own short goodbye.',
    parameters: { type: 'object', properties: {} },
  },
  // Tools from plugins switched on with VOICE_PLUGINS (server/plugins.js). None by default.
  ...voiceDeclarations,
];

// Which tools are non-blocking (their result is added silently).
export const SILENT_TOOLS = new Set(['end_conversation']);

const DOCTORS = {
  general_medicine: [['Dr. Priya Raghavan', 'English, Tamil, Hindi'], ['Dr. Sameer Khan', 'Hindi, English, Urdu']],
  diabetes_consultation: [['Dr. Anil Saxena', 'Hindi, English'], ['Dr. Revathi Menon', 'Malayalam, English, Tamil']],
  endocrinology: [['Dr. Lakshmi Narayanan', 'Tamil, English'], ['Dr. Rohit Bansal', 'Hindi, English, Punjabi']],
  orthopedics: [['Dr. Vikram Sethi', 'Hindi, English'], ['Dr. Harsha Gowda', 'Kannada, English, Hindi']],
  gynecology: [['Dr. Meera Kulkarni', 'Marathi, Hindi, English'], ['Dr. Shalini Rao', 'Kannada, Telugu, English']],
  psychology: [['Ananya Iyer, counselling psychologist', 'English, Tamil, Hindi'], ['Rahul Deshpande, counselling psychologist', 'Marathi, Hindi, English']],
};
function doctorsFor(dep) {
  if (DOCTORS[dep]) return DOCTORS[dep];
  const name = departmentById[dep]?.name || 'specialist';
  return [[`Dr. Kavitha Reddy (${name})`, 'Telugu, English, Hindi'], [`Dr. Arvind Mishra (${name})`, 'Hindi, English']];
}

// Next free times, IST: today's later slots, then tomorrow and the day after.
function upcomingSlots(dep, mode, now = new Date()) {
  const p = istParts(now);
  const times = [[10, 0], [11, 30], [16, 0], [18, 30]];
  const out = [];
  for (let d = 0; d < 3 && out.length < 4; d++) {
    for (const [h, m] of times) {
      const at = istDate(p.year, p.month, p.day + d, h, m);
      if (at.getTime() < now.getTime() + 45 * 60000) continue;
      const doc = doctorsFor(dep)[(d + h) % 2];
      out.push({ at, doctor: doc[0], languages: doc[1], mode: mode || (h < 12 ? 'in_clinic' : 'online') });
      if (out.length >= 4) break;
    }
  }
  return out;
}

// context(): what the session knows right now: { transcript, notes (the fuller notes, for the reader), pausedNudges }.
export function makeToolRunner(user, events, context = () => ({ transcript: [], notes: '', pausedNudges: [] })) {
  const state = { offered: new Map(), booking: null, emergency: null, ended: false, guides: [], cardCalls: 0, readerLog: [], department: null, cancelled: [] };

  function err(message) { return { status: 'error', retryable: false, message }; }

  // ---- the reader ----

  async function readOnce(mainProblem) {
    const ctx = context();
    const talk = ctx.transcript.map((l) => `${l.role === 'agent' ? 'aarogya' : 'person'}: ${l.text}`).join('\n');
    const guideText = state.guides.length ? JSON.stringify(state.guides.map(({ id, complaint, danger_checks, history_points, switches, saved_context_matters, special_groups, usual_departments }) => ({ id, complaint, danger_checks, history_points, switches, saved_context_matters, special_groups, usual_departments }))) : 'None chosen yet.';
    // Everything that stays the same through this conversation (instructions, guide list, departments, the person's
    // notes, the chosen guides) is one block. Once the guides are chosen it is stored once and every later reading
    // points to the stored copy, so only the conversation so far is sent at full price.
    const system = `${READER}\n## Aarogya's notes about the person\n\n${ctx.notes}\n\n## Full text of the guides chosen so far\n\n${guideText}`;
    const key = state.guides.map((g) => g.id).join('+');
    if (state.guides.length && state.cache?.key !== key) { const c = { key, made: null }; state.cache = c; createCache({ system, ...(process.env.READER_MODEL ? { model: process.env.READER_MODEL } : {}) }).then((m) => { c.made = m; if (m) state.readerLog.push({ at: new Date().toISOString(), cache_created_tokens: m.tokens, guides: key }); }); }
    const cached = state.guides.length && state.cache?.key === key ? state.cache.made?.name : null;
    const started = Date.now();
    const r = await flash({ system, cached, schema: CARD_SCHEMA, temperature: 0, noThinking: true, ...(process.env.READER_MODEL ? { model: process.env.READER_MODEL } : {}),
      prompt: `${mainProblem ? `Main problem as Aarogya understands it: ${mainProblem}\n\n` : ''}Conversation so far:\n${talk}` });
    state.readerLog.push({ at: new Date().toISOString(), ms: Date.now() - started, lines: ctx.transcript.length, guides: state.guides.map((g) => g.id), enough: r.json.enough, department_id: r.json.department_id,
      prompt_tokens: r.usage?.promptTokenCount || 0, cached_tokens: r.usage?.cachedContentTokenCount || 0 });
    return r.json;
  }
  // One reading. If the reader asks for a guide it has not been given yet, the guide is loaded for the next reading;
  // this one is used as it is, so the first card is never held up by a second pass.
  async function read(mainProblem) {
    const card = await readOnce(mainProblem);
    const want = (card.guide_ids || []).filter((id) => guideFor(id)).slice(0, 2);
    const changed = want.length && want.some((id) => !state.guides.find((g) => g.id === id));
    if (changed) state.guides = want.map((id) => ({ id, ...guideFor(id) }));
    state.card = card;
    if (changed) state.rerun = true; // read again with the guide's full text, in the background
    return card;
  }
  // Called by the session each time the person finishes speaking. One reading at a time; if the person speaks again
  // while one is running, a single follow-up is queued. (Overlapping readings piled up and took 15 to 36 seconds.)
  function prepare(again = false) {
    const n = context().transcript.filter((l) => l.role === 'user').length;
    if (!n || state.emergency || (!again && state.pending?.userLines === n)) return;
    if (state.running) { state.rerun = true; return; }
    const p = { userLines: n }; state.pending = p; state.running = true;
    p.promise = read('').catch((e) => { state.readerLog.push({ error: e.message }); return null; })
      .finally(() => { state.running = false; if (state.rerun) { state.rerun = false; prepare(true); } });
  }
  // The card for the conversation as it stands. The person never waits more than 2.5 s: past that, the last
  // finished card is used, which is at most one exchange behind.
  async function latestCard(mainProblem) {
    const n = context().transcript.filter((l) => l.role === 'user').length;
    // If a reading is already running, that is the one to wait for; a second one is never started beside it.
    const fresh = state.running || state.pending?.userLines === n ? state.pending.promise : read(mainProblem).catch((e) => { state.readerLog.push({ error: e.message }); return null; });
    const wait = (ms) => Promise.race([fresh, new Promise((res) => setTimeout(() => res('slow'), ms))]);
    let r = await wait(2500);
    if (r === 'slow' && state.card) { state.readerLog.push({ at: new Date().toISOString(), note: 'reader was slow; used the previous card' }); return state.card; }
    if (r === 'slow') r = await wait(4000); // the very first card has nothing to fall back on: give it a little longer
    return r === 'slow' ? null : r || state.card || null;
  }

  const handlers = {
    // Returns the card as a few plain lines. The first call is the working card for taking the history. Later calls
    // say what is still missing, or that there is enough, with the doctor to name.
    async consult_card({ main_problem }) {
      state.cardCalls++;
      const ctx = context(), card = await latestCard(main_problem), L = [];
      if (!card) return { status: 'ok', card: 'Ask next: since how many days, exactly. Then: how bad it is, what else has come with it, and what they have taken for it. One question at a time. Ask for the card again after that.' };
      const final = state.cardCalls > 1;

      // A paused nudge is raised before the doctor is named, because only the person can settle it. Code checks that
      // Aarogya really asked (its own words since then mention the reminder) and sends it back once if not.
      const notes = [...(card.from_their_notes || [])].slice(0, 2);
      let nudgeNow = false, nudgeAsk = '';
      // On every card until it has been asked: in one call out of four she asked for the card only once.
      if (ctx.pausedNudges.length) {
        const agentLines = ctx.transcript.filter((l) => l.role === 'agent');
        const said = agentLines.slice(state.agentLinesAtNudge ?? Infinity).some((l) => /remind|nudge|notif|message|alert/i.test(l.text));
        if (state.nudgeRounds === undefined || (!said && state.nudgeRounds < 2)) { state.nudgeRounds = (state.nudgeRounds || 0) + 1; state.agentLinesAtNudge = agentLines.length; nudgeNow = true;
          nudgeAsk = ctx.pausedNudges[0].replace(/^Nudges for (.*?) have gone unanswered.*$/i, 'the reminders you send them for "$1" have gone unanswered and are paused: ask whether they are useful to them, or should come at another time, or should stop'); }
      }

      const dep = departmentById[card.department_id] || departmentById.general_medicine;
      // The reason is said aloud to the person, so it may say what the doctor looks after, never what might be behind this.
      const CAUSE = /\bcaus|due to|because of your|result of|leads? to|may be your|might be your|linked to|related to|connected to|associated with|trigger|contribut|responsible for|sign of|is from|comes from|behind (it|this|the)/i;
      const clean = (d) => `- ${d.ask_about}${d.why && !CAUSE.test(d.why) ? ` (${d.why})` : ''}`;
      const why = card.department_reason && !CAUSE.test(card.department_reason) ? card.department_reason
        : dep.id === 'general_medicine' ? 'they look after problems like this and will guide you further' : `${/^[aeiou]/i.test(dep.name) ? 'an' : 'a'} ${dep.name.toLowerCase()} doctor looks after problems like this`;
      const danger = card.danger_first || [], needed = (card.still_needed || []).slice(0, state.cardCalls > 3 ? 0 : 4);
      const open = danger.length + needed.length + (nudgeNow ? 1 : 0);

      L.push(`${card.problem || main_problem}`);
      if (danger.length) { L.push('', 'Ask first, for safety:'); danger.forEach((d) => L.push(clean(d))); }
      if (needed.length) { L.push('', 'Still worth asking, most useful first:'); needed.forEach((d) => L.push(clean(d))); }
      if (nudgeAsk) L.push('', 'Ask this once, as one short question, before you name the doctor:', `- ${nudgeAsk}`);
      if (notes.length) { L.push('', 'Keep in mind:'); notes.filter((n) => !CAUSE.test(n)).forEach((n) => L.push(`- ${n}`)); }
      if ((card.already_known || []).length) L.push('', `Already known, do not ask: ${card.already_known.slice(0, 4).join(' · ')}`);
      const doctorLine = `${dep.name} doctor (department_id ${dep.id}), because ${why}${card.see_today ? '. A doctor should see this today' : ''}`;
      if (final && !open) {
        state.department = { id: dep.id, name: dep.name, reason: why, see_today: !!card.see_today };
        L.push('', `There is enough. Doctor to see: ${doctorLine}.`, 'Now: say back what you understood in two or three short sentences and let them confirm. Then tell them this kind of doctor and why in one line, and in the same breath ask if they would like to see the best doctors for this.');
      } else {
        // The doctor is on every card, so naming the right one never depends on another call being made.
        state.department = { id: dep.id, name: dep.name, reason: why, see_today: !!card.see_today };
        L.push('', `Likely doctor: ${doctorLine}.`, final
          ? 'Ask what is listed above first, one at a time. Then say back what you understood, let them confirm, tell them this kind of doctor and why in one line, and ask if they would like to see the best doctors for this. If an answer changes the picture, ask for the card again.'
          : 'Ask in your own words, in their language, one thing at a time, safety first. Ask for the card again just before you tell them which doctor to see.');
      }
      return { status: 'ok', card: L.join('\n') };
    },

    get_report({ report_id }) {
      const r = (user.reports || []).find((x) => x.id === report_id);
      if (!r) return err(`No saved report with id ${report_id}. Saved report ids: ${(user.reports || []).map((x) => x.id).join(', ') || 'none'}.`);
      const older = (user.reports || []).filter((x) => x.date < r.date).sort((a, b) => b.date.localeCompare(a.date));
      const values = r.values.map((v) => {
        const prev = older.map((o) => ({ o, pv: o.values.find((x) => x.test === v.test) })).find((x) => x.pv);
        return {
          test: v.test, value: v.value, unit: v.unit,
          range: `${v.ref_low} to ${v.ref_high} ${v.unit}`,
          position: outOfRange(v) ? `${outOfRange(v)} range` : 'inside range',
          earlier: prev ? `${prev.pv.value} ${prev.pv.unit} on ${spokenPastDay(prev.o.date)}` : null,
          about_this_test: testGuideFor(v.test),
        };
      });
      events.emit('report', { report_id: r.id, name: r.name, date: r.date, values: r.values });
      return { status: 'ok', message: 'Speak only from these values. Start with the one or two that matter.', report: { name: r.name, date: spokenPastDay(r.date), lab: r.lab }, values };
    },

    find_slots({ department_id, mode }) {
      if (!departmentById[department_id] && state.department) department_id = state.department.id;
      if (!departmentById[department_id]) return err(`Unknown department id ${department_id}. Ask for the consult card to get the department.`);
      const slots = upcomingSlots(department_id, mode).map((s, i) => {
        const id = `s${state.offered.size + i + 1}`;
        return { slot_id: id, doctor: s.doctor, doctor_speaks: s.languages, when: spokenSlot(s.at), mode: s.mode === 'online' ? 'online video consult' : 'in person at the clinic', at: s.at.toISOString(), department_id };
      });
      for (const s of slots) state.offered.set(s.slot_id, s);
      return { status: 'ok', department: departmentById[department_id].name, slots: slots.map(({ at, department_id: _, ...rest }) => rest) };
    },

    book_visit({ slot_id, department_id, for_whom, reason }) {
      const s = state.offered.get(slot_id);
      if (!s) return err('That slot was not offered in this conversation. Call find_slots first and book only a slot it returned.');
      if (state.booking) return err(`A visit is already booked in this conversation (${state.booking.doctor}, ${state.booking.when}).`);
      // Memory already holds a visit with this doctor at this time: it is not booked a second time.
      const same = (context().upcomingVisits || []).find((v) => v.doctor === s.doctor && v.at === s.at && !state.cancelled.some((c) => c.at === v.at && c.doctor === v.doctor));
      if (same) return { status: 'ok', already_booked: true, message: `This visit is already booked (${same.doctor}, ${s.when}, ${same.mode}). Do not book it again; tell them it is confirmed.` };
      state.booking = { booking_id: `B${Date.now().toString().slice(-6)}`, doctor: s.doctor, when: s.when, at: s.at, mode: s.mode, department: departmentById[s.department_id]?.name, department_id: s.department_id, for_whom, reason };
      events.emit('booking', state.booking);
      return { status: 'ok', message: 'Booked. The doctor will already have what they told you.', ...state.booking };
    },

    cancel_visit({ doctor }) {
      const up = (context().upcomingVisits || []).filter((v) => !state.cancelled.some((c) => c.at === v.at && c.doctor === v.doctor));
      const want = (doctor || '').toLowerCase().replace(/dr\.?\s*/g, '').trim();
      const v = up.length === 1 && !want ? up[0] : up.find((x) => want && x.doctor.toLowerCase().includes(want)) || (up.length === 1 ? up[0] : null);
      if (!up.length) return err('There is no upcoming visit to cancel.');
      if (!v) return err(`There is more than one upcoming visit (${up.map((x) => x.doctor).join('; ')}). Ask which one, then call again with the doctor's name.`);
      state.cancelled.push(v); events.emit('cancelled', v);
      return { status: 'ok', message: `Cancelled: ${v.doctor}, ${spokenSlot(new Date(v.at))}. Tell them it is cancelled. If they want another time, find times and book it.` };
    },

    raise_emergency({ kind, what_they_said }) {
      state.emergency = { kind, what_they_said, at: new Date().toISOString() };
      const numbers = kind === 'mental_health'
        ? { tele_manas: '14416 (free, all day and night)', emergency: '112' }
        : { ambulance: '108', emergency: '112' };
      events.emit('emergency', { kind, what_they_said, numbers });
      return { status: 'ok', message: 'The call buttons are on their screen. Speak to them now: say the numbers aloud in words, stay with them, keep turns very short.', numbers };
    },

    set_language({ language }) {
      events.emit('language_request', { language });
      return { status: 'ok', message: `Your voice is now set to ${language}. Reply to them in ${language}. If they later speak a full sentence in any other language, including Hindi or English, call set_language again with that language.` };
    },

    async set_reminder({ what, time, repeat, date, quote }) {
      const t = /^(\d{1,2}):(\d{2})$/.exec(String(time || '').trim());
      if (!what || !t || Number(t[1]) > 23 || Number(t[2]) > 59) return err('Ask them what to be reminded of and at what time, then call again with time as HH:MM.');
      const clock = `${t[1].padStart(2, '0')}:${t[2]}`;
      let on = '';
      if (repeat === 'once') {
        // No day given: the next time this clock time comes (later today, else tomorrow).
        const p = istParts(), passed = Number(t[1]) * 60 + Number(t[2]) <= p.hour * 60 + p.minute;
        on = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : istDateKey(new Date(Date.now() + (passed ? 864e5 : 0)));
      }
      const { noteReminder } = await import('./memory/memory.js');
      const saved = noteReminder(user.user_id, { what, time: clock, repeat, date: on, quote });
      if (!saved) return err('The reminder could not be saved. Tell them so plainly.');
      events.emit('reminder', { what, time: clock, repeat, date: on });
      return { status: 'ok', saved: saved.text, message: 'Saved. Confirm in one short line, in their language: what and when. Do not add advice about the medicine.' };
    },

    end_conversation() {
      state.ended = true;
      events.emit('end_requested', {});
      return { status: 'ok', message: 'Closing after your last words finish.' };
    },
  };

  Object.assign(handlers, voiceHandlers({ user, events, context, state }));

  return {
    state, prepare,
    async run(name, args) {
      const h = handlers[name];
      if (!h) return err(`Unknown tool ${name}.`);
      try { return await h(args || {}); } catch (e) { return err(`Tool failed: ${e.message}`); }
    },
  };
}
