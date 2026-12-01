# Map Notes — Implementation Guide

A study app for government-exam map prep. Type a place → get its outline → write notes on it → saved as a page you can reopen anytime.

```
Search "Rajasthan"  →  Outline appears (vector)  →  Write / draw notes  →  Auto-saved page  →  "My Notes"
```

---

## 1. Goals and rules

| Goal | How |
|---|---|
| Borders match India's official map (exam-correct) | Use only the prepared outline files (Indian official boundaries + Natural Earth India view). Never take borders from OSM/Google. |
| Sharp on iPad at any zoom | Outline and notes stay vector end to end (GeoJSON → Excalidraw line elements → JSON/SVG). No PNGs. |
| Fast | Load a 43 KB search index once; load one small file per place (typically 1–35 KB gzipped). Cache everything. |
| Works offline | PWA + cached map files + notes in IndexedDB. |
| Simple | Search → outline → write → save. Nothing else on the main path. |

---

## 2. Tech stack

| Part | Choice |
|---|---|
| App | React + Vite (TypeScript) |
| Canvas & notes | `@excalidraw/excalidraw` (MIT) |
| Projection | `d3-geo` |
| Storage | `idb-keyval` (IndexedDB) |
| Search | plain JS ranking (optionally `fuse.js` for typo tolerance) |
| Offline | `vite-plugin-pwa` |
| Hosting | Netlify / Vercel / GitHub Pages (static) |

```bash
npm create vite@latest map-notes -- --template react-ts
cd map-notes
npm i @excalidraw/excalidraw d3-geo idb-keyval
npm i -D @types/d3-geo vite-plugin-pwa
```

---

## 3. Map data (already prepared)

Copy the `out/` folder from `map-outlines.zip` into `public/maps/`.

```
public/maps/
  places.json                          1,065 places (search index)
  countries/<id>.geojson               248 countries (India = official outline + state lines)
  states/<id>.geojson                  36 states/UTs: outline + district lines
  districts/<state-id>/<id>.geojson    781 districts
```

### places.json entry
```json
{"id":"in-rajasthan","name":"Rajasthan","type":"state","parent":"India",
 "file":"states/in-rajasthan.geojson","bbox":[69.48,23.06,78.27,30.20],"points":4889}
```
Countries can also have `"aliases": ["People's Republic of China"]`.

### Place file
GeoJSON FeatureCollection. Each feature has `properties.role`:
- `"outline"` — the border (Polygon / MultiPolygon). Draw bold.
- `"inner"` — inner lines (state lines in India, district lines in a state). Draw thin; toggleable.

Every file has at most ~5,000 points, so Excalidraw stays smooth on an iPad.

