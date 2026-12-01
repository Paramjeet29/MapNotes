// One file with every page, for keeping a copy or moving to a device without signing in.
import { download } from "./download";
import { cleanTitle } from "./notes";
import { allPages, loadThumbs, putIncoming, rebuildIndex, type SavedPage } from "./storage";

type BackupFile = {
  app: "map-notes";
  /** 1: one note per place, keyed by the place. 2: notes have their own id and title. */
  version: 2;
  exportedAt: number;
  pages: (SavedPage & { thumb?: string })[];
};

export async function exportBackup() {
  const pages = (await allPages()).filter((p) => !p.deleted);
  const thumbs = await loadThumbs(pages.map((p) => p.id));
  const file: BackupFile = {
    app: "map-notes",
    version: 2,
    exportedAt: Date.now(),
    pages: pages.map(({ dirty: _dirty, ...p }, i) => ({ ...p, ...(thumbs[i] ? { thumb: thumbs[i] } : {}) })),
  };
  const day = new Date().toISOString().slice(0, 10);
  download(new Blob([JSON.stringify(file)], { type: "application/json" }), `map-notes-backup-${day}.json`);
  return pages.length;
}

const TYPES = new Set(["region", "country", "state", "district", "place"]);
const SLUG = /^[a-z0-9-]{1,120}$/;

// Pages from a version 1 backup have no id or title: those were the place id and name.
function validPage(p: unknown): p is Omit<SavedPage, "id" | "title"> & { id?: string; title?: string; thumb?: unknown } {
  if (!p || typeof p !== "object") return false;
  const x = p as Record<string, unknown>;
  if (typeof x.placeId !== "string" || !SLUG.test(x.placeId)) return false;
  if (x.id !== undefined && (typeof x.id !== "string" || !SLUG.test(x.id))) return false;
  if (x.places !== undefined && (!Array.isArray(x.places) || !x.places.every((v) => typeof v === "string" && SLUG.test(v)))) return false;
  if (x.title !== undefined && (typeof x.title !== "string" || !cleanTitle(x.title))) return false;
  if (typeof x.name !== "string" || !TYPES.has(x.type as string)) return false;
  if (typeof x.scene !== "string" || typeof x.updatedAt !== "number" || typeof x.createdAt !== "number") return false;
  try {
    return JSON.parse(x.scene)?.type === "excalidraw";
  } catch {
    return false;
  }
}

/**
 * Restores pages from a backup file. A page replaces the one here only if it's newer.
 * Restored pages are marked as changed, so they also reach the account when signed in.
 */
export async function importBackup(file: File): Promise<{ restored: number; skipped: number }> {
  let data: Partial<BackupFile>;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error("That file isn't a Map Notes backup.");
  }
  if (data.app !== "map-notes" || !Array.isArray(data.pages)) {
    throw new Error("That file isn't a Map Notes backup.");
  }
  let restored = 0;
  let skipped = 0;
  for (const p of data.pages) {
    if (!validPage(p)) {
      skipped++;
      continue;
    }
    const thumb =
      typeof p.thumb === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(p.thumb) ? p.thumb : undefined;
    const page: SavedPage = {
      id: p.id ?? p.placeId,
      placeId: p.placeId,
      ...(p.places && p.places.length > 1 ? { places: p.places } : {}),
      title: cleanTitle(p.title ?? p.name),
      name: p.name,
      type: p.type,
      dataVersion: typeof p.dataVersion === "string" ? p.dataVersion : "unknown",
      scene: p.scene,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      dirty: true,
    };
    if (await putIncoming(page, thumb)) restored++;
    else skipped++;
  }
  await rebuildIndex();
  return { restored, skipped };
}
