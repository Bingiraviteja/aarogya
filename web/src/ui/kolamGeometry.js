// Kolam geometry (direction B). A sikku kolam is one unbroken line looping around a grid of dots (pulli).
// A trochoid traces it: a point on a small circle (rho) turns n-1 times backwards while its centre goes once
// round R. With rho*(n-1) > R the curve throws n loops outward, one around each dot.

/** SVG path string of a closed trochoid centred on 0,0. */
export function kolamPath(R, rho, n, phase = 0, steps = 1100) {
  let d = '';
  for (let k = 0; k <= steps; k++) {
    const t = (2 * Math.PI * k) / steps;
    const x = R * Math.cos(t + phase) + rho * Math.cos(-(n - 1) * t + phase);
    const y = R * Math.sin(t + phase) + rho * Math.sin(-(n - 1) * t + phase);
    d += (k ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
  }
  return d + 'Z';
}

/** n points evenly spaced on a circle of radius r: [x, y, angle][] */
export const ring = (n, r, offset = 0) =>
  Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n + offset;
    return [r * Math.cos(a), r * Math.sin(a), a];
  });

/** Teardrop petal pointing outward at angle a, between radius r0 and r1. */
export function petalPath(a, r0 = 106, r1 = 125, w = 7) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const T = (x, y) => `${(x * c - y * s).toFixed(2)} ${(x * s + y * c).toFixed(2)}`;
  const m = r0 + (r1 - r0) * 0.3;
  const n = r0 + (r1 - r0) * 0.75;
  return `M${T(r0, 0)}C${T(m, -w)} ${T(n, -w * 0.7)} ${T(r1, 0)}C${T(n, w * 0.7)} ${T(m, w)} ${T(r0, 0)}Z`;
}

// The voice kolam (viewBox -130..130): inner 8-loop line, outer 16-loop line, three rings of dots, 16 petals.
export const VOICE = {
  inner: kolamPath(38, 25, 8),
  outer: kolamPath(88, 13, 16, Math.PI / 16),
  dotsIn: ring(8, 52),
  dotsMid: ring(8, 64, Math.PI / 8),
  dotsOut: ring(16, 95, Math.PI / 16),
  petals: ring(16, 0).map(([, , a]) => a),
};
