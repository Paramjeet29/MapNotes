#!/usr/bin/env node
// Builds the world part of the map data, the way build.py built India's:
//
//   regions/<id>.geojson               World and the continents: coastline, country lines, country names
//   countries/<id>.geojson             every country but India: outline, province lines, province names
//   places.json                        the search list, with all of the above added
//
// India and its states and districts are left exactly as build.py made them (official Indian
// boundaries). Run from the repo root:  node map-outlines/build-world.mjs
//
// Sources (Natural Earth, public domain), downloaded into map-outlines/.sources/ when missing:
//   ne_10m_admin_0_countries_ind      countries as India officially shows them
//   ne_10m_admin_1_states_provinces   states and provinces (each country's own view)
//
// Provinces are cut to India's view of their country, so a province that India shows as part of
// India (Gilgit-Baltistan, Azad Kashmir) or a piece of one (Aksai Chin from Xinjiang) drops out.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import mapshaper from "mapshaper";
import polylabel from "polylabel";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, ".sources");
const OUT = join(HERE, "out");
const NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson";

/** Places rebuilt here carry this, so the app offers "Update outline" on pages made from older data. */
const VERSION = "2026-12-02";
const POINT_BUDGET = 5000; // per file, as in build.py: smooth in Excalidraw on an iPad
const REGION_BUDGET = { world: 20000, other: 15000 };
const RES_STEPS = [2400, 1800, 1400, 1000, 800, 600, 450, 300, 200, 150];
const PREC = "precision=0.00001";

// ---------- fixes to the province data ----------

// Countries whose Natural Earth units are much finer than what's taught: merged into the
// grouping in this field. GBR's gu_a3 is England, Scotland, Wales, Northern Ireland.
const MERGE_BY = {
  GBR: "gu_a3",
  ITA: "region",
  FRA: "region",
  ESP: "region",
  PHL: "region",
  SVN: "region",
  LVA: "region",
  UGA: "region",
  MLT: "region",
  MKD: "region",
  KOS: "region",
  // Natural Earth has Sri Lanka's 25 districts; its 9 provinces are in the region field.
  LKA: "region",
};
// English names for groups whose field holds a code or a local name.
const GROUP_NAME = {
  GBR: { ENG: "England", SCT: "Scotland", WLS: "Wales", NIR: "Northern Ireland" },
  LKA: {
    "Basnāhira paḷāta": "Western",
    "Madhyama paḷāta": "Central",
    "Dakuṇu paḷāta": "Southern",
    "Uturu paḷāta": "Northern",
    "Næ̆gĕnahira paḷāta": "Eastern",
    "Vayamba paḷāta": "North Western",
    "Uturumæ̆da paḷāta": "North Central",
    "Ūva paḷāta": "Uva",
    "Sabaragamuva paḷāta": "Sabaragamuwa",
  },
};
const GROUP_KIND = { GBR: "Country", ESP: "Autonomous community", LKA: "Province" };

// Pakistan merged its tribal areas into Khyber Pakhtunkhwa in 2018.
const MERGE_INTO = { PAK: { "Federally Administered Tribal Areas": "Khyber Pakhtunkhwa" } };

// Where Natural Earth is out of date, the provinces come from geoBoundaries instead
// (geoboundaries.org; Nepal CC BY 3.0 IGO, Bangladesh CC0). Names fixed to the current ones.
const GB = "https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen";
const OVERRIDES = {
  // Nepal: 7 provinces since 2015, not the 14 old zones.
  NPL: {
    kind: "Province",
    names: { Biratnagar: "Koshi", Janakpur: "Madhesh", Sudurpaschim: "Sudurpashchim" },
  },
  // Bangladesh: 8 divisions since Mymensingh was split off in 2015.
  BGD: {
    kind: "Division",
    names: { Chittagong: "Chattogram", Rajshani: "Rajshahi", Barisal: "Barishal" },
  },
};

// Short names people search for (same as build.py).
const NAME_FIX = { CHN: "China", USA: "United States" };

// ---------- continents ----------

