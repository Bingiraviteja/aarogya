// Ranking is done by code, never by a model.
//
// "Best rated first" cannot be the plain star rating: a clinic with 5.0 from 3 ratings would sit above a hospital
// with 4.6 from 4,000. So each place's rating is pulled toward the average of the whole list, and the pull is
// weaker the more ratings it has (the usual weighted-rating formula):
//   weighted = (n / (n + M)) * rating + (M / (n + M)) * average
// M is how many ratings it takes before a place's own rating counts as much as the average.
const M = 50;

export function distanceKm(a, b) {
  if (!a || !b) return null;
  const R = 6371, rad = (d) => d * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function weightedRating(rating, count, average) {
  if (!rating || !count) return 0;
  return (count / (count + M)) * rating + (M / (count + M)) * average;
}

// places: [{ rating, ratings, lat, lng, open_now, status }]
// by: 'rating' (weighted rating, nearer first on a tie) or 'distance' (nearest first; used in an emergency).
// from: { lat, lng } or null. withinKm: places farther than this are dropped when the distance is known; if that
// leaves fewer than three, the limit is widened once to three times as far.
export function rank(places, { by = 'rating', from = null, withinKm = 5, openNow = false } = {}) {
  let list = places.filter((p) => p.status !== 'CLOSED_PERMANENTLY' && p.status !== 'CLOSED_TEMPORARILY')
    .map((p) => ({ ...p, km: from && p.lat != null ? distanceKm(from, p) : null }));
  if (openNow) { const open = list.filter((p) => p.open_now === true); if (open.length) list = open; }
  if (from) {
    const near = list.filter((p) => p.km != null && p.km <= withinKm);
    list = near.length >= 3 ? near : list.filter((p) => p.km != null && p.km <= withinKm * 3);
  }
  const rated = list.filter((p) => p.rating && p.ratings);
  const average = rated.length ? rated.reduce((s, p) => s + p.rating, 0) / rated.length : 4;
  list = list.map((p) => ({ ...p, score: +weightedRating(p.rating, p.ratings, average).toFixed(3) }));
  const far = (p) => (p.km == null ? Infinity : p.km);
  if (by === 'distance') list.sort((a, b) => far(a) - far(b) || b.score - a.score);
  else list.sort((a, b) => b.score - a.score || far(a) - far(b));
  return list;
}
