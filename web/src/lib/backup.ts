// One file with every page, for keeping a copy or moving to a device without signing in.
import { download } from "./download";
import { allPages, loadThumbs, putIncoming, rebuildIndex, type SavedPage } from "./storage";

type BackupFile = {
  app: "map-notes";
  version: 1;
  exportedAt: number;
  pages: (SavedPage & { thumb?: string })[];
};

export async function exportBackup() {
  const pages = (await allPages()).filter((p) => !p.deleted);
  const thumbs = await loadThumbs(pages.map((p) => p.placeId));
  const file: BackupFile = {
    app: "map-notes",
    version: 1,
    exportedAt: Date.now(),
    pages: pages.map(({ dirty: _dirty, ...p }, i) => ({ ...p, ...(thumbs[i] ? { thumb: thumbs[i] } : {}) })),
  };
  const day = new Date().toISOString().slice(0, 10);
  download(new Blob([JSON.stringify(file)], { type: "application/json" }), `map-notes-backup-${day}.json`);
  return pages.length;
}

const TYPES = new Set(["country", "state", "district"]);

function validPage(p: unknown): p is SavedPage & { thumb?: unknown } {
  if (!p || typeof p !== "object") return false;
  const x = p as Record<string, unknown>;
  if (typeof x.placeId !== "string" || !/^[a-z0-9-]{1,120}$/.test(x.placeId)) return false;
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
      placeId: p.placeId,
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