// Natural Earth's CONTINENT field, plus countries drawn on more than one continent's page.
//   box     [west, south, east, north]: only pieces whose middle is inside are drawn, so a
//           far-off island (Easter Island, France's Antarctic islands) doesn't shrink the map.
//           An east edge past 180 wraps across the Pacific.
//   donors  other countries' pieces inside the box (French Guiana is part of France in the data;
//           without it South America has a hole). Drawn and lined, not named.
//   clip    cut along the box instead: Europe ends at the Urals rather than running across Siberia.
const CONTINENTS = [
  { id: "asia", name: "Asia", continent: "Asia", also: ["RUS"] },
  { id: "africa", name: "Africa", continent: "Africa", box: [-26, -48, 64, 38], donors: ["FRA", "ESP", "PRT"] },
  { id: "europe", name: "Europe", continent: "Europe", also: ["TUR", "CYP", "GEO", "ARM", "AZE", "KAZ"], clip: [-32, 34, 70, 82] },
  { id: "north-america", name: "North America", continent: "North America", box: [170, 5, 350, 84], donors: ["FRA", "NLD"] },
  { id: "south-america", name: "South America", continent: "South America", box: [-92, -60, -30, 15], donors: ["FRA"] },
  { id: "oceania", name: "Oceania", continent: "Oceania", box: [110, -56, 240, 30], donors: ["USA"] },
  // India and its neighbours, asked about often in exams. A region, not a continent: its own list.
  // The Maldives are all small atolls, so islands are kept down to 1 km² here.
  {
    id: "south-asia",
    name: "South Asia",
    list: ["IND", "PAK", "NPL", "BGD", "LKA", "BTN", "AFG", "MDV", "MMR"],
    kind: "Region",
    minArea: "1km2",
    aliases: ["SAARC", "Indian subcontinent", "India and neighbours"],
  },
];
// "Seven seas" countries go to the continent of their UN region.
const SEVEN_SEAS_TO = { Africa: "Africa", Asia: "Asia", Europe: "Europe", Oceania: "Oceania" };

// ---------- helpers ----------

async function source(name, url = `${NE}/${name}.geojson`) {
  const path = join(SRC, `${name}.geojson`);
  if (!existsSync(path)) {
    mkdirSync(SRC, { recursive: true });
    console.log(`downloading ${name}…`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

const fc = (features) => ({ type: "FeatureCollection", features });

/** Runs mapshaper on in-memory GeoJSON; returns the output as a FeatureCollection. */
async function ms(cmd, inputs) {
  const out = await mapshaper.applyCommands(`${cmd} -o out.json format=geojson ${PREC}`, inputs);
  const g = JSON.parse(String(out["out.json"]));
  // mapshaper writes a GeometryCollection when there are no attribute fields.
  return g.type === "GeometryCollection" ? fc(g.geometries.map((geometry) => ({ type: "Feature", properties: {}, geometry }))) : g;
}

const simplify = (input, res, extra = "") =>
  ms(`-i in.json -simplify resolution=${res}x${res} keep-shapes ${extra}`, { "in.json": input });

function* positions(g) {
  if (!g) return;
  if (g.type === "Point") yield g.coordinates;
  else if (g.type === "LineString") yield* g.coordinates;
  else if (g.type === "Polygon" || g.type === "MultiLineString") for (const r of g.coordinates) yield* r;
  else if (g.type === "MultiPolygon") for (const p of g.coordinates) for (const r of p) yield* r;
}
const countPoints = (c) =>
  c.features.reduce((n, f) => n + (f.geometry?.type === "Point" ? 0 : [...positions(f.geometry)].length), 0);

function bbox(c) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of c.features) {
    if (f.geometry?.type === "Point") continue;
    for (const [x, y] of positions(f.geometry)) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return [x0, y0, x1, y1].map((v) => Math.round(v * 1e4) / 1e4);
}

const polygonsOf = (g) => (!g ? [] : g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []);

function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(a / 2);
}
/** Area in square degrees (holes taken out). Only used to compare pieces of the same place. */
const polyArea = (p) => ringArea(p[0]) - p.slice(1).reduce((s, r) => s + ringArea(r), 0);
const area = (g) => polygonsOf(g).reduce((s, p) => s + polyArea(p), 0);

/** Where a name goes: the point deepest inside the biggest piece, and that piece's size. */
function labelSpot(g) {
  let best = null;
  for (const p of polygonsOf(g)) if (!best || polyArea(p) > polyArea(best)) best = p;
  if (!best) return null;
  // polylabel on a locally flattened copy, so east-west isn't stretched near the poles.
  const lat0 = best[0].reduce((s, c) => s + c[1], 0) / best[0].length;
  const kx = Math.cos((lat0 * Math.PI) / 180) || 1e-6;
  const flat = best.map((r) => r.map(([x, y]) => [x * kx, y]));
  const [x, y] = polylabel(flat, 0.01);
  return { lon: Math.round((x / kx) * 1e4) / 1e4, lat: Math.round(y * 1e4) / 1e4, area: Math.round(polyArea(best) * 1e4) / 1e4 };
}

const labelFeature = (name, id, spot) => ({
  type: "Feature",
  properties: { role: "label", name, id, area: spot.area },
  geometry: { type: "Point", coordinates: [spot.lon, spot.lat] },
});

const withRole = (c, role, name) =>
  c.features
    .filter((f) => f.geometry)
    .map((f) => ({ type: "Feature", properties: { role, ...(name ? { name } : {}) }, geometry: f.geometry }));

/** Uses the most detail that fits the budget. */
async function withinBudget(make, budget = POINT_BUDGET) {
  let out;
  for (const res of RES_STEPS) {
    out = await make(res);
    if (countPoints(out) <= budget) break;
  }
  return out;
}

const slug = (s) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function save(rel, data) {
  const path = join(OUT, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data));
}

