// A plain Mercator projection fitted to one place.
//
// The guide suggested d3-geo, but d3 works on the sphere: it reads ring winding order to
// decide which side of a ring is "inside", and it wraps longitudes at ±180°. Russia, the
// USA, New Zealand and Antarctica cross that line, so their far-east or far-west pieces
// would land on the wrong side of the page. Flat math with one shift avoids both problems,
// and it's small enough to test.

export type Projection = {
  /** Add 360° to western longitudes, for places that cross the 180° line. */
  shift: boolean;
  k: number;
  tx: number;
  ty: number;
};

/** Mercator stretches to infinity at the poles; Antarctica is cut off here. */
const MAX_LAT = 85;
const RAD = Math.PI / 180;

export type LonLat = readonly [number, number] | readonly number[];

/** True when a place spans more than half the world, i.e. it wraps around 180°. */
export function crossesAntimeridian(bbox: readonly number[]): boolean {
  return bbox[2] - bbox[0] > 180;
}

function raw(lon: number, lat: number, shift: boolean): [number, number] {
  const l = shift && lon < 0 ? lon + 360 : lon;
  const phi = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * RAD;
  // y grows downwards on screen, so north is negated.
  return [l * RAD, -Math.log(Math.tan(Math.PI / 4 + phi / 2))];
}

/** Fits every coordinate into a size × size square, centred, keeping the shape. */
export function fitProjection(coords: Iterable<LonLat>, size = 1000): Projection {
  const all = Array.from(coords);
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const c of all) {
    minLon = Math.min(minLon, c[0]);
    maxLon = Math.max(maxLon, c[0]);
  }
  const shift = crossesAntimeridian([minLon, 0, maxLon, 0]);

  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of all) {
    const [x, y] = raw(c[0], c[1], shift);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const w = x1 - x0 || 1e-9;
  const h = y1 - y0 || 1e-9;
  const k = size / Math.max(w, h);
  return {
    shift,
    k,
    tx: (size - w * k) / 2 - x0 * k,
    ty: (size - h * k) / 2 - y0 * k,
  };
}

/** Longitude/latitude → page coordinates, rounded to 0.01 so saved pages stay small. */
export function project(p: Projection, lon: number, lat: number): [number, number] {
  const [x, y] = raw(lon, lat, p.shift);
  return [Math.round((x * p.k + p.tx) * 100) / 100, Math.round((y * p.k + p.ty) * 100) / 100];
}
