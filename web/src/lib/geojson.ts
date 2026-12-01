// Reading the outline files. Pure functions only (no Excalidraw), so they are easy to test.
import { fitProjection, project, type Projection } from "./projection";

type Position = number[];
type Geometry =
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] }
  | { type: "LineString"; coordinates: Position[] }
  | { type: "MultiLineString"; coordinates: Position[][] }
  | { type: string; coordinates: unknown };

export type FeatureRole = "outline" | "inner";

export type PlaceFile = {
  type: "FeatureCollection";
  features: { type: "Feature"; properties: { role?: string; name?: string }; geometry: Geometry | null }[];
};

export type Ring = {
  role: FeatureRole;
  /** A closed ring (a polygon edge) rather than an open line. */
  closed: boolean;
  /** A hole inside a polygon (e.g. an enclave), drawn without the place's fill. */
  hole: boolean;
  /** Page coordinates. */
  pts: [number, number][];
};

export const SIZE = 1000; // the outline fills a 1000 × 1000 area of the canvas

function* positions(fc: PlaceFile): Generator<Position> {
  for (const f of fc.features) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === "Polygon" || g.type === "MultiLineString") {
      for (const r of g.coordinates as Position[][]) yield* r;
    } else if (g.type === "MultiPolygon") {
      for (const poly of g.coordinates as Position[][][]) for (const r of poly) yield* r;
    } else if (g.type === "LineString") {
      yield* g.coordinates as Position[];
    }
  }
}

export function projectionFor(fc: PlaceFile): Projection {
  return fitProjection(positions(fc), SIZE);
}

/** Every ring and line of a place file, projected, ready to become line elements. */
export function ringsFrom(fc: PlaceFile, proj: Projection): Ring[] {
  const rings: Ring[] = [];
  const toPts = (line: Position[]) => {
    const pts: [number, number][] = [];
    for (const c of line) {
      const p = project(proj, c[0], c[1]);
      const last = pts[pts.length - 1];
      // Points that land on the same spot after rounding only add weight.
      if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p);
    }
    return pts;
  };

  for (const f of fc.features) {
    const g = f.geometry;
    if (!g) continue;
    const role: FeatureRole = f.properties?.role === "inner" ? "inner" : "outline";
    const polys =
      g.type === "Polygon" ? [g.coordinates as Position[][]]
      : g.type === "MultiPolygon" ? (g.coordinates as Position[][][])
      : [];
    const lines =
      g.type === "LineString" ? [g.coordinates as Position[]]
      : g.type === "MultiLineString" ? (g.coordinates as Position[][])
      : [];
    for (const poly of polys) {
      poly.forEach((r, i) => rings.push({ role, closed: true, hole: i > 0, pts: toPts(r) }));
    }
    for (const l of lines) rings.push({ role, closed: false, hole: false, pts: toPts(l) });
  }
  // Excalidraw needs two points for a line; a closed ring needs at least a triangle.
  return rings.filter((r) => (r.closed ? r.pts.length >= 4 : r.pts.length >= 2));
}

/** Twice the signed area of a ring (shoelace); used to find a place's biggest piece. */
export function ringArea(pts: readonly (readonly number[])[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  }
  return Math.abs(a / 2);
}

/** The outline polygon with the largest area, as projected rings (outer first, then holes). */
export function largestPolygon(fc: PlaceFile, proj: Projection): [number, number][][] | null {
  let best: [number, number][][] | null = null;
  let bestArea = 0;
  for (const f of fc.features) {
    const g = f.geometry;
    if (!g || f.properties?.role === "inner") continue;
    const polys =
      g.type === "Polygon" ? [g.coordinates as Position[][]]
      : g.type === "MultiPolygon" ? (g.coordinates as Position[][][])
      : [];
    for (const poly of polys) {
      const rings = poly.map((r) => r.map((c) => project(proj, c[0], c[1])));
      const area = ringArea(rings[0]);
      if (area > bestArea) {
        bestArea = area;
        best = rings;
      }
    }
  }
  return best;
}
