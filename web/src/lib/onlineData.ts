// Turning Geoapify's raw search answer (passed through by the Worker untouched) into the
// places the app shows. Pure and light, so the home screen can use it and it's easy to test.

export type OnlinePlace = {
  /** Geoapify's id, for asking for the outline. */
  id: string;
  /** Short id for notes on this place ("x-" + 32 hex), safe in URLs and the notes API. */
  key: string;
  name: string;
  /** Where it is: "North Holland, Netherlands". */
  context: string;
  kind: string;
  lon: number;
  lat: number;
};

/** What a result's type is called in the app. Streets, buildings, postcodes and countries aren't listed. */
export const KIND: Record<string, string> = {
  state: "State or province",
  county: "District",
  district: "District",
  city: "City",
  suburb: "Area",
  locality: "Locality",
  amenity: "Place",
};

const PLACE_REF = /^[A-Za-z0-9]{8,400}$/;

/**
 * A short, stable key for a Geoapify id: 128 bits from four FNV-1a hashes with different seeds.
 * (Not crypto.subtle: it's missing on plain http, such as an iPad testing over the home network.)
 */
export function placeKey(id: string): string {
  let out = "x-";
  for (const seed of [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]) {
    let h = seed >>> 0;
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    out += h.toString(16).padStart(8, "0");
  }
  return out;
}

/**
 * The text that says where a place is. OpenStreetMap doesn't draw India's borders as India
 * does, so a place inside India's official boundary that it puts in another country says India.
 */
export function whereText(context: string, insideIndia: boolean, countryCode?: string) {
  return insideIndia && countryCode !== "in" ? "India" : context;
}

type RawResult = Record<string, unknown>;

/** Geoapify's autocomplete answer → places to list (at most 8, no repeats). */
export function searchResultsFrom(
  raw: { results?: RawResult[] } | null,
  insideIndia: (lon: number, lat: number) => boolean,
): OnlinePlace[] {
  const out: OnlinePlace[] = [];
  const seen = new Set<string>();
  for (const r of raw?.results ?? []) {
    const kind = KIND[r.result_type as string];
    const id = r.place_id as string;
    const lon = Number(r.lon);
    const lat = Number(r.lat);
    if (!kind || typeof id !== "string" || !PLACE_REF.test(id) || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const name = String(r.name ?? r.address_line1 ?? "").trim();
    if (!name) continue;
    const context = whereText(String(r.address_line2 ?? r.country ?? ""), insideIndia(lon, lat), r.country_code as string);
    const dedupe = `${name}|${context}|${kind}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    out.push({ id, key: placeKey(id), name, context, kind, lon, lat });
    if (out.length === 8) break;
  }
  return out;
}
