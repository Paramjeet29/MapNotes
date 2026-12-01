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

// ---------- marked places (pins) ----------

/**
 * A marked place: its dot and its name share one group whose id starts with "pin-"
 * (see pinElements in geo.ts). They're the writer's own marks, so they carry no map data.
 */
export type PinMark = { group: string; name: string };

const pinGroup = (el: El) => el.groupIds?.find((g) => g.startsWith("pin-"));

/** The places marked on a page, in the order they were marked, each once. */
export function pagePins(elements: readonly El[]): PinMark[] {
  const marks = new Map<string, string>();
  for (const el of elements) {
    const group = pinGroup(el);
    if (!group || el.isDeleted) continue;
    if (!marks.has(group)) marks.set(group, "");
    if (el.type === "text") marks.set(group, (el as El & { text: string }).text);
  }
  return [...marks].map(([group, name]) => ({ group, name: name || "Marked place" }));
}

/** Takes one marked place off the page: its dot and its name. */
export function removePin(elements: readonly El[], group: string): El[] {
  return elements.map((el) => (!el.isDeleted && el.groupIds?.includes(group) ? bump(el, { isDeleted: true }) : el));
}

// ---------- taking a place off a page ----------

/**
 * Takes one place's outline and inner lines off a page; notes and the other places stay.
 * The page's projection is kept on the first outline part of each drawing, so if that part
 * goes, the projection moves to a part that stays; without it, names and marks couldn't be
 * added any more. Names carry the note's id, not a place's, so the caller redraws them.
 */
export function removePlaceParts(elements: readonly El[], placeId: string): El[] {
  const proj = pageProjection(elements);
  let next = elements.map((el) => {
    const d = mapData(el);
    return !el.isDeleted && d && d.mapRole !== "label" && d.placeId === placeId ? bump(el, { isDeleted: true }) : el;
  });
  if (proj && !pageProjection(next)) {
    const i = next.findIndex((el) => !el.isDeleted && mapData(el)?.mapRole === "outline");
    if (i >= 0) {
      const el = next[i];
      next = [...next.slice(0, i), bump(el, { customData: { ...mapData(el)!, proj } }), ...next.slice(i + 1)];
    }
  }
  return next;
}

/**
 * Swaps the names on a page for fresh ones (after a place is taken off), in the same on/off
 * state. Names sit above the map lines and below the notes, as when they were first added.
 */
export function swapLabels(elements: readonly El[], fresh: El[]): El[] {
  const hidden = elements.some((el) => !el.isDeleted && mapData(el)?.mapRole === "label" && mapData(el)!.hidden);
  const marked = elements.map((el) =>
    !el.isDeleted && mapData(el)?.mapRole === "label" ? bump(el, { isDeleted: true }) : el,
  );
  const labels = hidden ? setRoleVisible(fresh, "label", false) : fresh;
  return [...marked.filter(isMapElement), ...labels, ...marked.filter((el) => !isMapElement(el))];
}
