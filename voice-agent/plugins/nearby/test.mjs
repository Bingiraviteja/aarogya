// Free checks of the ranking and of the plugin's wiring (no Google call, no model).
//   node plugins/nearby/test.mjs
// One paid search (about ₹3, or free inside the monthly allowance) plus the web reader:
//   node plugins/nearby/test.mjs live [lat lng]
import { rank, weightedRating, distanceKm } from './rank.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };

const here = { lat: 12.9716, lng: 77.5946 };
const at = (km) => ({ lat: here.lat + km / 111, lng: here.lng });
const places = [
  { name: 'Three perfect ratings', rating: 5.0, ratings: 3, ...at(0.4) },
  { name: 'Big and well rated', rating: 4.6, ratings: 4000, ...at(2) },
  { name: 'Big and average', rating: 3.9, ratings: 900, ...at(0.2) },
  { name: 'Closed for good', rating: 4.9, ratings: 2000, status: 'CLOSED_PERMANENTLY', ...at(0.3) },
  { name: 'Never rated', rating: null, ratings: 0, ...at(0.1) },
  { name: 'Far away', rating: 4.9, ratings: 5000, ...at(40) },
  { name: 'Shut right now', rating: 4.7, ratings: 800, open_now: false, ...at(1) },
  { name: 'Open right now', rating: 4.2, ratings: 300, open_now: true, ...at(1.5) },
];

const byRating = rank(places, { from: here });
check('a few perfect ratings do not beat thousands of good ones', byRating.findIndex((p) => p.name === 'Big and well rated') < byRating.findIndex((p) => p.name === 'Three perfect ratings'));
check('a place closed for good is never listed', !byRating.some((p) => p.name === 'Closed for good'));
check('a place far outside the area is dropped', !byRating.some((p) => p.name === 'Far away'));
check('an unrated place comes last', byRating.at(-1).name === 'Never rated');
check('nearest first when asked (emergency)', rank(places, { by: 'distance', from: here })[0].name === 'Never rated');
check('open now keeps only open places', rank(places, { from: here, openNow: true }).every((p) => p.open_now === true));
check('without a location nothing is dropped for distance', rank(places).some((p) => p.name === 'Far away'));
check('weighted rating sits between own rating and the average', weightedRating(5, 3, 4.2) > 4.2 && weightedRating(5, 3, 4.2) < 4.3);
check('distance is right to within 1%', Math.abs(distanceKm(here, at(5)) - 5) < 0.05);

process.env.VOICE_PLUGINS = 'nearby';
const P = await import('../../server/plugins.js');
check('the plugin loads and offers its two tools', P.voiceDeclarations.map((d) => d.name).join() === 'find_nearby,nearby_details');
const events = []; const h = P.voiceHandlers({ user: { city: '' }, events: { emit: (k, d) => events.push(k) }, context: () => ({ location: null }), state: {} });
const none = await h.find_nearby({ kind: 'pharmacy' });
check('with no location, area or city it asks for the area instead of guessing', none.status === 'error' && /area/.test(none.message));
check('details before any search is refused', (await h.nearby_details({ place: 'x' })).status === 'error');

if (process.argv[2] === 'live') {
  const { findNearby } = await import('./index.js'); const { browsePlaces } = await import('./browse.js');
  const loc = process.argv[3] ? { lat: +process.argv[3], lng: +process.argv[4] } : here;
  const r = await findNearby({ kind: 'pharmacy' }, { location: loc });
  console.log(`\n${r.looked_for} · ${r.source} · ${r.places.length} places`);
  for (const p of r.places) console.log(`  ${p.score}  ${p.rating}★ (${p.ratings})  ${p.distance}  ${p.name}`);
  check('live: places came back with ratings and distances', r.places.length >= 3 && r.places[0].rating > 0 && r.places[0].km != null);
  check('live: sorted by weighted rating', r.places.every((p, i) => !i || r.places[i - 1].score >= p.score));
  const d = await browsePlaces(r.places, { lookingFor: r.looked_for });
  console.log(`\nweb reader: ${d.ms} ms, searches: ${JSON.stringify(d.searches)}, tokens: ${JSON.stringify(d.usage)}`);
  for (const p of d.places) console.log(`  ${r.places.find((x) => x.id === p.id)?.name}${p.doctors.map((d) => `\n    doctor: ${JSON.stringify(d)}`).join('')}\n    - ${p.facts.join('\n    - ')}${p.book ? `\n    book: ${p.book}` : ''}`);
  if (d.unread) console.log('  could not read its answer:', d.unread);
  check('live: the web reader returned facts only for places it was given', d.places.length > 0 && d.places.every((p) => r.places.some((x) => x.id === p.id)));
  check('live: the web reader named its sources', d.sources.length > 0, `${d.sources.length} pages`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