### Data sources and known gaps
See `README.md` in the zip. Short version:
- India/states/districts: `datta07/INDIAN-SHAPEFILES` (official Indian boundaries; J&K/Ladakh include PoK, Gilgit-Baltistan, Aksai Chin).
- World: Natural Earth `admin_0_countries_ind` (India's point of view).
- Fixed: DNH & DD merged (2020); Rajasthan back to 41 districts (Dec 2024).
- **Still to verify:** district lists of other states against the Local Government Directory (lgdirectory.gov.in). For the final version, rebuild from the free Survey of India Administrative Boundary Database with `build.py`.

---

## 4. Folder structure

```
src/
  main.tsx
  App.tsx                 routes: Home (search + My Notes) / Page
  lib/
    places.ts             load + search places.json
    geo.ts                GeoJSON → Excalidraw elements
    storage.ts            save / load pages (IndexedDB)
    exporter.ts           SVG / PDF export
  components/
    SearchBox.tsx
    NotesGrid.tsx         "My Notes" thumbnails
    MapPage.tsx           Excalidraw canvas for one place
    Toolbar.tsx           district lines on/off, labels on/off, export
public/
  maps/...                outline data
```

---

## 5. Data model

### Saved page (IndexedDB key: `page:<placeId>`)
```ts
type SavedPage = {
  placeId: string;          // "in-rajasthan"
  name: string;             // "Rajasthan"
  type: "country" | "state" | "district";
  dataVersion: string;      // version of map data used for the outline, e.g. "2026-12-01"
  scene: string;            // serializeAsJSON(...) — outline + notes, all vector
  thumbSvg?: string;        // small SVG for the My Notes grid
  createdAt: number;
  updatedAt: number;
};
```
The outline is saved **inside** the page with the notes. Reopening shows exactly what was saved, even if the map data is updated later.

### Index of pages (key: `pages`)
```ts
type PageIndexItem = { placeId: string; name: string; type: string; updatedAt: number };
```

---

## 6. Core code

### 6.1 Load and search places — `lib/places.ts`
```ts
export type Place = {
  id: string; name: string; type: "country" | "state" | "district";
  parent: string | null; file: string; bbox: number[]; points: number; aliases?: string[];
};

let cache: Place[] | null = null;
export async function loadPlaces(): Promise<Place[]> {
  if (!cache) cache = await (await fetch("/maps/places.json")).json();
  return cache!;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const typeRank = { state: 0, country: 1, district: 2 };

export function searchPlaces(all: Place[], q: string, limit = 10): Place[] {
  const n = norm(q);
  if (!n) return [];
  const scored: [number, Place][] = [];
  for (const p of all) {
    const names = [p.name, ...(p.aliases ?? [])].map(norm);
    let s = 99;
    for (const name of names) {
      if (name === n) s = Math.min(s, 0);
      else if (name.startsWith(n)) s = Math.min(s, 1);
      else if (name.split(" ").some(w => w.startsWith(n))) s = Math.min(s, 2);
      else if (name.includes(n)) s = Math.min(s, 3);
    }
    if (s < 99) scored.push([s * 10 + typeRank[p.type], p]);
  }
  return scored.sort((a, b) => a[0] - b[0]).slice(0, limit).map(x => x[1]);
}
```
Show results as: **Rajasthan** · State · India / **Jaipur** · District · Rajasthan.

### 6.2 GeoJSON → Excalidraw elements — `lib/geo.ts`
```ts
import { geoMercator } from "d3-geo";
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";

const SIZE = 1000; // outline fits in a 1000×1000 area of the canvas

export async function outlineElements(file: string, placeId: string) {
  const fc = await (await fetch(`/maps/${file}`)).json();
  const proj = geoMercator().fitExtent([[0, 0], [SIZE, SIZE]], fc);

  const rings: { role: string; pts: [number, number][]; closed: boolean }[] = [];
  for (const f of fc.features) {
    const g = f.geometry, role = f.properties.role;
    const polys = g.type === "Polygon" ? [g.coordinates]
      : g.type === "MultiPolygon" ? g.coordinates : null;
    const lines = g.type === "LineString" ? [g.coordinates]
      : g.type === "MultiLineString" ? g.coordinates : null;
    polys?.forEach((poly: number[][][]) => poly.forEach(r =>
      rings.push({ role, closed: true, pts: r.map(c => proj(c as [number, number])!) })));
    lines?.forEach((l: number[][]) =>
      rings.push({ role, closed: false, pts: l.map(c => proj(c as [number, number])!) }));
  }

  const kept = rings.filter(r => r.pts.length > 1);
  const skeletons = kept.map(r => {
    const [x0, y0] = r.pts[0];
    return {
      type: "line" as const,
      x: x0, y: y0,
      points: r.pts.map(([x, y]) => [x - x0, y - y0] as [number, number]),
      strokeColor: r.role === "outline" ? "#1e1e1e" : "#9aa5b1",
      strokeWidth: r.role === "outline" ? 2 : 1,
      backgroundColor: r.role === "outline" && r.closed ? "#eef4ff" : "transparent",
      fillStyle: "solid" as const,
      roughness: 0,                    // clean, not hand-drawn
      opacity: r.role === "outline" ? 100 : 70,
    };
  });

  // one element per skeleton, same order
  return convertToExcalidrawElements(skeletons as any).map((el, i) => ({
    ...el,
    locked: true,                                         // can't be moved while writing
    customData: { mapRole: kept[i].role, placeId },       // "outline" | "inner"
  }));
}
```
Notes:
- `customData.mapRole` lets the app hide/show district lines and refresh the outline later.
- Keep `roughness: 0`; Excalidraw's default sketchy style makes borders wobbly.
- Optional labels: for state files, add a `text` element per district at `d3.geoPath(proj).centroid(feature)` with `customData.mapRole = "label"` (needs district polygons; use the district files or add labels to the data build). A "hide labels" toggle turns this into a quiz.

### 6.3 Page screen — `components/MapPage.tsx`
```tsx
import { Excalidraw, serializeAsJSON, restoreElements } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { outlineElements } from "../lib/geo";
import { loadPage, savePage } from "../lib/storage";

export function MapPage({ place }: { place: Place }) {
  const [api, setApi] = useState<any>(null);
  const [initial, setInitial] = useState<any>(null);
  const timer = useRef<number>();

  useEffect(() => {
    (async () => {
      const saved = await loadPage(place.id);
      if (saved) {
        const data = JSON.parse(saved.scene);
        setInitial({ elements: restoreElements(data.elements, null), appState: data.appState, files: data.files, scrollToContent: true });
      } else {
        setInitial({ elements: await outlineElements(place.file, place.id), scrollToContent: true });
      }
    })();
  }, [place.id]);

  const onChange = (elements: readonly any[], appState: any, files: any) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const scene = serializeAsJSON(elements, appState, files, "local");
      savePage(place, scene);            // debounced auto-save (1.5 s)
    }, 1500);
  };

  if (!initial) return <div>Loading…</div>;
  return (
    <div style={{ height: "100dvh" }}>
      <Excalidraw initialData={initial} excalidrawAPI={setApi} onChange={onChange} />
    </div>
  );
}
```
- Excalidraw detects Apple Pencil: pencil draws, finger pans/zooms.
- Also save on `visibilitychange` (app closed / tab switched) so nothing is lost.

### 6.4 Storage — `lib/storage.ts`
```ts
import { get, set } from "idb-keyval";
export const DATA_VERSION = "2026-12-01";

export async function loadPage(id: string) {
  return get<SavedPage>(`page:${id}`);
}

export async function savePage(place: Place, scene: string) {
  const now = Date.now();
  const old = await loadPage(place.id);
  await set(`page:${place.id}`, {
    placeId: place.id, name: place.name, type: place.type,
    dataVersion: old?.dataVersion ?? DATA_VERSION,
    scene, createdAt: old?.createdAt ?? now, updatedAt: now,
  });
  const idx = ((await get("pages")) ?? []).filter((p: any) => p.placeId !== place.id);
  await set("pages", [{ placeId: place.id, name: place.name, type: place.type, updatedAt: now }, ...idx]);
}
```
Ask for persistent storage once so the browser doesn't clear notes: `navigator.storage?.persist?.()`.

### 6.5 Export — `lib/exporter.ts`
```ts
import { exportToSvg } from "@excalidraw/excalidraw";
export async function pageToSvg(api: any) {
  const svg = await exportToSvg({
    elements: api.getSceneElements(), appState: { ...api.getAppState(), exportBackground: true },
    files: api.getFiles(),
  });
  return new XMLSerializer().serializeToString(svg); // vector — sharp when printed
}
```
- **SVG**: download directly.
- **PDF**: open the SVG in a print view (`window.print()` → "Save as PDF"), or use `svg2pdf.js` + `jspdf` for a one-tap PDF. Both stay vector.
- **Backup**: "Export all notes" → one JSON file with every `SavedPage`; "Import" restores it. Important, because IndexedDB lives on one device.

---

## 7. Screens

**Home**
- Search box (top). Results show name · type · parent.
- "My Notes" grid below: thumbnail (`thumbSvg`), name, last edited. Sort by recent; filter by Countries / States / Districts.

**Page**
- Excalidraw canvas with the locked outline.
- Small toolbar: ← back · district lines on/off · labels on/off (quiz) · Export (SVG/PDF).
- Title = place name.

---

## 8. Offline (PWA)

`vite.config.ts`:
```ts
import { VitePWA } from "vite-plugin-pwa";
export default {
  plugins: [react(), VitePWA({
    registerType: "autoUpdate",
    manifest: { name: "Map Notes", short_name: "MapNotes", display: "standalone", theme_color: "#ffffff" },
    workbox: {
      maximumFileSizeToCacheInBytes: 5_000_000,
      runtimeCaching: [
        { urlPattern: /\/maps\/places\.json$/, handler: "StaleWhileRevalidate" },
        { urlPattern: /\/maps\/.*\.geojson$/, handler: "CacheFirst",
          options: { cacheName: "outlines", expiration: { maxEntries: 2000 } } },
      ],
    },
  })],
};
```
On iPad: open the site in Safari → Share → **Add to Home Screen**. It then opens full screen and works offline.

---

## 9. Updating map data later

1. Fix sources (e.g. download Survey of India data, apply new district changes in `DISTRICT_MERGES` in `build.py`).
2. `python3 build.py` → new `out/`.
3. Replace `public/maps/`, bump `DATA_VERSION`, deploy.
4. Existing pages keep their saved outline (it's inside the page). Offer a per-page "Update outline" button: delete elements with `customData.mapRole` in `outline | inner | label`, insert fresh ones from `outlineElements()`. Notes stay where they are; small border shifts are possible, so make it opt-in.

Optional: host `out/` as a GitHub Release with a `catalog.json` (version + file list) so data updates don't need an app deploy.

---

## 10. Build plan

| Step | What | Done when |
|---|---|---|
| 1 | Vite + React setup, copy `public/maps` | app runs |
| 2 | `places.ts` + SearchBox | typing "raj" shows Rajasthan, Rajkot… |
| 3 | `geo.ts` + MapPage | picking a place shows a clean locked outline |
| 4 | Auto-save + My Notes grid | close and reopen → notes still there |
| 5 | Toolbar: district lines toggle, export SVG | SVG opens sharp at any zoom |
| 6 | PWA + Add to Home Screen | works in airplane mode |
| 7 | Backup export/import | notes restorable on a new device |
| Later | Sync (Supabase/Firebase), labels + quiz mode, PDF one-tap | — |

---

## 11. Testing checklist

- [ ] Search: "rajasthan", "raj", "china", "usa", "jaipur", "ladakh", "delhi" all find the right place.
- [ ] India / J&K / Ladakh outlines include PoK, Gilgit-Baltistan and Aksai Chin; Pakistan and China don't.
- [ ] Biggest pages (India, Rajasthan, Uttar Pradesh, Russia) pan/zoom smoothly on the iPad.
- [ ] Outline can't be moved or deleted by accident (locked).
- [ ] Apple Pencil writes; finger pans.
- [ ] Notes survive: closing the tab, killing the app, restarting the iPad.
- [ ] Zoom to 400%: outline and handwriting still sharp.
- [ ] Export SVG/PDF is sharp when zoomed.
- [ ] Airplane mode: search, open a cached place, write, save.
- [ ] District counts spot-checked against LGD for the states he studies most.
