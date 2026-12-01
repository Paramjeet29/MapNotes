#!/usr/bin/env python3
"""Build per-place outline files for the map-notes app.

Inputs (paths set below):
  - India states & districts (official Indian boundaries): datta07/INDIAN-SHAPEFILES
  - World countries, India point of view: Natural Earth ne_10m_admin_0_countries_ind

Outputs (in ./out):
  places.json                       search index: id, name, type, parent, file, bbox, points
  countries/<id>.geojson            one country outline
  states/<id>.geojson               state outline + its district lines
  districts/<state-id>/<id>.geojson one district outline

Every outline is vector GeoJSON (lon/lat). Each file is simplified as little as
possible while staying under POINT_BUDGET points, so it draws smoothly in
Excalidraw on an iPad. Needs: node + mapshaper (npm i -g mapshaper).

To swap in Survey of India data later, point STATES_SRC / DISTRICTS_SRC at the
converted files and adjust the field names in clean_india().
"""
import json, os, re, subprocess, tempfile, shutil
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = "/home/claude/src"
STATES_SRC = f"{SRC}/INDIAN-SHAPEFILES/INDIA/INDIA_STATES.geojson"
DISTRICTS_SRC = f"{SRC}/INDIAN-SHAPEFILES/INDIA/INDIA_DISTRICTS.geojson"
COUNTRIES_SRC = f"{SRC}/ne_ind.geojson"
OUT = os.path.join(HERE, "out")
TMP = tempfile.mkdtemp()

POINT_BUDGET = 5000                       # max points per file (outline + inner lines)
RES_STEPS = [2400, 1800, 1400, 1000, 800, 600, 450, 300]  # tried from most to least detail
PREC = "0.00001"                          # ~1 m coordinate precision

# Districts abolished after the source data was made: merged back into the
# district they were carved from. (state key, district as in source) -> parent.
DISTRICT_MERGES = {
    # Rajasthan cabinet decision, 28 Dec 2024: 50 -> 41 districts
    ("RAJASTHAN", "DUDU"): "JAIPUR",
    ("RAJASTHAN", "JAIPUR(GRAMIN)"): "JAIPUR",
    ("RAJASTHAN", "JODHPUR GRAMIN"): "JODHPUR",
    ("RAJASTHAN", "KEKRI"): "AJMER",
    ("RAJASTHAN", "SHAHPURA"): "BHILWARA",
    ("RAJASTHAN", "NEEM-KA-THANA"): "SIKAR",
    ("RAJASTHAN", "GANGAPURCITY"): "SAWAI MADHOPUR",
    ("RAJASTHAN", "ANOOPGARH"): "GANGANAGAR",
    ("RAJASTHAN", "SANCHORE"): "JALOR",
}

NAME_FIX = {"CHN": "China", "USA": "United States"}  # short names people search for

SMALL = {"and", "of", "the", "&"}
FIX = {"Dnh": "DNH", "Dd": "DD", "Ii": "II"}


def nice(s):
    s = re.sub(r"\s+", " ", (s or "").strip())
    words = []
    for i, w in enumerate(s.lower().split(" ")):
        w2 = w if (i and w in SMALL) else "-".join(p.capitalize() for p in w.split("-"))
        words.append(FIX.get(w2, w2))
    return " ".join(words)


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower().replace("&", "and")).strip("-")


def ms(*args):
    r = subprocess.run(["mapshaper", *args, "-quiet"], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr)


def load(p):
    with open(p) as f:
        return json.load(f)


def save(p, obj):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w") as f:
        json.dump(obj, f, separators=(",", ":"))


def coords(fc):
    out = []
    def walk(c):
        if isinstance(c[0], (int, float)):
            out.append(c)
        else:
            for k in c: walk(k)
    for f in fc["features"]:
        if f.get("geometry"): walk(f["geometry"]["coordinates"])
    return out


def bbox(fc):
    c = coords(fc)
    xs, ys = [p[0] for p in c], [p[1] for p in c]
    return [round(min(xs), 4), round(min(ys), 4), round(max(xs), 4), round(max(ys), 4)]


