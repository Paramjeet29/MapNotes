// A place picked for a page: one of the built-in places, or one found online. Resolving it
// gives either an outline to draw or, for a single spot (a peak, a monument), a pin.
import type { PlaceFile } from "./geojson";
import type { Pin } from "./geo";
import { onlineOutline, type OnlinePlace } from "./online";
import { fetchPlaceFile } from "./placeFile";
import type { Place, PlaceType } from "./places";

export type PlaceChoice = { kind: "built-in"; place: Place } | { kind: "online"; place: OnlinePlace };

/** The id a note uses for the place: the built-in id, or the online place's key. */
export const choiceId = (c: PlaceChoice) => (c.kind === "built-in" ? c.place.id : c.place.key);

/** "India + Pakistan": what a page with these places is called. */
export const joinNames = (names: string[]) => names.join(" + ");

export type Resolved =
  | {
      kind: "outline";
      placeId: string;
      name: string;
      type: PlaceType;
      fc: PlaceFile;
      /** The World or a continent's id (an atlas page), else null. */
      region: string | null;
      /** Built-in places only: their file, so a page can be drawn again from it. */
      file?: string;
    }
  | { kind: "pin"; pin: Pin; where: string };

export async function resolveChoice(c: PlaceChoice): Promise<Resolved> {
  if (c.kind === "built-in") {
    const p = c.place;
    return {
      kind: "outline",
      placeId: p.id,
      name: p.name,
      type: p.type,
      fc: await fetchPlaceFile(p.file),
      region: p.type === "region" ? p.id : null,
      file: p.file,
    };
  }
  const p = c.place;
  const got = await onlineOutline(p.id);
  if (got.outline) {
    // The search result's name is in English; the details often carry the local one.
    return { kind: "outline", placeId: p.key, name: p.name, type: "place", fc: got.outline, region: null };
  }
  const [lon, lat] = got.point ?? [p.lon, p.lat];
  return { kind: "pin", pin: { name: p.name, lon, lat }, where: p.context };
}