// ---------- provinces ----------

/** One country's provinces, merged and renamed where needed, before cutting to India's view. */
function prepareProvinces(a3, features) {
  const by = MERGE_BY[a3];
  const into = MERGE_INTO[a3];
  const out = [];
  for (const f of features) {
    const p = f.properties;
    let name = p.name_en || p.name || p.woe_name || p.gn_name || p.adm1_code;
    let kind = p.type_en && p.type_en !== "null" ? p.type_en.split("|")[0] : "Province";
    let key = p.adm1_code;
    if (by && p[by]) {
      key = `${by}:${p[by]}`;
      name = GROUP_NAME[a3]?.[p[by]] ?? p[by];
      kind = GROUP_KIND[a3] ?? "Region";
    } else if (into) {
      // Group by name, so a unit renamed to another's name melts into it.
      name = into[name] ?? name;
      key = `name:${name}`;
    }
    const others = [p.gn_name, p.woe_name].filter(Boolean).map((n) => n.replace(/^Wilayat-e /, ""));
    out.push({ type: "Feature", properties: { key, name, kind, others }, geometry: f.geometry });
  }
  // Natural Earth gives a couple of provinces another one's name: Afghanistan has "Parwan"
  // twice (one is Panjshir) and "Urozgan" twice (one is Daykundi). Where a name is shared by
  // different units, a unit whose other names say something else takes that name.
  const keysByName = new Map();
  for (const f of out) {
    const { key, name } = f.properties;
    if (!keysByName.has(name)) keysByName.set(name, new Set());
    keysByName.get(name).add(key);
  }
  for (const f of out) {
    const pr = f.properties;
    if (keysByName.get(pr.name).size < 2) continue;
    const other = pr.others.find((n) => n !== pr.name && !keysByName.has(n));
    if (other) pr.name = other;
  }
  return fc(out.map((f) => ({ ...f, properties: { key: f.properties.key, name: f.properties.name, kind: f.properties.kind } })));
}

/** Provinces from geoBoundaries, shaped like Natural Earth's so the rest of the build is the same. */
async function overrideProvinces(a3) {
  const o = OVERRIDES[a3];
  const src = await source(`gb-${a3}-ADM1`, `${GB}/${a3}/ADM1/geoBoundaries-${a3}-ADM1.geojson`);
  return src.features.map((f, i) => {
    const name = o.names[f.properties.shapeName] ?? f.properties.shapeName;
    return { ...f, properties: { name_en: name, type_en: o.kind, adm1_code: `${a3}-gb-${i}` } };
  });
}

