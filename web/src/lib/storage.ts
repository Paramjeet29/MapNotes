// Pages on this device (IndexedDB). Every save lands here first, instantly and offline;
// sync.ts then sends it to the account.
import { clear, del, get, getMany, keys, set, update } from "idb-keyval";
import { DATA_VERSION } from "./config";
import type { Place, PlaceType } from "./places";

export type SavedPage = {
  placeId: string;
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
};

export type PageIndexItem = Pick<SavedPage, "placeId" | "name" | "type" | "updatedAt" | "dirty">;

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

export const loadPage = (id: string) => get<SavedPage>(pageKey(id));

/** The page as it should open, or undefined if there isn't one (or it was deleted). */
export async function loadLivePage(id: string) {
  const p = await loadPage(id);
  return p && !p.deleted ? p : undefined;
}

export const loadThumb = (id: string) => get<string>(thumbKey(id));
export const loadThumbs = (ids: string[]) => getMany<string | undefined>(ids.map(thumbKey));
export const saveThumb = (id: string, dataUrl: string) => set(thumbKey(id), dataUrl).then(changed);

export async function listPages(): Promise<PageIndexItem[]> {
  return (await get<PageIndexItem[]>(INDEX)) ?? [];
}

async function putIndexItem(p: SavedPage) {
  await update<PageIndexItem[]>(INDEX, (list = []) => {
    const rest = list.filter((x) => x.placeId !== p.placeId);
    if (p.deleted) return rest;
    const item: PageIndexItem = {
      placeId: p.placeId,
      name: p.name,
      type: p.type,
      updatedAt: p.updatedAt,
      dirty: p.dirty,
    };
    return [item, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
  });
}

let askedPersist = false;

export async function savePage(
  place: Pick<Place, "id" | "name" | "type">,
  scene: string,
  opts: { dataVersion?: string } = {},
): Promise<SavedPage> {
  const now = Date.now();
  const old = await loadPage(place.id);
  const live = old && !old.deleted ? old : undefined;
  const page: SavedPage = {
    placeId: place.id,
    name: place.name,
    type: place.type,
    dataVersion: opts.dataVersion ?? live?.dataVersion ?? DATA_VERSION,
    scene,
    createdAt: live?.createdAt ?? now,
    // Always move forward, even if the clock was changed, so the newest copy still wins.
    updatedAt: Math.max(now, (old?.updatedAt ?? 0) + 1),
    dirty: true,
  };
  await set(pageKey(place.id), page);
  await putIndexItem(page);
  changed();

  // Ask once for storage the browser won't clear on its own when space runs low.
  if (!askedPersist) {
    askedPersist = true;
    navigator.storage?.persist?.().catch(() => {});
  }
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
    updatedAt: Math.max(Date.now(), old.updatedAt + 1),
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
    cleaned = { ...p, dirty: false };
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
  return (await getMany<SavedPage | undefined>(ks)).filter((p): p is SavedPage => !!p);
}

/** True when a copy from elsewhere (server or backup) should replace the one here. */
export function takesOver(local: SavedPage | undefined, incoming: Pick<SavedPage, "updatedAt">) {
  return !local || incoming.updatedAt > local.updatedAt;
}

/** Writes a page that came from the server or a backup, if it's newer. Returns whether it did. */
export async function putIncoming(page: SavedPage, thumb?: string): Promise<boolean> {
  const local = await loadPage(page.placeId);
  if (!takesOver(local, page)) return false;
  await set(pageKey(page.placeId), page);
  if (thumb && !page.deleted) await set(thumbKey(page.placeId), thumb);
  else await del(thumbKey(page.placeId));
  await putIndexItem(page);
  return true;
}

/** Rebuilds the My Notes list from the pages themselves. */
export async function rebuildIndex() {
  const list = (await allPages())
    .filter((p) => !p.deleted)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(({ placeId, name, type, updatedAt, dirty }) => ({ placeId, name, type, updatedAt, dirty }));
  await set(INDEX, list);
  changed();
}

/** Removes every page from this device (on sign-out, so the next person can't see them). */
export async function clearDevice() {
  await clear();
  changed();
}

export const pageKeyFor = pageKey;
