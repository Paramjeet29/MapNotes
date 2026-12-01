import { DATA_VERSION, MAPS_BASE } from "./config";

/**
 * region: the World and the continents. state: India's states. place: anything found by online
 * search (a city, a lake, another country's province); its outline lives in the note itself.
 */
export type PlaceType = "region" | "country" | "state" | "district" | "place";

export type Place = {
  id: string;
  name: string;
  type: PlaceType;
  parent: string | null;
  file: string;
  bbox: number[];
  points: number;
  aliases?: string[];
  /** What the place is called where it isn't the type: "Province", "Continent", "World map". */
  kind?: string;
  /** What the thin lines inside it are: "Country lines", "Province lines". */
  innerLabel?: string;
  /** World and continents: the countries named on the page. */
  members?: string[];
  /** The place's file holds the names of the places inside it (countries' provinces). */
  hasNames?: boolean;
  continent?: string;
  /** Date of the map data this place's file was built from; older pages offer "Update outline". */
  version?: string;
};

/** The data version of a place's file. Places without one date from the first data. */
export const placeVersion = (p: Pick<Place, "version"> | undefined) => p?.version ?? DATA_VERSION;

let cache: Promise<Place[]> | null = null;

/** The search list (about 180 KB gzipped, 4,500 places), loaded once and kept. */
export function loadPlaces(): Promise<Place[]> {
  cache ??= fetch(`${MAPS_BASE}/places.json`).then((r) => {
    if (!r.ok) throw new Error(`places.json: ${r.status}`);
    return r.json() as Promise<Place[]>;
  });
  cache.catch(() => (cache = null)); // try again next time, e.g. after coming back online
  return cache;
}

/** Lowercase, no accents, punctuation to spaces: "Côte d'Ivoire" → "cote d ivoire". */
export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Ties go to the World and continents, then India's states, countries, other provinces, districts. */
function rank(p: Place) {
  if (p.type === "region") return 0;
  if (p.type === "state") return p.parent === "India" ? 1 : 3;
  return p.type === "country" ? 2 : p.type === "district" ? 4 : 5;
}

/** One place's searchable forms, worked out once per place. */
type Names = { spaced: string[]; compact: string[] };
const namesCache = new WeakMap<Place, Names>();
function namesOf(p: Place): Names {
  let n = namesCache.get(p);
  if (!n) {
    const spaced = [p.name, ...(p.aliases ?? [])].map(norm).filter(Boolean);
    // "U.S.A." becomes "u s a"; without spaces it matches what people type: "usa".
    n = { spaced, compact: spaced.map((s) => s.replace(/ /g, "")) };
    namesCache.set(p, n);
  }
  return n;
}

/**
 * Best matches first: exact name, then names that start with the text, then a word that
 * does, then anywhere in the name. Ties go by rank().
 */
export function searchPlaces(all: Place[], q: string, limit = 10): Place[] {
  const n = norm(q);
  if (!n) return [];
  const nc = n.replace(/ /g, "");
  const scored: [number, string, Place][] = [];
  for (const p of all) {
    const { spaced, compact } = namesOf(p);
    let s = 99;
    for (let i = 0; i < spaced.length; i++) {
      const name = spaced[i];
      if (name === n || compact[i] === nc) s = Math.min(s, 0);
      else if (name.startsWith(n)) s = Math.min(s, 1);
      else if (name.split(" ").some((w) => w.startsWith(n))) s = Math.min(s, 2);
      else if (name.includes(n) || (nc.length >= 3 && compact[i].includes(nc))) s = Math.min(s, 3);
    }
    if (s < 99) scored.push([s * 10 + rank(p), p.name, p]);
  }
  return scored
    .sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]))
    .slice(0, limit)
    .map((x) => x[2]);
}

export const TYPE_LABEL: Record<PlaceType, string> = {
  region: "Region",
  country: "Country",
  state: "State",
  district: "District",
  place: "Place",
};

/** "State · India", "Province · Pakistan", "District · Rajasthan", "Country", "Continent". */
export function placeSubtitle(p: Pick<Place, "type" | "parent" | "kind">): string {
  const what = p.kind ?? TYPE_LABEL[p.type];
  return p.parent ? `${what} · ${p.parent}` : what;
}

/** What a place is, said as a short phrase: "State in India", "District in Rajasthan", "Country". */
export function placeKind(p: Pick<Place, "type" | "parent" | "kind">): string {
  const what = p.kind ?? TYPE_LABEL[p.type];
  return p.parent ? `${what} in ${p.parent}` : what;
}

/**
 * The places whose names go on this place's page: countries on the World and a continent,
 * states or provinces on a country, districts on an Indian state.
 */
export function labelPlaces(all: Place[], place: Place): Place[] {
  if (place.type === "region") {
    const ids = new Set(place.members ?? []);
    return all.filter((p) => ids.has(p.id));
  }
  if (place.type === "country") return all.filter((p) => p.type === "state" && p.parent === place.name);
  if (place.type === "state") {
    return all.filter((p) => p.type === "district" && p.file.startsWith(`districts/${place.id}/`));
  }
  return [];
}

/** What the thin inner lines are called on this page, or null if it has none. */
export function innerLinesName(place: Pick<Place, "id" | "type" | "innerLabel">): string | null {
  if (place.innerLabel) return place.innerLabel;
  if (place.id === "in") return "State lines";
  if (place.type === "region") return "Country lines";
  if (place.type === "country") return "Province lines";
  if (place.type === "state") return "District lines";
  return null;
}