async function buildCountry(feat, provinces) {
  const p = feat.properties;
  const a3 = p.ADM0_A3;
  const cid = slug(a3);
  const name = NAME_FIX[a3] || p.NAME_EN || p.NAME;
  const aliases = [...new Set([p.NAME, p.NAME_EN, p.NAME_LONG, p.FORMAL_EN, p.ABBREV].filter((v) => v && v !== name))].sort();
  const country = fc([feat]);

  // Provinces: merged, cut to the country as India shows it, slivers dropped.
  let provs = [];
  if (provinces.length > 1) {
    const prepared = prepareProvinces(a3, provinces);
    const before = new Map();
    const merged = await ms("-i p.json -dissolve key copy-fields=name,kind", { "p.json": prepared });
    for (const f of merged.features) before.set(f.properties.key, area(f.geometry));
    const cut = await ms("-i p.json -clip c.json -filter-slivers", { "p.json": merged, "c.json": country });
    provs = cut.features.filter((f) => {
      const a = area(f.geometry);
      return f.geometry && a > 1e-6 && a / (before.get(f.properties.key) || a) > 0.15;
    });
    if (provs.length < 2) provs = [];
  }

  // Ids and labels for the provinces kept.
  const used = new Set();
  for (const f of provs) f.properties.name ||= f.properties.key;
  const kept = provs.map((f) => {
    let id = `${cid}-${slug(f.properties.name) || slug(f.properties.key)}`;
    for (let n = 2; used.has(id); n++) id = `${cid}-${slug(f.properties.name)}-${n}`;
    used.add(id);
    return { id, name: f.properties.name, kind: f.properties.kind, geometry: f.geometry };
  });
  const provFc = fc(kept.map((k) => ({ type: "Feature", properties: { name: k.name }, geometry: k.geometry })));
  const labels = kept.map((k) => ({ k, spot: labelSpot(k.geometry) })).filter((x) => x.spot);

  const file = await withinBudget(async (res) => {
    const outline = withRole(await simplify(country, res), "outline", name);
    const inner = kept.length ? withRole(await simplify(provFc, res, "-innerlines"), "inner") : [];
    return fc([...outline, ...inner]);
  });
  if (!file.features.length) return [];
  file.features.push(...labels.map(({ k, spot }) => labelFeature(k.name, k.id, spot)));
  const path = `countries/${cid}.geojson`;
  save(path, file);

  // The dominant kind names the inner lines: "State lines" for the US, "Province lines" for China.
  const kinds = {};
  for (const k of kept) kinds[k.kind] = (kinds[k.kind] ?? 0) + 1;
  const top = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0]?.[0];
  const innerLabel = kept.length ? `${top && !top.includes(" ") ? top : "Province"} lines` : undefined;

  const places = [
    {
      id: cid,
      name,
      aliases,
      type: "country",
      parent: null,
      file: path,
      bbox: bbox(file),
      points: countPoints(file),
      ...(innerLabel ? { innerLabel } : {}),
      // The province names live in this file; the app shows the Names button for them.
      ...(labels.length ? { hasNames: true } : {}),
      continent: p.CONTINENT,
      version: VERSION,
    },
  ];

  return places;
}

// ---------- world and continents ----------

/** Polygons of a country whose middle lies in the box (lon wraps past 180 for the Pacific). */
function partsInBox(feat, [x0, y0, x1, y1]) {
  const parts = polygonsOf(feat.geometry).filter((poly) => {
    const r = poly[0];
    let lon = r.reduce((s, c) => s + c[0], 0) / r.length;
    const lat = r.reduce((s, c) => s + c[1], 0) / r.length;
    if (x1 > 180 && lon < 0) lon += 360;
    return lon >= x0 && lon <= x1 && lat >= y0 && lat <= y1;
  });
  return parts.length ? { ...feat, geometry: { type: "MultiPolygon", coordinates: parts } } : null;
}

