// The voice agent's tools: declarations for the Live setup, and the handlers.
// Slots and bookings are thin stand-ins so a conversation can run to its end; real backends come with app integration.
import { departmentById, doctorWantsToKnow } from './kb.js';
import { guideFor, testGuideFor, clinical } from './clinical.js';
import { outOfRange } from './users.js';
import { spokenSlot, spokenPastDay, istParts, istDate } from './time.js';

export const declarations = [
  {
    name: 'lookup_guide',
    description: 'Clinical reference for one or two complaints: danger checks, history points with why each matters, department switches. Call as soon as the main complaint is clear, and again if a different new problem comes up. Silent reference; never mention it to the person.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: {
      guide_ids: { type: 'array', items: { type: 'string' }, description: 'One or two ids from the Clinical guides list.' },
    }, required: ['guide_ids'] },
  },
  {
    name: 'get_report',
    description: 'Values of one saved report of this person, each with its reference range, whether it is outside the range, the earlier value of the same test if one exists, and a plain explanation of the test. Call before saying anything specific about a report.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: {
      report_id: { type: 'string', description: 'A report id from the saved reports in the context.' },
    }, required: ['report_id'] },
  },
  {
    name: 'find_slots',
    description: 'Available doctors and times for a department. Call only after the person has agreed to look for a time.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: {
      department_id: { type: 'string', description: 'A department id from the department guide.' },
      mode: { type: 'string', enum: ['online', 'in_clinic'], description: 'Only if the person said which they prefer.' },
    }, required: ['department_id'] },
  },
  {
    name: 'book_visit',
    description: 'Books one slot that find_slots returned in this conversation. Call only after the person has clearly chosen that slot.',
    behavior: 'BLOCKING',
    parameters: { type: 'object', properties: {
      slot_id: { type: 'string' },
      department_id: { type: 'string' },
      for_whom: { type: 'string', description: '"self", or the relation and age of the person the visit is for.' },
      reason: { type: 'string', description: 'The problem in one short English line.' },
    }, required: ['slot_id', 'department_id', 'for_whom', 'reason'] },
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
    description: 'Changes the language and accent of your voice. Call it the moment you notice the person is speaking a full sentence in a language different from the one your voice is set to (named in the conversation section, or by your last set_language call), and keep talking in their language. Not for single words like haan or ok, and not between Hindi and English (one voice covers both).',
    parameters: { type: 'object', properties: {
      language: { type: 'string', enum: ['English', 'Hindi', 'Kannada', 'Tamil', 'Telugu', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi', 'Odia', 'Urdu'] },
    }, required: ['language'] },
  },
  {
    name: 'end_conversation',
    description: 'Closes the conversation. Call only after the person has said goodbye or made clear they are done, and after your own short goodbye.',
    parameters: { type: 'object', properties: {} },
  },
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

export function makeToolRunner(user, events) {
  const state = { offered: new Map(), booking: null, emergency: null, ended: false };

  function err(message) { return { status: 'error', retryable: false, message }; }

  const handlers = {
    lookup_guide({ guide_ids }) {
      const ids = (guide_ids || []).slice(0, 2);
      const guides = ids.map((id) => guideFor(id)).filter(Boolean);
      if (!guides.length) {
        const known = Object.keys(clinical.complaints);
        return err(known.length ? `No guide with those ids. Use ids from the Clinical guides list.` : 'No clinical guides are loaded. Continue with the clinician\'s sequence and the department guide.');
      }
      const deps = [...new Set(guides.flatMap((g) => g.usual_departments || []))];
      return { status: 'ok', message: 'Reference only. Ask in your own words, one question at a time, safety first.', guides, department_doctor_wants_to_know: doctorWantsToKnow(deps) };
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
      if (!departmentById[department_id]) return err(`Unknown department id ${department_id}.`);
      const slots = upcomingSlots(department_id, mode).map((s, i) => {
        const id = `s${state.offered.size + i + 1}`;
        const slot = { slot_id: id, doctor: s.doctor, doctor_speaks: s.languages, when: spokenSlot(s.at), mode: s.mode === 'online' ? 'online video consult' : 'in person at the clinic', at: s.at.toISOString(), department_id };
        return slot;
      });
      for (const s of slots) state.offered.set(s.slot_id, s);
      return { status: 'ok', message: 'Offer one or two of these in speech, not the whole list.', department: departmentById[department_id].name, slots: slots.map(({ at, department_id: _, ...rest }) => rest) };
    },

    book_visit({ slot_id, department_id, for_whom, reason }) {
      const s = state.offered.get(slot_id);
      if (!s) return err('That slot was not offered in this conversation. Call find_slots first and book only a slot it returned.');
      if (state.booking) return err(`A visit is already booked in this conversation (${state.booking.doctor}, ${state.booking.when}).`);
      state.booking = { booking_id: `B${Date.now().toString().slice(-6)}`, doctor: s.doctor, when: s.when, mode: s.mode, department: departmentById[s.department_id]?.name, for_whom, reason };
      events.emit('booking', state.booking);
      return { status: 'ok', message: 'Booked. Tell them the doctor, day and time exactly as given here.', ...state.booking };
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

    end_conversation() {
      state.ended = true;
      events.emit('end_requested', {});
      return { status: 'ok', message: 'Closing after your last words finish.' };
    },
  };

  return {
    state,
    run(name, args) {
      const h = handlers[name];
      if (!h) return err(`Unknown tool ${name}.`);
      try { return h(args || {}); } catch (e) { return err(`Tool failed: ${e.message}`); }
    },
  };
}
