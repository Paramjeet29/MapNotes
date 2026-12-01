// Device first, then the account: pages are saved to IndexedDB at once, and this file
// sends changed ones to /api/pages and brings back what other devices changed.
import { get, set } from "idb-keyval";
import { allPages, markClean, putIncoming, rebuildIndex, loadThumb, type SavedPage } from "./storage";

export type SyncStatus =
  | { state: "off" } // not signed in: notes stay on this device
  | { state: "idle"; lastSync?: number }
  | { state: "syncing" }
  | { state: "offline" }
  | { state: "signed-out" } // the session ended; sign in again to keep syncing
  | { state: "error"; message: string };

/** Same limit as the API (worker/index.ts). */
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
/** When pulling, look this far back again in case a save finished late on the server. */
const PULL_OVERLAP_US = 10_000_000;
const CURSOR_KEY = "lastPull";

type Cursor = { since: number; after: string };

let enabled = false;
let status: SyncStatus = { state: "off" };
const listeners = new Set<(s: SyncStatus) => void>();
let timer: number | undefined;
let running: Promise<void> | null = null;
let again = false;

function setStatus(s: SyncStatus) {
  status = s;
  listeners.forEach((fn) => fn(s));
}
export const syncStatus = () => status;
export function onSyncStatus(fn: (s: SyncStatus) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

class StopSync extends Error {
  constructor(readonly next: SyncStatus) {
    super(next.state);
  }
}

const api = (path: string, init?: RequestInit) =>
  fetch(`/api/pages${path}`, {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });

function check(res: Response) {
  if (res.status === 401) throw new StopSync({ state: "signed-out" });
  if (res.status === 429) {
    scheduleSync(60_000);
    throw new StopSync({ state: "error", message: "Syncing paused for a minute. It will carry on by itself." });
  }
}

/** Turns syncing on (signed in) or off (signed out). */
export function setSyncEnabled(on: boolean) {
  enabled = on;
  if (on) {
    setStatus({ state: "idle" });
    scheduleSync(0);
  } else {
    clearTimeout(timer);
    setStatus({ state: "off" });
  }
}

export function scheduleSync(delay = 3000) {
  if (!enabled) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => void syncNow(), delay);
}

/** Push, then pull. Calls made while one is running roll into one more round. */
export function syncNow(): Promise<void> {
  if (!enabled) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      if (!navigator.onLine) {
        setStatus({ state: "offline" });
        return;
      }
      setStatus({ state: "syncing" });
      try {
        const problem = await pushDirty();
        await pullAll();
        setStatus(problem ? { state: "error", message: problem } : { state: "idle", lastSync: Date.now() });
      } catch (e) {
        if (e instanceof StopSync) {
          if (e.next.state === "signed-out") enabled = false;
          setStatus(e.next);
          return;
        }
        setStatus(
          navigator.onLine
            ? { state: "error", message: "Couldn't reach the server. Your notes are safe on this device." }
            : { state: "offline" },
        );
        return;
      }
    } while (again && enabled);
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Sends every changed page. Returns a message if some page couldn't be sent. */
async function pushDirty(): Promise<string | null> {
  const dirty = (await allPages()).filter((p) => p.dirty).sort((a, b) => a.updatedAt - b.updatedAt);
  let problem: string | null = null;
  for (const p of dirty) {
    const thumb = p.deleted ? undefined : await loadThumb(p.id);
    const body = JSON.stringify({
      placeId: p.placeId,
      places: p.places ?? [],
      title: p.title,
      name: p.name,
      type: p.type,
      dataVersion: p.dataVersion,
      scene: JSON.parse(p.scene),
      thumb,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      deleted: !!p.deleted,
    });
    if (body.length > MAX_PAGE_BYTES) {
      problem = `${p.title} is too big to sync (over 3 MB, usually from pasted pictures). It's still saved on this device.`;
      continue;
    }
    const res = await api(`/${encodeURIComponent(p.id)}`, { method: "PUT", body });
    check(res);
    // 409: the server has a newer copy; the pull below brings it here.
    if (res.ok || res.status === 409) await markClean(p.id, p.updatedAt);
    else if (res.status === 413) problem = `${p.title} is too big to sync. It's still saved on this device.`;
    else if (res.status === 400) problem = `${p.title} couldn't be synced. Check that this device's clock is right.`;
    else throw new Error(`push ${res.status}`);
  }
  return problem;
}

type RemotePage = Omit<SavedPage, "scene" | "dirty"> & { scene: unknown; thumb?: string; cursor: Cursor };

async function pullAll() {
  const saved = (await get<Cursor>(CURSOR_KEY)) ?? { since: 0, after: "" };
  let cursor: Cursor = { since: Math.max(0, saved.since - PULL_OVERLAP_US), after: "" };
  let latest = saved;
  let changedAny = false;

  for (;;) {
    const res = await api(`?since=${cursor.since}&after=${encodeURIComponent(cursor.after)}`);
    check(res);
    if (!res.ok) throw new Error(`pull ${res.status}`);
    const { pages, more } = (await res.json()) as { pages: RemotePage[]; more: boolean };

    for (const r of pages) {
      const page: SavedPage = {
        id: r.id,
        placeId: r.placeId,
        ...(r.places?.length ? { places: r.places } : {}),
        title: r.title,
        name: r.name,
        type: r.type,
        dataVersion: r.dataVersion,
        scene: JSON.stringify(r.scene),
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        deleted: r.deleted,
        dirty: false,
      };
      if (await putIncoming(page, r.thumb)) changedAny = true;
    }

    const last = pages.at(-1)?.cursor;
    if (last && (last.since > latest.since || (last.since === latest.since && last.after > latest.after))) {
      latest = last;
      await set(CURSOR_KEY, latest);
    }
    if (!more || !last || (last.since === cursor.since && last.after === cursor.after)) break;
    cursor = last;
  }
  if (changedAny) await rebuildIndex();
}

/** How many pages are waiting to be sent (shown before signing out). */
export async function unsyncedCount() {
  return (await allPages()).filter((p) => p.dirty).length;
}

// Send when the connection comes back; send when the app is put away; fetch on return.
window.addEventListener("online", () => scheduleSync(0));
window.addEventListener("offline", () => enabled && setStatus({ state: "offline" }));
document.addEventListener("visibilitychange", () => {
  if (!enabled) return;
  if (document.visibilityState === "hidden") void syncNow();
  else scheduleSync(0);
});
