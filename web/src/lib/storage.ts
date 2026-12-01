// Pages on this device (IndexedDB). Every save lands here first, instantly and offline;
// sync.ts then sends it to the account.
import { clear, del, get, getMany, keys, set, update } from "idb-keyval";
import { cleanTitle, upgradeNote } from "./notes";
import type { PlaceFile } from "./geojson";
import type { Pin } from "./geo";
import { placeVersion, type Place, type PlaceType } from "./places";

export type SavedPage = {
  /** The note's own id. New notes get a random one; notes from before kept their place id. */
  id: string;
  /** The place whose outline the note is drawn on (the main one). One place can have many notes. */
  placeId: string;
  /** Every place on a combined page ("India + Pakistan"), the main one first. Absent for one place. */
  places?: string[];
  /** The note's name, picked by the user ("Rajasthan forts"). */
  title: string;
  /** The place's name ("Rajasthan"). */
  name: string;
  type: PlaceType;
  /** Version of the map data the outline came from. */
  dataVersion: string;
  /** serializeAsJSON(...): outline + notes, all vector. */
  scene: string;
  createdAt: number;
  updatedAt: number;
  /** Soft delete, so the delete reaches other devices. */
  deleted?: boolean;
  /** Changed on this device and not yet sent to the server. */
  dirty?: boolean;
  /**
   * Kept only on this device until the first save puts them into the scene: an online
   * place's outline (it has no built-in file), and pins to mark on a new note.
   */
  outline?: PlaceFile;
  pins?: Pin[];
  /** A new combined page's places, drawn together the first time it opens. */
  parts?: PagePart[];
};

/** One place on a new combined page: a built-in one by its file, or an online one with its outline. */
export type PagePart = { placeId: string; name: string; type: PlaceType; file?: string; outline?: PlaceFile };

export type PageIndexItem = Pick<
  SavedPage,
  "id" | "placeId" | "places" | "title" | "name" | "type" | "updatedAt" | "dirty"
>;

const indexItem = ({ id, placeId, places, title, name, type, updatedAt, dirty }: SavedPage): PageIndexItem => ({
  id,
  placeId,
  ...(places?.length ? { places } : {}),
  title,
  name,
  type,
  updatedAt,
  dirty,
});

// Every read goes through upgradeNote, for notes saved before a place could have several.
const upgrade = upgradeNote;

const pageKey = (id: string) => `page:${id}`;
// Thumbnails live apart from the pages so the My Notes grid doesn't load whole scenes.
const thumbKey = (id: string) => `thumb:${id}`;
const INDEX = "pages";

export const EMPTY_SCENE = JSON.stringify({
  type: "excalidraw",
  version: 2,
  source: "map-notes",
  elements: [],
  appState: {},
  files: {},
});

// The home screen listens for this to refresh after saves, deletes and pulls.
const CHANGED = "mapnotes:pages-changed";
const changed = () => window.dispatchEvent(new Event(CHANGED));
export function onPagesChanged(fn: () => void) {
  window.addEventListener(CHANGED, fn);
  return () => window.removeEventListener(CHANGED, fn);
}

export const loadPage = async (id: string) => {
  const p = await get<SavedPage>(pageKey(id));
  return p && upgrade(p);
};

/** The page as it should open, or undefined if there isn't one (or it was deleted). */
export async function loadLivePage(id: string) {
  const p = await loadPage(id);
  return p && !p.deleted ? p : undefined;
}

export const loadThumb = (id: string) => get<string>(thumbKey(id));
export const loadThumbs = (ids: string[]) => getMany<string | undefined>(ids.map(thumbKey));
export const saveThumb = (id: string, dataUrl: string) => set(thumbKey(id), dataUrl).then(changed);

export async function listPages(): Promise<PageIndexItem[]> {
  return ((await get<PageIndexItem[]>(INDEX)) ?? []).map(upgrade);
}

/** True when the note shows this place, alone or with others. */
export const notesOn = (p: Pick<PageIndexItem, "placeId" | "places">, placeId: string) =>
  p.placeId === placeId || !!p.places?.includes(placeId);

/** Notes this device has on one place, newest first. */
export async function notesFor(placeId: string) {
  return (await listPages()).filter((p) => notesOn(p, placeId));
}

