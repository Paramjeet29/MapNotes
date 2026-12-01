// Copies the two big asset folders into web/public before every dev run and build:
//   map-outlines/out           → public/maps   (outline data, ~18 MB, ~1,100 files)
//   Excalidraw's font files    → public/fonts  (so text works offline and without a CDN)
// Both are git-ignored, so the repo keeps one copy of each.
import { cpSync, existsSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mapsSrc = resolve(web, "../map-outlines/out");
const mapsDest = join(web, "public/maps");

if (!existsSync(join(mapsSrc, "places.json"))) {
  console.error(`Map data not found at ${mapsSrc}. Put the out/ folder from map-outlines.zip there.`);
  process.exit(1);
}
rmSync(mapsDest, { recursive: true, force: true });
cpSync(mapsSrc, mapsDest, { recursive: true });

const require = createRequire(import.meta.url);
// The main entry is dist/prod/index.js; the fonts sit next to it.
const excalidrawProd = dirname(require.resolve("@excalidraw/excalidraw"));
const fontsDest = join(web, "public/fonts");
rmSync(fontsDest, { recursive: true, force: true });
cpSync(join(excalidrawProd, "fonts"), fontsDest, { recursive: true });

console.log("Copied map data to public/maps and Excalidraw fonts to public/fonts.");
