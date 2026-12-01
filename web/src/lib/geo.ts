// GeoJSON → Excalidraw elements. Every outline stays a vector line end to end.
import { convertToExcalidrawElements, FONT_FAMILY } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import polylabel from "polylabel";
import { MAPS_BASE } from "./config";
import { largestPolygon, projectionFor, ringArea, ringsFrom, type PlaceFile, type Ring } from "./geojson";
import { VISIBLE_OPACITY, type MapData } from "./mapElements";
import type { Place } from "./places";
import type { Projection } from "./projection";

const COLORS = {
  outline: "#1e1e1e",
  inner: "#8a96a3",
  fill: "#eef4ff",
  hole: "#ffffff",
  label: "#3b4652",
};

export async function fetchPlaceFile(file: string): Promise<PlaceFile> {
  const res = await fetch(`${MAPS_BASE}/${file}`);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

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
export async function outlineElements(place: Pick<Place, "id" | "file">) {
  const fc = await fetchPlaceFile(place.file);
  const proj = projectionFor(fc);
  const rings = ringsFrom(fc, proj);
  const els = convertToExcalidrawElements(rings.map(lineSkeleton) as never);
  // One element per ring, same order.
  const elements = els.map((el, i) => ({
    ...el,
    locked: true, // can't be moved or erased while writing
    customData: {
      mapRole: rings[i].role,
      placeId: place.id,
      ...(i === 0 ? { proj } : {}),
    } satisfies MapData,
  })) as ExcalidrawElement[];
  return { elements, proj };
}

/**
 * One name per sub-place (states on India, districts on a state), placed at the point
 * deepest inside its largest piece, so it sits inside even oddly shaped places.
 */
export async function labelElements(pageId: string, proj: Projection, places: Place[]) {
  const found: { name: string; x: number; y: number; size: number }[] = [];
  // A few at a time: Rajasthan has 41 districts, India 36 states.
  const queue = [...places];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const fc = await fetchPlaceFile(p.file).catch(() => null);
        const poly = fc && largestPolygon(fc, proj);
        if (!poly) continue;
        const [x, y] = polylabel(poly, 0.5);
        // Bigger places get bigger names, within reason.
        const size = Math.max(8, Math.min(18, Math.sqrt(ringArea(poly[0])) / 9));
        found.push({ name: p.name, x, y, size });
      }
    }),
  );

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
