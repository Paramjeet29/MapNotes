// The map parts of a page (outline, inner lines, names) as Excalidraw elements:
// finding, hiding and replacing them. Pure functions with no Excalidraw import, so they're tested.
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { Projection } from "./projection";

type El = ExcalidrawElement;

/** Parts of the page that come from the map data, not from the person writing. */
export type MapRole = "outline" | "inner" | "label";

export type MapData = {
  mapRole: MapRole;
  placeId: string;
  /** Set while the part is switched off (district lines, or names in quiz mode). */
  hidden?: boolean;
  /** How the page was projected, so names added later land in the right spot. */
  proj?: Projection;
};

export const VISIBLE_OPACITY: Record<MapRole, number> = { outline: 100, inner: 70, label: 100 };

export const mapData = (el: El): MapData | undefined =>
  el.customData?.mapRole ? (el.customData as MapData) : undefined;

export const isMapElement = (el: El) => !!mapData(el);

/** Finds the projection saved with a page's outline. */
export function pageProjection(elements: readonly El[]): Projection | undefined {
  for (const el of elements) {
    const d = mapData(el);
    if (d?.proj && !el.isDeleted) return d.proj;
  }
  return undefined;
}

/** The places drawn on a page (by their outlines), in the order they were drawn. */
export function pagePlaceIds(elements: readonly El[]): string[] {
  const ids: string[] = [];
  for (const el of elements) {
    const d = mapData(el);
    if (el.isDeleted || d?.mapRole !== "outline" || ids.includes(d.placeId)) continue;
    ids.push(d.placeId);
  }
  return ids;
}

/** Whether a kind of map part exists on the page, and whether it's showing. */
export function roleState(elements: readonly El[], role: MapRole) {
  let present = false;
  let visible = false;
  for (const el of elements) {
    const d = mapData(el);
    if (el.isDeleted || d?.mapRole !== role) continue;
    present = true;
    if (!d.hidden) visible = true;
  }
  return { present, visible };
}

const bump = (el: El, patch: Partial<El>): El =>
  ({
    ...el,
    ...patch,
    version: el.version + 1,
    versionNonce: Math.floor(Math.random() * 2 ** 31),
    updated: Date.now(),
  }) as El;

/** Shows or hides one kind of map part. Hidden parts stay on the page at zero opacity. */
export function setRoleVisible(elements: readonly El[], role: MapRole, visible: boolean): El[] {
  return elements.map((el) => {
    const d = mapData(el);
    if (el.isDeleted || d?.mapRole !== role || !d.hidden === visible) return el;
    return bump(el, {
      opacity: visible ? VISIBLE_OPACITY[role] : 0,
      customData: { ...d, hidden: !visible },
    });
  });
}

/**
 * Swaps the map parts for fresh ones (after a map data update) and keeps every note
 * where it is. New parts go underneath the notes and keep the old parts' on/off state.
 */
export function replaceMapElements(elements: readonly El[], fresh: El[], keep: (el: El) => boolean = () => false): El[] {
  const hidden = new Set<MapRole>();
  for (const el of elements) {
    const d = mapData(el);
    if (d?.hidden && !el.isDeleted) hidden.add(d.mapRole);
  }
  // keep: map parts with nothing fresh to replace them (an online place's outline) stay as they are.
  const kept = elements.filter((el) => isMapElement(el) && !el.isDeleted && keep(el));
  const removed = elements
    .filter((el) => isMapElement(el) && !el.isDeleted && !keep(el))
    .map((el) => bump(el, { isDeleted: true }));
  const notes = elements.filter((el) => !isMapElement(el));
  let next = [...fresh, ...kept, ...removed, ...notes];
  for (const role of hidden) next = setRoleVisible(next, role, false);
  return next;
}

/** Elements to put in an export or thumbnail: everything that's showing. */
export function visibleElements(elements: readonly El[]): El[] {
  return elements.filter((el) => !el.isDeleted && !mapData(el)?.hidden);
}