def feats(g, role, name=None):
    props = {"role": role, **({"name": name} if name else {})}
    return [{"type": "Feature", "properties": props, "geometry": x["geometry"]}
            for x in g["features"] if x.get("geometry")]


def simplify(src, out, res, filt=None, extra=()):
    args = [src]
    if filt: args += ["-filter", filt]
    args += ["-simplify", f"resolution={res}x{res}", "keep-shapes", *extra,
             "-o", out, "format=geojson", f"precision={PREC}"]
    ms(*args)
    g = load(out)
    if g.get("type") == "GeometryCollection":  # mapshaper writes this when no fields
        g = {"features": [{"geometry": x} for x in g["geometries"]]}
    return g


def within_budget(make):
    """make(res) -> FeatureCollection. Use the most detail that fits POINT_BUDGET."""
    fc = None
    for res in RES_STEPS:
        fc = make(res)
        if len(coords(fc)) <= POINT_BUDGET:
            break
    return fc


# ---------- India: clean names ----------
STATE_ALIAS = {  # district-file state name -> states-file name
    "JAMMU AND KASHMIR": "JAMMU & KASHMIR",
    "ANDAMAN AND NICOBAR ISLANDS": "ANDAMAN & NICOBAR",
    "DADRA & NAGAR HAVELI & DAMAN & DIU": "DNHDD",
}
STATE_NAME = {
    "DNHDD": "Dadra and Nagar Haveli and Daman and Diu",
    "ANDAMAN & NICOBAR": "Andaman and Nicobar Islands",
    "JAMMU & KASHMIR": "Jammu and Kashmir",
}


def clean_india():
    st = load(STATES_SRC)
    for f in st["features"]:
        n = f["properties"]["STNAME"]
        if n in ("DAMAN & DIU", "DADRA & NAGAR HAVELI"):  # merged into one UT in 2020
            n = "DNHDD"
        f["properties"] = {"key": n, "nm": STATE_NAME.get(n, nice(n))}
    save(f"{TMP}/st_raw.json", st)
    ms(f"{TMP}/st_raw.json", "-dissolve", "key", "copy-fields=nm",
       "-o", f"{TMP}/states.json")

    dt = load(DISTRICTS_SRC)
    keep = []
    for f in dt["features"]:
        p = f["properties"]
        if not p.get("state") or not p.get("district") or p["district"] == "ISLAND":
            continue  # unnamed inter-state slivers / stray island piece
        key = STATE_ALIAS.get(p["state"], p["state"])
        d = DISTRICT_MERGES.get((key, p["district"].upper()), p["district"])
        f["properties"] = {"key": key, "nm": nice(d)}
        keep.append(f)
    dt["features"] = keep
    save(f"{TMP}/d_raw.json", dt)
    ms(f"{TMP}/d_raw.json", "-dissolve2", "key,nm", "gap-fill-area=20km2",
       "-filter-islands", "min-area=0.02km2", "remove-empty", "-o", f"{TMP}/districts.json")
    return load(f"{TMP}/states.json"), load(f"{TMP}/districts.json")


