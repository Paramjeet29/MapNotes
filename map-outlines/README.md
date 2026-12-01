# Map outlines for the map-notes app

One vector outline file per place, ready to draw in Excalidraw. Everything is GeoJSON (longitude/latitude), so it stays sharp at any zoom.

## What's inside

```
out/
  places.json                         search list for the app (1,065 places)
  countries/<id>.geojson              248 countries (+ India from official Indian data)
  states/<id>.geojson                 36 Indian states/UTs, outline + district lines
  districts/<state-id>/<id>.geojson   781 districts, one outline each
build.py                              script that rebuilt all of this
```

### places.json
Each entry:
```json
{"id":"in-rajasthan","name":"Rajasthan","type":"state","parent":"India",
 "file":"states/in-rajasthan.geojson","bbox":[69.48,23.06,78.27,30.20],"points":4889}
```
`type` is `country`, `state` or `district`. Countries may also have `aliases` (e.g. "People's Republic of China"). Search `name` + `aliases`, then fetch `file`.

Every file has at most ~5,000 points (`POINT_BUDGET` in build.py), so it draws smoothly in Excalidraw on an iPad. Small places keep full detail; big ones (India, Uttar Pradesh, Russia) are simplified just enough.

### Each place file
A FeatureCollection. Every feature has `properties.role`:
- `"outline"`: the place's border (Polygon/MultiPolygon). Draw it bold.
- `"inner"`: internal lines (state lines inside India, district lines inside a state). Draw them thin or hide them.

## Sources

| What | Source | Boundary view |
|---|---|---|
| India, states, districts | github.com/datta07/INDIAN-SHAPEFILES | Official Indian boundaries (J&K and Ladakh include PoK, Gilgit-Baltistan, Aksai Chin) |
| Other countries | Natural Earth `ne_10m_admin_0_countries_ind` (India point of view) | Neighbours drawn per India's official view |

Changes made while building:
- Dadra & Nagar Haveli and Daman & Diu merged into one UT (2020 merger).
- 28 unnamed inter-state "disputed" slivers and one stray "Island" piece left out of the district files.
- Rajasthan: the 9 districts abolished in December 2024 (Dudu, Kekri, Shahpura, Neem Ka Thana, Gangapur City, Jaipur Rural, Jodhpur Rural, Anupgarh, Sanchore) merged back into the district each was carved from → 41 districts. Approximate where an abolished district took land from two districts.
- 20 state outlines (e.g. Gujarat, Uttar Pradesh, Lakshadweep) are built from their districts, because the source state file was much coarser (Lakshadweep had only 2 islands).
- Short country names for search: "China", "United States".
- Names converted from UPPERCASE to normal case.

## Known data gaps — check before relying on them

- **District lists may lag behind real changes.** Rajasthan is fixed; other states are not verified. Check against the government's Local Government Directory (lgdirectory.gov.in) and add merges to `DISTRICT_MERGES` in build.py.
- **Delhi** includes a "Nazul" area listed as a district by the source.
- For the final official version, download the free Survey of India "Administrative Boundary Database" (onlinemaps.surveyofindia.gov.in, product OVSF/1M/7), convert it to GeoJSON, point `STATES_SRC` / `DISTRICTS_SRC` in `build.py` at it, and re-run.

## Rebuilding

```
npm i -g mapshaper
python3 build.py
```
Detail: `POINT_BUDGET` (default 5000) and `RES_STEPS` in build.py. Raise the budget for more detail, lower it for lighter files.

## In the app

1. Load `places.json` once and search it as the user types.
2. Fetch the chosen file, project the coordinates with `d3-geo` (`geoMercator().fitSize([w,h], fc)`).
3. Turn each ring into an Excalidraw `line` element (locked), so the outline stays vector and can't be moved.
4. Save the Excalidraw scene (outline + notes) under the place `id`.
