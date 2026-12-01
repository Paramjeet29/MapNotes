// Shapes that come from online search (OpenStreetMap data through Geoapify): made light enough
// to draw on an iPad, and fitted to India's official boundary. Done here on the device, not in
// the Worker, so a big region's outline costs no server CPU. Loaded only when an online place is
// opened (the clipping library is the heavy part). Pure functions, so they're tested.
import { difference, intersection } from "polyclip-ts";
import type { PlaceFile } from "./geojson";
import { whereText } from "./onlineData";

export type Pos = [number, number];
export type Ring = Pos[];
export type Poly = Ring[]; // outer ring, then holes
export type Geometry = { type: string; coordinates: unknown };

/** Same budget as the built-in map files: smooth in Excalidraw on an iPad. */
export const POINT_BUDGET = 5000;

export function polygonsOf(g: Geometry | null | undefined): Poly[] {
  if (!g) return [];
  if (g.type === "Polygon") return [g.coordinates as Poly];
  if (g.type === "MultiPolygon") return g.coordinates as Poly[];
  return [];
}

export const countPoints = (polys: Poly[]) => polys.reduce((n, p) => n + p.reduce((m, r) => m + r.length, 0), 0);

function ringArea(r: Ring) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(a / 2);
}
export const polysArea = (polys: Poly[]) =>
  polys.reduce((s, p) => s + ringArea(p[0]) - p.slice(1).reduce((h, r) => h + ringArea(r), 0), 0);

export function bboxOf(polys: Poly[]): [number, number, number, number] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of polys)
    for (const [x, y] of p[0]) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  return [x0, y0, x1, y1];
}

/** Douglas-Peucker on one ring: drops points closer than tol to the line between kept ones. */
function simplifyRing(ring: Ring, tol: number): Ring {
  if (ring.length <= 4) return ring;
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  const stack: [number, number][] = [[0, ring.length - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = ring[a];
    const [bx, by] = ring[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let far = -1;
    let farD = t2;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = ring[i];
      let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = ax + t * dx - px;
      const ey = ay + t * dy - py;
      const d = ex * ex + ey * ey;
      if (d > farD) {
        farD = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return ring.filter((_, i) => keep[i]);
}

/**
 * The most detail that fits the point budget. Pieces too small to see at the place's own
 * size are dropped first (a city's harbour islets), then lines are smoothed a little more
 * each round. Rounded to about a metre.
 */
export function simplify(polys: Poly[], budget = POINT_BUDGET): Poly[] {
  const [x0, y0, x1, y1] = bboxOf(polys);
  const span = Math.max(x1 - x0, y1 - y0) || 1;
  const minArea = (span / 1000) ** 2; // smaller than a pixel on a 1000-wide page
  const round = (r: Ring): Ring => r.map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
  const big = polys
    .map((p) => p.filter((r, i) => i === 0 || ringArea(r) > minArea))
    .filter((p) => ringArea(p[0]) > minArea);
  let tol = span / 20000;
  for (let i = 0; i < 20; i++, tol *= 1.6) {
    const out: Poly[] = [];
    for (const p of big) {
      const outer = round(simplifyRing(p[0], tol));
      if (outer.length < 4) continue; // the whole piece goes, holes and all
      out.push([outer, ...p.slice(1).map((r) => round(simplifyRing(r, tol))).filter((r) => r.length >= 4)]);
    }
    if (countPoints(out) <= budget || i === 19) return out;
  }
  return big;
}

function inRing([x, y]: Pos, r: Ring) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i];
    const [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True when the point is inside any of the polygons (and not in a hole). */
export function pointIn(p: Pos, polys: Poly[]) {
  return polys.some((poly) => inRing(p, poly[0]) && !poly.slice(1).some((h) => inRing(p, h)));
}

const overlaps = (a: number[], b: number[]) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/**
 * Fits an online outline to India's official boundary, which OpenStreetMap doesn't follow.
 * A place OpenStreetMap puts in India keeps only what's inside India's boundary; a place it
 * puts in another country loses whatever is inside it (Gilgit-Baltistan, Aksai Chin).
 * Returns null when nothing is left: the place is inside India, and the app shows it as a pin
 * on India's own map instead.
 */
export function fitToIndia(polys: Poly[], india: Poly[], countryCode: string | undefined): Poly[] | null {
  if (!polys.length) return null;
  if (!overlaps(bboxOf(polys), bboxOf(india))) return polys;
  const cut = (countryCode === "in" ? intersection : difference)(polys as never, india as never) as Poly[];
  // The two maps' border lines don't quite match, so cutting leaves slivers along them; pieces
  // much smaller than the place's own pieces were never islands, so they go.
  const biggest = Math.max(0, ...polys.map((p) => polysArea([p])));
  const out = cut.filter((p) => polysArea([p]) > biggest * 0.002);
  return out.length && polysArea(out) > polysArea(polys) * 0.001 ? out : null;
}

export type OnlineOutline = {
  name: string;
  context: string;
  point: [number, number] | null;
  /** Null for places with no outline, or inside India's boundary: those become a pin. */
  outline: PlaceFile | null;
};

type Details = {
  features?: { properties?: Record<string, unknown>; geometry?: Geometry | null }[];
};

/** India's official outline from its built-in map file. */
export const indiaPolygons = (fc: PlaceFile): Poly[] =>
  fc.features.filter((f) => f.properties?.role === "outline").flatMap((f) => polygonsOf(f.geometry as Geometry));

/**
 * Geoapify's place details → what the app draws: a light outline fitted to India's boundary,
 * or just the point when there's no outline (or it's a monument, better as a pin).
 */
export function outlineFromDetails(raw: Details | null, india: Poly[]): OnlineOutline | null {
  const f = raw?.features?.find((x) => x.properties?.feature_type === "details") ?? raw?.features?.[0];
  if (!f?.geometry) return null;
  const p = f.properties ?? {};
  const cc = p.country_code as string | undefined;
  const lon = Number(p.lon);
  const lat = Number(p.lat);
  const point: [number, number] | null =
    Number.isFinite(lon) && Number.isFinite(lat) ? [lon, lat]
    : f.geometry.type === "Point" ? (f.geometry.coordinates as [number, number])
    : null;
  const pinOnly =
    p.result_type === "amenity" || (p.categories as string[] | undefined)?.some((x) => x.startsWith("building"));
  const polys = pinOnly ? [] : polygonsOf(f.geometry);
  const fitted = polys.length ? fitToIndia(simplify(polys), india, cc) : null;
  const name = String(p.name ?? p.address_line1 ?? "Place");
  return {
    name,
    context: whereText(String(p.address_line2 ?? p.country ?? ""), point ? pointIn(point, india) : false, cc),
    point,
    outline: fitted
      ? {
          type: "FeatureCollection",
          features: [
            { type: "Feature", properties: { role: "outline", name }, geometry: { type: "MultiPolygon", coordinates: fitted } },
          ],
        }
      : null,
  };
}