async function buildRegion(spec, countries, names) {
  const inBox = (f) => (spec.box ? partsInBox(f, spec.box) : f);
  const members = countries.filter((f) => spec.members.has(f.properties.ADM0_A3)).map(inBox).filter(Boolean);
  const donors = countries
    .filter((f) => spec.donors?.includes(f.properties.ADM0_A3) && !spec.members.has(f.properties.ADM0_A3))
    .map(inBox)
    .filter(Boolean);
  const layer = fc(
    [...members, ...donors].map((f) => ({
      type: "Feature",
      properties: { a3: f.properties.ADM0_A3, member: spec.members.has(f.properties.ADM0_A3) ? 1 : 0 },
      geometry: f.geometry,
    })),
  );
  // Tiny islands would be specks at this scale; the country pages keep them.
  const minArea = spec.minArea ?? (spec.id === "world" ? "300km2" : "50km2");
  const clip = spec.clip ? `-clip bbox=${spec.clip.join(",")}` : "";
  const ready = await ms(`-i l.json ${clip} -filter-islands min-area=${minArea} remove-empty`, { "l.json": layer });

  const budget = spec.id === "world" ? REGION_BUDGET.world : REGION_BUDGET.other;
  const file = await withinBudget(async (res) => {
    const outline = withRole(await simplify(ready, res, "-dissolve"), "outline", spec.name);
    const inner = withRole(await simplify(ready, res, "-innerlines"), "inner");
    return fc([...outline, ...inner]);
  }, budget);

  const labelled = [];
  for (const f of ready.features) {
    if (!f.properties.member) continue;
    const spot = labelSpot(f.geometry);
    // India keeps the id build.py gave it.
    const id = f.properties.a3 === "IND" ? "in" : slug(f.properties.a3);
    if (spot) {
      file.features.push(labelFeature(names.get(f.properties.a3), id, spot));
      labelled.push(id);
    }
  }
  const path = `regions/${spec.id}.geojson`;
  save(path, file);
  return {
    id: spec.id,
    name: spec.name,
    type: "region",
    kind: spec.kind ?? (spec.id === "world" ? "World map" : "Continent"),
    ...(spec.aliases ? { aliases: spec.aliases } : {}),
    parent: null,
    file: path,
    bbox: bbox(file),
    points: countPoints(file),
    innerLabel: "Country lines",
    members: labelled,
    version: VERSION,
  };
}

// ---------- main ----------

const countriesSrc = await source("ne_10m_admin_0_countries_ind");
const provincesSrc = await source("ne_10m_admin_1_states_provinces");

const old = JSON.parse(readFileSync(join(OUT, "places.json"), "utf8"));
// Keep India, its states and its districts exactly as build.py made them.
const keep = old.filter((p) => p.id === "in" || (p.type === "state" && p.parent === "India") || p.type === "district");
// Province pages are no longer built (the app finds those outlines online); clear any old ones.
rmSync(join(OUT, "provinces"), { recursive: true, force: true });
rmSync(join(OUT, "regions"), { recursive: true, force: true });

const byCountry = new Map();
for (const f of provincesSrc.features) {
  const k = f.properties.adm0_a3;
  if (!byCountry.has(k)) byCountry.set(k, []);
  byCountry.get(k).push(f);
}

const world = countriesSrc.features.filter((f) => f.geometry);
const names = new Map(world.map((f) => [f.properties.ADM0_A3, NAME_FIX[f.properties.ADM0_A3] || f.properties.NAME_EN || f.properties.NAME]));
names.set("IND", "India");

const built = [];
let n = 0;
for (const f of world) {
  if (f.properties.ADM0_A3 === "IND") continue;
  const a3 = f.properties.ADM0_A3;
  const provinces = OVERRIDES[a3] ? await overrideProvinces(a3) : (byCountry.get(a3) ?? []);
  built.push(...(await buildCountry(f, provinces)));
  if (++n % 25 === 0) console.log(`countries: ${n}/${world.length - 1}`);
}

const continentOf = (f) => {
  const c = f.properties.CONTINENT;
  return c === "Seven seas (open ocean)" ? SEVEN_SEAS_TO[f.properties.REGION_UN] : c;
};
const regions = [await buildRegion({ id: "world", name: "World", members: new Set(world.map((f) => f.properties.ADM0_A3)) }, world, names)];
for (const c of CONTINENTS) {
  const members = new Set(
    c.list ?? world.filter((f) => continentOf(f) === c.continent).map((f) => f.properties.ADM0_A3),
  );
  for (const a3 of c.also ?? []) members.add(a3);
  regions.push(await buildRegion({ ...c, members }, world, names));
  console.log(`region: ${c.name}`);
}

// India's country entry gets its continent too, for search and the continent pages.
const india = keep.find((p) => p.id === "in");
if (india) india.continent = "Asia";

const order = { region: 0, country: 1, state: 2, district: 3 };
const places = [...regions, ...keep, ...built].sort(
  (a, b) =>
    order[a.type] - order[b.type] ||
    (a.parent === "India" ? 0 : 1) - (b.parent === "India" ? 0 : 1) ||
    (a.parent ?? "").localeCompare(b.parent ?? "") ||
    a.name.localeCompare(b.name),
);
writeFileSync(join(OUT, "places.json"), JSON.stringify(places));

const count = {};
for (const p of places) count[p.type] = (count[p.type] ?? 0) + 1;
console.log("done:", count, "max points:", Math.max(...places.map((p) => p.points)));
