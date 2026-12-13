// The clinical knowledge base: complaint guides, test guides and the everyday-words glossary,
// one JSON file each in kb/build/ (see kb/SCHEMA.md). Loaded once at start.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { departmentById } from './kb.js';

const DIR = fileURLToPath(new URL('../kb/build/', import.meta.url));

function loadAll() {
  const complaints = {}, tests = {}; let glossary = null; const problems = [];
  if (!existsSync(DIR)) return { complaints, tests, glossary, problems: ['kb/build/ missing'] };
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.json')).sort()) {
    let e;
    try { e = JSON.parse(readFileSync(DIR + f, 'utf8')); } catch (err) { problems.push(`${f}: ${err.message}`); continue; }
    if (e.kind === 'complaint') {
      for (const d of [...(e.usual_departments || []), ...(e.switches || []).map((s) => s.then)])
        if (d && !departmentById[d] && !/emergency|urgent|same.day/i.test(d)) problems.push(`${f}: unknown department "${d}"`);
      complaints[e.id] = e;
    } else if (e.kind === 'test') tests[e.id] = e;
    else if (e.kind === 'glossary') glossary = e;
    else problems.push(`${f}: unknown kind`);
  }
  return { complaints, tests, glossary, problems };
}

export const clinical = loadAll();

export function renderGuideIndex() {
  const ids = Object.keys(clinical.complaints);
  if (!ids.length) return 'No clinical guides are loaded. Follow the clinician\'s sequence and the department guide.';
  return ids.map((id) => `- ${id}: ${clinical.complaints[id].complaint}`).join('\n');
}

// The ids alone: they are written to be read (child_fever, long_cough_tb_screen), so the talker needs no descriptions.
export function renderGuideIds() {
  return Object.keys(clinical.complaints).join(', ') || 'none loaded';
}

export function renderGlossary() {
  const terms = clinical.glossary?.terms || [];
  if (!terms.length) return 'No glossary is loaded.';
  return terms.map((t) => `- "${t.say}": ${t.means}`).join('\n');
}

// What lookup_guide returns: the guide without sources or the people_say list.
export function guideFor(id) {
  const e = clinical.complaints[id];
  if (!e) return null;
  const { sources, people_say, kind, ...rest } = e;
  return rest;
}

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Find the test guide for a test name printed on a report ("Fasting blood sugar" -> fasting_and_pp_sugar).
export function testGuideFor(testName) {
  // Whole-word matching: a guide name counts only if all its words appear in the printed test name
  // (or it is an exact match). The guide whose matching name has the most words wins.
  const n = norm(testName);
  const words = new Set(n.split(' '));
  let best = null, bestScore = 0;
  for (const g of Object.values(clinical.tests)) {
    const names = [g.test, g.id.replace(/_/g, ' '), ...(g.people_say || [])].map(norm).filter(Boolean);
    let score = 0;
    for (const c of names) {
      if (c === n) { score = Math.max(score, 100); continue; }
      const cw = c.split(' ').filter((w) => w.length > 1 && !['test', 'level', 'and', 'the', 'of', 'blood'].includes(w));
      if (cw.length && cw.every((w) => words.has(w))) score = Math.max(score, cw.length);
    }
    if (score > bestScore) { best = g; bestScore = score; }
  }
  if (!best) return null;
  return { id: best.id, what_it_measures: best.what_it_measures, what_moves_it: best.what_moves_it,
    which_doctor: best.which_doctor, urgent_if: best.urgent_if, useful_questions: best.useful_questions, never_say: best.never_say };
}
