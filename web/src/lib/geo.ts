// GeoJSON → Excalidraw elements. Every outline stays a vector line end to end.
import { convertToExcalidrawElements, FONT_FAMILY } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import polylabel from "polylabel";
import { fetchPlaceFile } from "./placeFile";
import {
  labelSize,
  labelSpots,
  largestPolygon,
  projectionFor,
  ringArea,
  ringsFrom,
  SIZE,
  type LabelSpot,
  type PlaceFile,
  type Ring,
} from "./geojson";
import { VISIBLE_OPACITY, type MapData } from "./mapElements";
import type { Place } from "./places";
import { project, type Projection } from "./projection";

const COLORS = {
  outline: "#1e1e1e",
  inner: "#8a96a3",
  fill: "#eef4ff",
  hole: "#ffffff",
  label: "#3b4652",
  pin: "#c2410c", // marked places stand out from the grey map
};

export { fetchPlaceFile };

function lineSkeleton(r: Ring) {
  const [x0, y0] = r.pts[0];
  const outline = r.role === "outline";
  return {
    type: "line" as const,
    x: x0,
    y: y0,
    points: r.pts.map(([x, y]) => [x - x0, y - y0] as [number, number]),
    strokeColor: outline ? COLORS.outline : COLORS.inner,
    strokeWidth: outline ? 2 : 1,
    // Excalidraw fills a line whose ends meet; holes (enclaves) are filled white.
    backgroundColor: outline && r.closed ? (r.hole ? COLORS.hole : COLORS.fill) : "transparent",
    fillStyle: "solid" as const,
    roughness: 0, // clean lines; Excalidraw's default sketchy style makes borders wobble
    roundness: null,
    opacity: VISIBLE_OPACITY[r.role],
  };
}

/** The locked outline (and inner lines) for a place, plus the projection used. */
export async function outlineElements(place: Pick<Place, "id" | "file" | "type">) {
  return outlineFromFile(place.id, await fetchPlaceFile(place.file), place.type === "region" ? place.id : null);
}

/**
 * The same, from a file already in hand (an online place's outline travels in its note).
 * region: the World or a continent's id; they look like an atlas page, and the World is
 * never cut at 180°.
 */
export function outlineFromFile(placeId: string, fc: PlaceFile, region: string | null = null) {
  return outlineFromParts([{ placeId, fc, region }]);
}

export type DrawPart = { placeId: string; fc: PlaceFile; region?: string | null };

/**
 * Several places drawn together on one page (India + Pakistan), at one scale so they sit
 * where they really are against each other. With proj given (adding a place to a page that
 * has notes), that page's scale is used and nothing already there moves; otherwise the scale
 * is fitted to all of them. A page with the World or a continent on it is an atlas page.
 */
export function outlineFromParts(parts: DrawPart[], proj?: Projection) {
  if (!proj) {
    const all: PlaceFile = { type: "FeatureCollection", features: parts.flatMap((p) => p.fc.features) };
    const region = parts.find((p) => p.region)?.region;
    proj = projectionFor(all, region ? { kind: "equalEarth", wrap: !parts.some((p) => p.region === "world") } : undefined);
  }
  const elements: ExcalidrawElement[] = [];
  for (const part of parts) {
    const rings = ringsFrom(part.fc, proj);
    const els = convertToExcalidrawElements(rings.map(lineSkeleton) as never);
    // One element per ring, same order. The page's scale is kept on its very first one.
    for (let i = 0; i < els.length; i++) {
      elements.push({
        ...els[i],
        locked: true, // can't be moved or erased while writing
        customData: {
          mapRole: rings[i].role,
          placeId: part.placeId,
          ...(elements.length === 0 ? { proj } : {}),
        } satisfies MapData,
      } as ExcalidrawElement);
    }
  }
  return { elements, proj };
}

export type Pin = { name: string; lon: number; lat: number };

/**
 * A marked place: a dot and its name, grouped so they move together. They're the writer's
 * own marks, not map parts, so they can be moved or erased like any note.
 * Pins further than `margin` past the page's square come back in `outside`: half a page by
 * default (Lahore next to a Rajasthan page is fine, Amsterdam isn't). Adding a place passes
 * Infinity, since the page grows to hold it.
 */
export function pinElements(proj: Projection, pins: Pin[], margin = SIZE / 2) {
  const skeletons: unknown[] = [];
  const outside: Pin[] = [];
  for (const pin of pins) {
    const [x, y] = project(proj, pin.lon, pin.lat);
    if (x < -margin || y < -margin || x > SIZE + margin || y > SIZE + margin) {
      outside.push(pin);
      continue;
    }
    const group = [`pin-${Math.random().toString(36).slice(2, 10)}`];
    skeletons.push(
      {
        type: "ellipse",
        x: x - 5,
        y: y - 5,
        width: 10,
        height: 10,
        strokeColor: COLORS.pin,
        backgroundColor: COLORS.pin,
        fillStyle: "solid",
        strokeWidth: 1,
        roughness: 0,
        groupIds: group,
      },
      {
        type: "text",
        x: x + 9,
        y: y - 10,
        text: pin.name,
        fontSize: 16,
        fontFamily: FONT_FAMILY.Helvetica,
        strokeColor: COLORS.pin,
        roughness: 0,
        groupIds: group,
      },
    );
  }
  return { elements: convertToExcalidrawElements(skeletons as never) as ExcalidrawElement[], outside };
}

/**
 * The names on a place's page, as locked text. The World, continents and countries carry their
 * name spots in their own file. India and its states don't, so each state's or district's file
 * is fetched and its name goes at the point deepest inside its largest piece.
 * missing: how many of those files didn't load.
 */
export async function labelElements(
  pageId: string,
  proj: Projection,
  place: Pick<Place, "file">,
  places: Place[],
): Promise<{ elements: ExcalidrawElement[]; missing: number }> {
  const fc = await fetchPlaceFile(place.file).catch(() => null);
  if (fc?.features.some((f) => f.properties?.role === "label")) {
    return { elements: textElements(pageId, labelSpots(fc, proj)), missing: 0 };
  }
  const found = await childSpots(proj, places);
  return { elements: textElements(pageId, found), missing: places.length - found.length };
}

async function childSpots(proj: Projection, places: Place[]) {
  const found: LabelSpot[] = [];
  // A few at a time: Rajasthan has 41 districts, India 36 states.
  const queue = [...places];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const fc = await fetchPlaceFile(p.file).catch(() => null);
        const poly = fc && largestPolygon(fc, proj);
        if (!poly) continue;
        const [x, y] = polylabel(poly, 0.5);
        found.push({ name: p.name, x, y, size: labelSize(ringArea(poly[0])) });
      }
    }),
  );
  return found;
}

function textElements(pageId: string, found: LabelSpot[]) {
  const els = convertToExcalidrawElements(
    found.map((f) => ({
      type: "text" as const,
      x: f.x,
      y: f.y,
      text: f.name,
      fontSize: Math.round(f.size),
      fontFamily: FONT_FAMILY.Helvetica, // a system font: no download, works offline
      textAlign: "center" as const,
      verticalAlign: "middle" as const,
      strokeColor: COLORS.label,
      roughness: 0,
    })) as never,
  );
  return els.map((el) => ({
    ...el,
    // Text is placed by its top-left corner; centre it on the point instead.
    x: el.x - el.width / 2,
    y: el.y - el.height / 2,
    locked: true,
    customData: { mapRole: "label", placeId: pageId } satisfies MapData,
  })) as ExcalidrawElement[];
}
