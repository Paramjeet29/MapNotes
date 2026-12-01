# Map outlines for the map-notes app

One vector outline file per place, ready to draw in Excalidraw. Everything is GeoJSON (longitude/latitude), so it stays sharp at any zoom.

## What's inside

```
out/
  places.json                         search list for the app (about 1,070 places)
  regions/<id>.geojson                World, 6 continents and South Asia: coastline, country lines, country names
  countries/<id>.geojson              248 countries: outline, province lines, province names
                                      (India from official Indian data, with state lines)
  states/<id>.geojson                 36 Indian states/UTs, outline + district lines
  districts/<state-id>/<id>.geojson   781 districts, one outline each
build.py                              builds India, its states and districts (Python)
build-world.mjs                       builds the World, continents and countries (Node)

Other countries' provinces aren't separate files: their lines and names are inside each country's
file, and the app finds a province's own outline online when someone searches for it.
```

Run `build.py` first (it rewrites everything), then `node map-outlines/build-world.mjs` from the repo
root. The world build leaves India's files alone. It downloads its sources into `.sources/` (not
committed) the first time, then takes under a minute.

### places.json
Each entry:
```json
{"id":"in-rajasthan","name":"Rajasthan","type":"state","parent":"India",
 "file":"states/in-rajasthan.geojson","bbox":[69.48,23.06,78.27,30.20],"points":4889}
```
`type` is `region` (World, continents), `country`, `state` (India's states, and other countries' provinces) or `district`. Countries may also have `aliases` (e.g. "People's Republic of China"). Search `name` + `aliases`, then fetch `file`.

Entries from the world build also have:
- `kind`: what the place is called locally ("Province", "Autonomous Region", "Continent", "World map").
- `innerLabel`: what the thin lines inside it are ("Country lines", "State lines", "Province lines").
- `members` (regions): ids of the countries named on the page.
- `version`: the date of the data the file was built from. The app offers "Update outline" on pages
  drawn from older data. Places without it date from `DATA_VERSION` in the app.

Every file has at most ~5,000 points (`POINT_BUDGET` in build.py), so it draws smoothly in Excalidraw on an iPad. Small places keep full detail; big ones (India, Uttar Pradesh, Russia) are simplified just enough.

### Each place file
A FeatureCollection. Every feature has `properties.role`:
- `"outline"`: the place's border (Polygon/MultiPolygon). Draw it bold.
- `"inner"`: internal lines (state lines inside India, district lines inside a state, province lines inside a country, country lines on a continent). Draw them thin or hide them.
- `"label"` (world build only): a Point where a sub-place's name goes, with `name`, `id` and `area`
  (its biggest piece, in square degrees, for sizing the text).

## Sources

| What | Source | Boundary view |
|---|---|---|
| India, states, districts | github.com/datta07/INDIAN-SHAPEFILES | Official Indian boundaries (J&K and Ladakh include PoK, Gilgit-Baltistan, Aksai Chin) |
| Other countries, World, continents | Natural Earth `ne_10m_admin_0_countries_ind` (India point of view) | Neighbours drawn per India's official view |
| Provinces of other countries | Natural Earth `ne_10m_admin_1_states_provinces` (public domain) | Cut to India's view of each country |
| Nepal's provinces | geoBoundaries gbOpen NPL ADM1, **CC BY 3.0 IGO** (credit: "geoBoundaries, www.geoboundaries.org") | Cut to India's view |
| Bangladesh's divisions | geoBoundaries gbOpen BGD ADM1, CC0 | Cut to India's view |

Changes made by build-world.mjs:
- Every province is cut to its country's outline as India shows it, so Gilgit-Baltistan and Azad
  Kashmir aren't shown as Pakistani provinces, and Aksai Chin isn't part of Xinjiang.
- Countries whose Natural Earth units are much finer than what's taught are merged up: the UK into its
  4 nations; Italy, France, Spain and the Philippines into regions; Sri Lanka into its 9 provinces;
  Slovenia, Latvia, Uganda, Malta, North Macedonia and Kosovo into their regions (`MERGE_BY`).
- Pakistan: F.A.T.A. merged into Khyber Pakhtunkhwa (2018).
- Afghanistan: the two provinces Natural Earth names "Parwan" and "Urozgan" a second time are
  Panjshir and Daykundi.
- Nepal (7 provinces, current names Koshi and Madhesh) and Bangladesh (8 divisions) from geoBoundaries,
  because Natural Earth still has Nepal's old 14 zones and Bangladesh before Mymensingh.
- Continent pages leave out far-off islands (France's Antarctic islands on Africa, Easter Island on
  South America) and take in overseas pieces where they belong (French Guiana on South America).
  Europe is cut at 70°E. Islands under 50 km² (300 km² on the World) are left off these pages only.

Changes made by build.py:
- Dadra & Nagar Haveli and Daman & Diu merged into one UT (2020 merger).
- 28 unnamed inter-state "disputed" slivers and one stray "Island" piece left out of the district files.
- Rajasthan: the 9 districts abolished in December 2024 (Dudu, Kekri, Shahpura, Neem Ka Thana, Gangapur City, Jaipur Rural, Jodhpur Rural, Anupgarh, Sanchore) merged back into the district each was carved from → 41 districts. Approximate where an abolished district took land from two districts.
- 20 state outlines (e.g. Gujarat, Uttar Pradesh, Lakshadweep) are built from their districts, because the source state file was much coarser (Lakshadweep had only 2 islands).
- Short country names for search: "China", "United States".
- Names converted from UPPERCASE to normal case.

## Known data gaps — check before relying on them

- **District lists may lag behind real changes.** Rajasthan is fixed; other states are not verified. Check against the government's Local Government Directory (lgdirectory.gov.in) and add merges to `DISTRICT_MERGES` in build.py.
- **Delhi** includes a "Nazul" area listed as a district by the source.
- **Provinces of other countries** are Natural Earth's, which lag in places (it's checked and fixed for
  India's neighbours, see above). Merges and renames go in `MERGE_BY`, `MERGE_INTO` and `OVERRIDES` in
  build-world.mjs. Some countries still use Natural Earth's own units (e.g. counties, parishes).
- **Credit for Nepal:** its provinces are CC BY 3.0 IGO, so the app or its about page should say
  "Nepal provinces: geoBoundaries (www.geoboundaries.org)" before it's shared publicly.
- For the final official version, download the free Survey of India "Administrative Boundary Database" (onlinemaps.surveyofindia.gov.in, product OVSF/1M/7), convert it to GeoJSON, point `STATES_SRC` / `DISTRICTS_SRC` in `build.py` at it, and re-run.

## Rebuilding

```
npm i -g mapshaper
python3 build.py                     # India (needs the INDIAN-SHAPEFILES source)
node map-outlines/build-world.mjs    # everything else (from the repo root; mapshaper is a dev dependency)
```
Detail: `POINT_BUDGET` (default 5000) and `RES_STEPS` in build.py and build-world.mjs. Raise the budget for more detail, lower it for lighter files.

## In the app

1. Load `places.json` once and search it as the user types.
2. Fetch the chosen file and project it: Mercator for countries and below, Equal Earth for regions
   (the app does this itself in `web/src/lib/projection.ts`, not with d3-geo).
3. Turn each ring into an Excalidraw `line` element (locked), so the outline stays vector and can't be moved.
4. Save the Excalidraw scene (outline + notes) as a note on that place; a place can have several notes.
