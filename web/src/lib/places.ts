import { MAPS_BASE } from "./config";

export type PlaceType = "country" | "state" | "district";

export type Place = {
  id: string;
  name: string;
  type: PlaceType;
  parent: string | null;
  file: string;
  bbox: number[];
  points: number;
  aliases?: string[];
};

let cache: Promise<Place[]> | null = null;

/** The search list (about 43 KB gzipped), loaded once and kept. */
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

const typeRank: Record<PlaceType, number> = { state: 0, country: 1, district: 2 };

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
 * does, then anywhere in the name. Ties go to states, then countries, then districts.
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
    if (s < 99) scored.push([s * 10 + typeRank[p.type], p.name, p]);
  }
  return scored
    .sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]))
    .slice(0, limit)
    .map((x) => x[2]);
}

export const TYPE_LABEL: Record<PlaceType, string> = {
  country: "Country",
  state: "State",
  district: "District",
};

/** "State · India", "District · Rajasthan", "Country". */
export function placeSubtitle(p: Pick<Place, "type" | "parent">): string {
  return p.parent ? `${TYPE_LABEL[p.type]} · ${p.parent}` : TYPE_LABEL[p.type];
}

/** The places whose names go on this place's page as labels: states of India, districts of a state. */
export function labelPlaces(all: Place[], place: Place): Place[] {
  if (place.id === "in") return all.filter((p) => p.type === "state");
  if (place.type === "state") {
    return all.filter((p) => p.type === "district" && p.file.startsWith(`districts/${place.id}/`));
  }
  return [];
}

/** What the thin inner lines are called on this page, or null if it has none. */
export function innerLinesName(place: Pick<Place, "id" | "type">): string | null {
  if (place.id === "in") return "State lines";
  if (place.type === "state") return "District lines";
  return null;
}
