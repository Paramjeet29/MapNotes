// A flat projection fitted to one place: Mercator for countries, states and districts, and
// Equal Earth for the World and the continents.
//
// The guide suggested d3-geo, but d3 works on the sphere: it reads ring winding order to
// decide which side of a ring is "inside", and it wraps longitudes at ±180°. Russia, the
// USA, New Zealand and Antarctica cross that line, so their far-east or far-west pieces
// would land on the wrong side of the page. Flat math with one shift avoids both problems,
// and it's small enough to test.
//
// Mercator keeps shapes true, which suits one country, but on a world map it makes Greenland
// as big as Africa and Antarctica endless. Equal Earth keeps sizes true and looks like an atlas.

export type Projection = {
  /** Add 360° to longitudes west of the cut (0° unless set), for places that cross 180°. */
  shift: boolean;
  k: number;
  tx: number;
  ty: number;
  /** Absent on every page saved before the World pages existed: those are Mercator. */
  kind?: "equalEarth";
  /** Where the map is cut when shifted (a longitude in the biggest empty stretch). */
  cut?: number;
  /** Equal Earth's central meridian, so the region sits upright in the middle. */
  lon0?: number;
};

export type ProjectionKind = "mercator" | "equalEarth";

/** Mercator stretches to infinity at the poles; Antarctica is cut off here. */
const MAX_LAT = 85;
const RAD = Math.PI / 180;

export type LonLat = readonly [number, number] | readonly number[];

/** True when a place spans more than half the world, i.e. it wraps around 180°. */
export function crossesAntimeridian(bbox: readonly number[]): boolean {
  return bbox[2] - bbox[0] > 180;
}

// Equal Earth (Šavrič, Patterson and Jenny, 2018).
const A1 = 1.340264;
const A2 = -0.081106;
const A3 = 0.000893;
const A4 = 0.003796;
const M = Math.sqrt(3) / 2;

function equalEarth(lambda: number, phi: number): [number, number] {
  const t = Math.asin(M * Math.sin(phi));
  const t2 = t * t;
  const t6 = t2 * t2 * t2;
  const x = (lambda * Math.cos(t)) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)));
  const y = t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2));
  return [x, -y]; // y grows downwards on screen
}

type Raw = Pick<Projection, "shift" | "kind" | "cut" | "lon0">;

function raw(lon: number, lat: number, p: Raw): [number, number] {
  const l = p.shift && lon < (p.cut ?? 0) ? lon + 360 : lon;
  if (p.kind === "equalEarth") return equalEarth((l - (p.lon0 ?? 0)) * RAD, lat * RAD);
  const phi = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * RAD;
  // y grows downwards on screen, so north is negated.
  return [l * RAD, -Math.log(Math.tan(Math.PI / 4 + phi / 2))];
}

/**
 * Where to cut a region that crosses 180°: the middle of the widest stretch of longitude with
 * nothing in it. Null if that stretch already holds the 180° line (or the region circles the world).
 */
export function findCut(coords: Iterable<LonLat>): number | null {
  const seen = new Uint8Array(360);
  for (const c of coords) seen[Math.min(359, Math.max(0, Math.floor(c[0] + 180)))] = 1;
  let best = { len: 0, start: 0 };
  for (let start = 0; start < 360; start++) {
    if (seen[start] || !seen[(start + 359) % 360]) continue; // runs begin after a filled degree
    let len = 0;
    while (len < 360 && !seen[(start + len) % 360]) len++;
    if (len > best.len) best = { len, start };
  }
  if (best.len < 10) return null; // no real gap: a whole-world map stays as it is
  const end = best.start + best.len; // in degree slots from -180
  if (end > 360 || best.start === 0) return null; // the gap holds 180° already
  return best.start + best.len / 2 - 180;
}

/** Fits every coordinate into a size × size square, centred, keeping the shape. */
export function fitProjection(
  coords: Iterable<LonLat>,
  size = 1000,
  opts: { kind?: ProjectionKind; wrap?: boolean } = {},
): Projection {
  const all = Array.from(coords);
  let base: Raw;
  if (opts.kind === "equalEarth") {
    const cut = opts.wrap === false ? null : findCut(all);
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of all) {
      const l = cut !== null && c[0] < cut ? c[0] + 360 : c[0];
      lo = Math.min(lo, l);
      hi = Math.max(hi, l);
    }
    base = {
      shift: cut !== null,
      kind: "equalEarth",
      ...(cut !== null ? { cut: Math.round(cut * 100) / 100 } : {}),
      lon0: opts.wrap === false ? 0 : Math.round(((lo + hi) / 2) * 100) / 100,
    };
  } else {
    // Mercator, exactly as before, so pages saved earlier keep lining up.
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const c of all) {
      minLon = Math.min(minLon, c[0]);
      maxLon = Math.max(maxLon, c[0]);
    }
    base = { shift: crossesAntimeridian([minLon, 0, maxLon, 0]) };
  }

  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of all) {
    const [x, y] = raw(c[0], c[1], base);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const w = x1 - x0 || 1e-9;
  const h = y1 - y0 || 1e-9;
  const k = size / Math.max(w, h);
  return {
    ...base,
    k,
    tx: (size - w * k) / 2 - x0 * k,
    ty: (size - h * k) / 2 - y0 * k,
  };
}

/** Longitude/latitude → page coordinates, rounded to 0.01 so saved pages stay small. */
export function project(p: Projection, lon: number, lat: number): [number, number] {
  const [x, y] = raw(lon, lat, p);
  return [Math.round((x * p.k + p.tx) * 100) / 100, Math.round((y * p.k + p.ty) * 100) / 100];
}
