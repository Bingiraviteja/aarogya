// Renders the department guide from kb/department_routing_kb.json.
// Rendered: danger signs, tie-break rules, one compact block per department
// (id, name, what the doctor wants to know, when to switch).
// Never rendered: triggers, source, assistant_rules, the fixed emergency response sentences, examples.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const KB_PATH = fileURLToPath(new URL('../kb/department_routing_kb.json', import.meta.url));
export const kb = JSON.parse(readFileSync(KB_PATH, 'utf8'));

export const departments = kb.departments.map((d) => ({ id: d.id, name: d.name }));
export const departmentById = Object.fromEntries(kb.departments.map((d) => [d.id, d]));

// The KB flag text points at a response sentence we do not render; drop that pointer.
function cleanFlag(f) {
  return f.replace(/\s*\(use mental_health_response\)\s*/i, ' (mental health danger)').trim();
}

export function renderDepartmentGuide() {
  const out = [];
  out.push('Danger signs. Check every turn; any of these means an emergency:');
  for (const f of kb.emergency_red_flags.flags) out.push(`- ${cleanFlag(f)}`);
  out.push('');
  out.push('Choosing between departments:');
  for (const r of kb.tie_break_rules) out.push(`- ${r}`);
  out.push('');
  out.push('Departments (id: name; when to switch). What each department\'s doctor wants to know comes back with lookup_guide.');
  for (const d of kb.departments) {
    const also = d.also_covers?.length ? ` (also ${d.also_covers.join(', ')})` : '';
    const re = Object.entries(d.reroute_if || {});
    out.push(`- ${d.id}: ${d.name}${also}${re.length ? `; switch to ${re.map(([cond, to]) => `${to} if ${cond}`).join(', ')}` : ''}`);
  }
  return out.join('\n');
}

// "What the doctor wants to know" from the routing KB, returned with lookup_guide for the guide's departments.
export function doctorWantsToKnow(ids) {
  return ids.filter((id) => departmentById[id]).map((id) => ({ department: departmentById[id].name, points: departmentById[id].questions }));
}

// The talker carries only the danger signs. Choosing between the 30 departments is the checker's job.
export function renderDangerSigns() {
  return kb.emergency_red_flags.flags.map((f) => `- ${cleanFlag(f)}`).join('\n');
}
// Everything about departments, for the checker: tie-break rules, each department, what it also covers, when to switch.
export function renderDepartmentChoices() {
  const out = ['Choosing between departments:', ...kb.tie_break_rules.map((r) => `- ${r}`), '', 'Departments (id: name; when to switch):'];
  for (const d of kb.departments) {
    const also = d.also_covers?.length ? ` (also ${d.also_covers.join(', ')})` : '';
    const re = Object.entries(d.reroute_if || {});
    out.push(`- ${d.id}: ${d.name}${also}${re.length ? `; switch to ${re.map(([cond, to]) => `${to} if ${cond}`).join(', ')}` : ''}`);
  }
  return out.join('\n');
}