async function putIndexItem(p: SavedPage) {
  await update<PageIndexItem[]>(INDEX, (list = []) => {
    const rest = list.map(upgrade).filter((x) => x.id !== p.id);
    if (p.deleted) return rest;
    return [indexItem(p), ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
  });
}

let askedPersist = false;

async function write(page: SavedPage) {
  await set(pageKey(page.id), page);
  await putIndexItem(page);
  changed();
  // Ask once for storage the browser won't clear on its own when space runs low.
  if (!askedPersist) {
    askedPersist = true;
    navigator.storage?.persist?.().catch(() => {});
  }
}

/** Always move forward, even if the clock was changed, so the newest copy still wins. */
const nextTime = (old?: Pick<SavedPage, "updatedAt">) => Math.max(Date.now(), (old?.updatedAt ?? 0) + 1);

/**
 * A new, empty note on a place. It's saved straight away so its name is kept even before
 * anything is written; the page draws the outline the first time it opens.
 */
export async function createPage(
  place: Pick<Place, "id" | "name" | "type" | "version">,
  title: string,
  opts: { id?: string; outline?: PlaceFile; pins?: Pin[]; parts?: PagePart[]; places?: string[]; dataVersion?: string } = {},
): Promise<SavedPage> {
  const now = Date.now();
  const page: SavedPage = {
    id: opts.id ?? crypto.randomUUID(),
    placeId: place.id,
    title: cleanTitle(title) || place.name,
    name: place.name,
    type: place.type,
    dataVersion: opts.dataVersion ?? placeVersion(place),
    scene: EMPTY_SCENE,
    createdAt: now,
    updatedAt: now,
    dirty: true,
    ...(opts.outline ? { outline: opts.outline } : {}),
    ...(opts.pins?.length ? { pins: opts.pins } : {}),
    ...(opts.parts?.length ? { parts: opts.parts } : {}),
    ...(opts.places && opts.places.length > 1 ? { places: opts.places } : {}),
  };
  await write(page);
  return page;
}

/** Saves a note's drawing. Everything else about the note stays as it is. */
export async function savePage(id: string, scene: string, opts: { dataVersion?: string } = {}) {
  const old = await loadPage(id);
  if (!old) throw new Error("That note isn't on this device.");
  // The outline and pins are in the scene now.
  const { outline: _outline, pins: _pins, parts: _parts, ...rest } = old;
  const page: SavedPage = {
    ...rest,
    dataVersion: opts.dataVersion ?? old.dataVersion,
    scene,
    // Writing on a note deleted on another device while it was open brings it back.
    deleted: undefined,
    updatedAt: nextTime(old),
    dirty: true,
  };
  await write(page);
  return page;
}

/**
 * Records places added to a page: the list (for search) and its name ("India + Pakistan").
 * The title follows the name when the person hasn't changed it from the old one.
 */
export async function addPlacesToPage(id: string, placeIds: string[], name: string) {
  const old = await loadLivePage(id);
  if (!old) return undefined;
  const places = [...new Set([...(old.places ?? [old.placeId]), ...placeIds])];
  const page: SavedPage = {
    ...old,
    places,
    name: cleanTitle(name) || old.name,
    title: old.title === old.name ? cleanTitle(name) || old.title : old.title,
    updatedAt: nextTime(old),
    dirty: true,
  };
  await write(page);
  return page;
}

/**
 * Records a place taken off a combined page. If it was the main place, the next one becomes
 * the main place (and gives the note its kind); a page always keeps at least one place.
 */
export async function removePlaceFromPage(id: string, placeId: string, name: string, mainType: (id: string) => PlaceType) {
  const old = await loadLivePage(id);
  if (!old) return undefined;
  const places = (old.places ?? [old.placeId]).filter((p) => p !== placeId);
  if (!places.length) return old;
  const main = places[0];
  const page: SavedPage = {
    ...old,
    placeId: main,
    places,
    type: main === old.placeId ? old.type : mainType(main),
    name: cleanTitle(name) || old.name,
    title: old.title === old.name ? cleanTitle(name) || old.title : old.title,
    updatedAt: nextTime(old),
    dirty: true,
  };
  await write(page);
  return page;
}

export async function renamePage(id: string, title: string) {
  const old = await loadLivePage(id);
  const clean = cleanTitle(title);
  if (!old || !clean || clean === old.title) return old;
  const page: SavedPage = { ...old, title: clean, updatedAt: nextTime(old), dirty: true };
  await write(page);
  return page;
}

/** Soft delete: notes and thumbnail go now; the empty record tells the server. */
export async function deletePage(id: string) {
  const old = await loadPage(id);
  if (!old) return;
  const page: SavedPage = {
    ...old,
    scene: EMPTY_SCENE,
    deleted: true,
    dirty: true,
    updatedAt: nextTime(old),
  };
  await set(pageKey(id), page);
  await del(thumbKey(id));
  await putIndexItem(page);
  changed();
}

/** After the server took a page: clear the flag, unless it changed again meanwhile. */
export async function markClean(id: string, updatedAt: number) {
  let cleaned: SavedPage | undefined;
  await update<SavedPage | undefined>(pageKey(id), (p) => {
    if (!p || p.updatedAt !== updatedAt || !p.dirty) return p;
    cleaned = { ...upgrade(p), dirty: false };
    return cleaned;
  });
  if (cleaned) {
    await putIndexItem(cleaned);
    changed();
  }
}

/** Every page record on the device, deleted ones included. */
export async function allPages(): Promise<SavedPage[]> {
  const ks = (await keys()).filter((k) => String(k).startsWith("page:"));
  return (await getMany<SavedPage | undefined>(ks)).filter((p): p is SavedPage => !!p).map(upgrade);
}

/** True when a copy from elsewhere (server or backup) should replace the one here. */
export function takesOver(local: SavedPage | undefined, incoming: Pick<SavedPage, "updatedAt">) {
  return !local || incoming.updatedAt > local.updatedAt;
}

/** Writes a page that came from the server or a backup, if it's newer. Returns whether it did. */
export async function putIncoming(page: SavedPage, thumb?: string): Promise<boolean> {
  const local = await loadPage(page.id);
  if (!takesOver(local, page)) return false;
  await set(pageKey(page.id), page);
  if (thumb && !page.deleted) await set(thumbKey(page.id), thumb);
  else await del(thumbKey(page.id));
  await putIndexItem(page);
  return true;
}

/** Rebuilds the My Notes list from the pages themselves. */
export async function rebuildIndex() {
  const list = (await allPages())
    .filter((p) => !p.deleted)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(indexItem);
  await set(INDEX, list);
  changed();
}

/** Removes every page from this device (on sign-out, so the next person can't see them). */
export async function clearDevice() {
  await clear();
  changed();
}

export const pageKeyFor = pageKey;