# ---------- per-file builders ----------
def build_state(feat):
    key, name = feat["properties"]["key"], feat["properties"]["nm"]
    sid = "in-" + slug(name)
    k = json.dumps(key)
    sub = f"{TMP}/{sid}-districts.json"
    save(sub, {"type": "FeatureCollection",
               "features": [f for f in DISTRICTS["features"] if f["properties"]["key"] == key]})

    # A few state outlines in the source are much coarser than their districts
    # (e.g. Lakshadweep keeps 2 of its islands). Use the districts' union there.
    probe = simplify(f"{TMP}/states.json", f"{TMP}/{sid}-p.json", RES_STEPS[0], f"key=={k}")
    union = simplify(sub, f"{TMP}/{sid}-u.json", RES_STEPS[0], None, ["-dissolve"])
    from_districts = len(coords(probe)) < 0.3 * len(coords(union))

    def make(res):
        if from_districts:
            o = simplify(sub, f"{TMP}/{sid}-o.json", res, None, ["-dissolve"])
        else:
            o = simplify(f"{TMP}/states.json", f"{TMP}/{sid}-o.json", res, f"key=={k}")
        try:
            l = simplify(sub, f"{TMP}/{sid}-l.json", res, None, ["-innerlines"])
        except RuntimeError:
            l = {"features": []}  # single-district states have no inner lines
        return {"type": "FeatureCollection",
                "features": feats(o, "outline", name) + feats(l, "inner")}

    fc = within_budget(make)
    if from_districts:
        print("state outline from districts:", name)
    path = f"states/{sid}.geojson"
    save(f"{OUT}/{path}", fc)
    places = [{"id": sid, "name": name, "type": "state", "parent": "India",
               "file": path, "bbox": bbox(fc), "points": len(coords(fc))}]

    for dname in sorted({f["properties"]["nm"] for f in load(sub)["features"]}):
        did = f"{sid}-{slug(dname)}"
        dfc = within_budget(lambda res: {"type": "FeatureCollection", "features": feats(
            simplify(sub, f"{TMP}/{did}.json", res, f"nm=={json.dumps(dname)}",
                     ["-dissolve"]), "outline", dname)})
        dp = f"districts/{sid}/{did}.geojson"
        save(f"{OUT}/{dp}", dfc)
        places.append({"id": did, "name": dname, "type": "district", "parent": name,
                       "file": dp, "bbox": bbox(dfc), "points": len(coords(dfc))})
    return places


def build_india():
    def make(res):
        o = simplify(f"{TMP}/states.json", f"{TMP}/india-o.json", res, None, ["-dissolve"])
        l = simplify(f"{TMP}/states.json", f"{TMP}/india-l.json", res, None, ["-innerlines"])
        return {"type": "FeatureCollection",
                "features": feats(o, "outline", "India") + feats(l, "inner")}
    fc = within_budget(make)
    save(f"{OUT}/countries/in.geojson", fc)
    return {"id": "in", "name": "India", "type": "country", "parent": None,
            "file": "countries/in.geojson", "bbox": bbox(fc), "points": len(coords(fc))}


def build_country(feat):
    p = feat["properties"]
    a3 = p["ADM0_A3"]
    name = NAME_FIX.get(a3) or p.get("NAME_EN") or p["NAME"]
    aliases = sorted({v for v in (p.get("NAME"), p.get("NAME_EN"), p.get("NAME_LONG"),
                                  p.get("FORMAL_EN"), p.get("ABBREV"))
                      if v and v != name})
    cid = slug(a3)
    src = f"{TMP}/c-{cid}-src.json"
    save(src, {"type": "FeatureCollection", "features": [feat]})
    fc = within_budget(lambda res: {"type": "FeatureCollection", "features": feats(
        simplify(src, f"{TMP}/c-{cid}.json", res), "outline", name)})
    if not fc["features"]:
        return None
    path = f"countries/{cid}.geojson"
    save(f"{OUT}/{path}", fc)
    return {"id": cid, "name": name, "aliases": aliases, "type": "country",
            "parent": None, "file": path, "bbox": bbox(fc), "points": len(coords(fc))}


if __name__ == "__main__":
    shutil.rmtree(OUT, ignore_errors=True)
    states, DISTRICTS = clean_india()
    places = [build_india()]
    with ThreadPoolExecutor(8) as ex:
        for ps in ex.map(build_state, states["features"]):
            places += ps
        world = [f for f in load(COUNTRIES_SRC)["features"]
                 if f["properties"]["ADM0_A3"] != "IND"]
        places += [p for p in ex.map(build_country, world) if p]
    order = {"country": 0, "state": 1, "district": 2}
    places.sort(key=lambda p: (order[p["type"]], p["parent"] or "", p["name"]))
    save(f"{OUT}/places.json", places)
    shutil.rmtree(TMP, ignore_errors=True)
    c = {t: sum(p["type"] == t for p in places) for t in order}
    print("done:", c, "max points:", max(p["points"] for p in places))
