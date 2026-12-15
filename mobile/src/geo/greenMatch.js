// Matching OpenStreetMap greens to holes when the map has greens but no hole lines (no
// golf=hole), so nothing says which green belongs to which hole. Pure; no React.
// A green is { id, center: [lat,lng], polygon: [[lat,lng], ...] } (course-detail's unassigned_greens).

import { distancePointToPolyline, haversineMeters, pointInPolygon } from './distance';

const isPoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const ring = (g) => (Array.isArray(g.polygon) ? g.polygon.filter(isPoint) : []);

/** Metres from p to the green's outline (0 inside it), or Infinity for an unusable outline. */
function distanceToGreen(p, g) {
  const pts = ring(g);
  if (pts.length < 3) return Infinity;
  if (pointInPolygon(p, pts)) return 0;
  return distancePointToPolyline(p, [...pts, pts[0]]);
}

/** The green a map tap landed on: inside it, or the nearest within maxM of its edge. Else null. */
export function greenAtPoint(point, greens, maxM = 15) {
  if (!isPoint(point)) return null;
  let best = null;
  let bestD = Infinity;
  for (const g of greens || []) {
    const d = distanceToGreen(point, g);
    if (d <= maxM && d < bestD) {
      best = g;
      bestD = d;
    }
  }
  return best;
}

const YD = 0.9144;

/**
 * The green the golfer is most likely playing to: the nearest one, within maxYds, that no other
 * hole already uses (a used green's centre is within takenM of the candidate's). A guess: the
 * app shows it as "picked from the map" for the golfer to confirm.
 */
export function suggestGreen(golfer, greens, taken, { maxYds = 650, takenM = 15 } = {}) {
  if (!isPoint(golfer)) return null;
  const used = (taken || []).filter(isPoint);
  let best = null;
  let bestD = maxYds * YD;
  for (const g of greens || []) {
    if (!isPoint(g?.center)) continue;
    if (used.some((t) => haversineMeters(t, g.center) <= takenM)) continue;
    const d = haversineMeters(golfer, g.center);
    if (d <= bestD) {
      best = g;
      bestD = d;
    }
  }
  return best;
}
