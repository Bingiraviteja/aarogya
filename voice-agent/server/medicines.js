// Is this medicine name a real one, or was it probably misheard or misread?
// Names come from kb/medicines/ (an open list of about 185,000 Indian brand names and 1,700 ingredient names; see
// SOURCE.md there). This never changes a name. It answers one of three things, and the caller decides what to do:
//   known     the name is in the list
//   close     the name is not in the list, but one or two letters away from names that are ("Azitral" → Azithral),
//             or it contains a known ingredient with extra sounds around it ("evercetirizine" → cetirizine)
//   unknown   not in the list and nothing close. The list is not complete (some common supplements are missing),
//             so this alone is not treated as an error.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../kb/medicines/', import.meta.url));
let lists = null;
function load() {
  if (lists) return lists;
  const read = (f) => { try { return readFileSync(DIR + f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
  // brands.txt: name, tab, number of products with that name (how common it is)
  const count = new Map(read('brands.txt').map((l) => { const [n, c] = l.split('\t'); return [n, Number(c) || 1]; }));
  const brands = [...count.keys()], generics = read('generics.txt');
  const single = [...new Set([...brands.filter((b) => !b.includes(' ')), ...generics.filter((g) => !g.includes(' '))])];
  const byLen = new Map(); for (const w of single) { if (!byLen.has(w.length)) byLen.set(w.length, []); byLen.get(w.length).push(w); }
  return (lists = { count, all: new Set([...brands, ...generics]), byLen, generics: generics.filter((g) => !g.includes(' ') && g.length >= 7), loaded: brands.length > 0 });
}

const FORMS = new Set(['tablet', 'tablets', 'tab', 'capsule', 'capsules', 'cap', 'syrup', 'syp', 'injection', 'inj', 'drops', 'cream', 'gel', 'ointment', 'oint', 'sachet', 'spray', 'inhaler', 'mg', 'ml', 'mcg', 'gm', 'iu']);
// Words that are a description, not a name: nothing to check.
const VAGUE = new Set(['vitamin', 'vitamins', 'calcium', 'iron', 'painkiller', 'antacid', 'antibiotic', 'medicine', 'medication', 'tonic', 'supplement', 'multivitamin', 'insulin', 'ors', 'steroid', 'name', 'not', 'known', 'unknown', 'for', 'some', 'a', 'the']);

// Edit distance, stopping early once it is clearly above `max`. A swap of two neighbouring letters counts as one.
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v); if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}

export function checkMedicine(name) {
  const L = load();
  const words = (name || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((w) => w && !FORMS.has(w) && !/^\d/.test(w));
  // A description is not a name: "a vitamin tablet", "medication for diabetes, name not known".
  if (!L.loaded || !words.length || VAGUE.has(words[0]) || words.some((w) => w === 'known' || w === 'unknown')) return { status: 'not_checked', closest: [] };
  const first = words[0], two = words.slice(0, 2).join(' ');
  if (L.all.has(two) || L.all.has(first) || words.some((w) => w.length >= 6 && L.all.has(w))) return { status: 'known', closest: [] };
  if (first.length < 4) return { status: 'unknown', closest: [] };
  const max = first.length >= 7 ? 2 : 1, found = [];
  for (let len = first.length - max; len <= first.length + max; len++) for (const w of L.byLen.get(len) || []) {
    if (w[0] !== first[0] && w[1] !== first[1]) continue; // misheard names nearly always keep their opening sound
    const d = distance(first, w, max); if (d <= max) found.push([d, w]);
  }
  // Nearest first; among equally near names, the more common one first (Azithral before Aziral).
  found.sort((a, b) => a[0] - b[0] || (L.count.get(b[1]) || 0) - (L.count.get(a[1]) || 0) || a[1].localeCompare(b[1]));
  const inside = L.generics.filter((g) => first.includes(g) && first !== g).slice(0, 2);
  const closest = [...new Set([...found.filter((f) => f[0] === found[0]?.[0]).map((f) => f[1]), ...inside])].slice(0, 3);
  return { status: closest.length ? 'close' : 'unknown', closest };
}
const cap = (w) => w.replace(/\b[a-z]/g, (c) => c.toUpperCase());
// One plain line for a doctor or the person, or '' when there is nothing to say.
export function medicineDoubt(name) {
  const r = checkMedicine(name);
  return r.status === 'close' ? `"${name}" is not in the medicine list; the nearest names are ${r.closest.map(cap).join(', ')}. Please confirm the name.` : '';
}
