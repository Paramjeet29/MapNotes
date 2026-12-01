// Which built-in place a point is in: an Indian district, else an Indian state, else a country.
// Used to put a pin for a city or mountain on the map it belongs to.
import { containsPoint } from "./geojson";
import { fetchPlaceFile } from "./placeFile";
import type { Place } from "./places";

const ORDER: Place["type"][] = ["district", "state", "country"];

const boxArea = (p: Place) => (p.bbox[2] - p.bbox[0]) * (p.bbox[3] - p.bbox[1]);

const inBox = (p: Place, lon: number, lat: number) =>
  p.bbox.length === 4 && lon >= p.bbox[0] && lon <= p.bbox[2] && lat >= p.bbox[1] && lat <= p.bbox[3];

/** "Kyoto Prefecture, Japan" names Japan; so does just "Japan". */
const names = (where: string, country: string) => where === country || where.endsWith(`, ${country}`);

/**
 * The smallest built-in place holding the point, or null (in the sea, or offline).
 * where: the search result's "where it is" text. A point right on a border (Everest) can fall
 * just outside the named country's simplified outline, so a country named there wins when the
 * point is inside its map area. (India's own districts and states are checked first, exactly.)
 */
export async function placeAt(all: Place[], lon: number, lat: number, where = ""): Promise<Place | null> {
  for (const type of ORDER) {
    if (type === "country") {
      const named = all.find(
        (p) => p.type === "country" && p.id !== "in" && inBox(p, lon, lat) && names(where, p.name),
      );
      if (named) return named;
    }
    // Smallest first, so a point inside a small country's map area is tried there first.
    const candidates = all
      .filter((p) => p.type === type && inBox(p, lon, lat))
      .sort((a, b) => boxArea(a) - boxArea(b));
    for (const p of candidates) {
      const fc = await fetchPlaceFile(p.file).catch(() => null);
      if (fc && containsPoint(fc, lon, lat)) return p;
    }
  }
  return null;
}
