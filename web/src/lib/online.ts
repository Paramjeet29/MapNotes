// Online place search through our Worker (/api/places), for places the built-in map files
// don't have: cities, lakes, parks, monuments, other countries' provinces. The Worker passes
// Geoapify's answers through; the sorting, simplifying and border-fitting happen here.
import { containsPoint, type PlaceFile } from "./geojson";
import { searchResultsFrom, type OnlinePlace } from "./onlineData";
import type { OnlineOutline } from "./onlineGeo";
import { fetchPlaceFile } from "./placeFile";

export type { OnlinePlace, OnlineOutline };

/** Why online search isn't giving results, in words for the person searching. */
export class OnlineError extends Error {}

let notSetUp = false;
/** False once the server has said it has no search key, so we stop asking. */
export const onlineSearchAvailable = () => !notSetUp;

async function call<T>(path: string, signal?: AbortSignal): Promise<T> {
  if (!navigator.onLine) throw new OnlineError("More places need an internet connection.");
  const res = await fetch(`/api/places${path}`, { signal, credentials: "same-origin" });
  if (res.status === 503) {
    notSetUp = true;
    throw new OnlineError("Searching for more places isn't set up yet.");
  }
  if (res.status === 429) throw new OnlineError("Searching too fast. Wait a moment and try again.");
  if (res.status === 404) throw new OnlineError("That place couldn't be found any more. Try another result.");
  if (!res.ok) throw new OnlineError("The place search didn't answer. Try again in a moment.");
  return res.json() as Promise<T>;
}

// India's official outline, for telling which places are in India and fitting outlines to it.
// The built-in file, cached after the first time like any map.
let india: Promise<PlaceFile> | null = null;
function indiaFile() {
  india ??= fetchPlaceFile("countries/in.geojson");
  india.catch(() => (india = null));
  return india;
}

export async function searchOnline(q: string, signal?: AbortSignal): Promise<OnlinePlace[]> {
  const [raw, fc] = await Promise.all([
    call<{ results?: Record<string, unknown>[] }>(`/search?q=${encodeURIComponent(q)}`, signal),
    indiaFile().catch(() => null),
  ]);
  return searchResultsFrom(raw, (lon, lat) => !!fc && containsPoint(fc, lon, lat));
}

export async function onlineOutline(id: string): Promise<OnlineOutline> {
  const [raw, geo, fc] = await Promise.all([
    call<unknown>(`/outline/${encodeURIComponent(id)}`),
    import("./onlineGeo"),
    // Without India's outline the borders can't be checked, so nothing is shown.
    indiaFile().catch(() => {
      throw new OnlineError("The map of India didn't load. Check your connection and try again.");
    }),
  ]);
  const out = geo.outlineFromDetails(raw as never, geo.indiaPolygons(fc));
  if (!out) throw new OnlineError("That place has no map to show. Try another result.");
  return out;
}
