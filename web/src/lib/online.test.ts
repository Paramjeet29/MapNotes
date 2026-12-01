import { describe, expect, it } from "vitest";
import { placeKey, searchResultsFrom } from "./onlineData";
import { countPoints, fitToIndia, outlineFromDetails, pointIn, simplify, type Poly } from "./onlineGeo";

// India stands in as a plain square here: 70–90°E, 8–36°N.
const square = (x0: number, y0: number, x1: number, y1: number): Poly => [
  [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ],
];
const INDIA = [square(70, 8, 90, 36)];
const insideIndia = (lon: number, lat: number) => pointIn([lon, lat], INDIA);

/** A circle with n points, for outlines that need simplifying. */
function circle(cx: number, cy: number, r: number, n: number): Poly {
  const ring = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as [number, number];
  });
  return [[...ring, ring[0]]];
}

const result = (over: Record<string, unknown>) => ({
  place_id: "51a1b2c3d4e5f60718293a4b5c6d7e8f90",
  name: "Amsterdam",
  address_line2: "North Holland, Netherlands",
  result_type: "city",
  country_code: "nl",
  lon: 4.9,
  lat: 52.37,
  ...over,
});

describe("search results", () => {
  it("lists places, leaving out streets, postcodes and countries (those are built in)", () => {
    const found = searchResultsFrom(
      {
        results: [
          result({}),
          result({ place_id: "51street000000000", name: "Amsterdamstraat", result_type: "street" }),
          result({ place_id: "51country00000000", name: "Netherlands", result_type: "country" }),
          result({ place_id: "51lake00000000000", name: "IJsselmeer", result_type: "amenity", address_line2: "Netherlands" }),
        ],
      },
      insideIndia,
    );
    expect(found.map((r) => [r.name, r.kind])).toEqual([
      ["Amsterdam", "City"],
      ["IJsselmeer", "Place"],
    ]);
    expect(found[0]).toMatchObject({ context: "North Holland, Netherlands", lon: 4.9, lat: 52.37 });
    // A short id that's safe in the notes API, and the same every time.
    expect(found[0].key).toMatch(/^x-[0-9a-f]{32}$/);
    expect(placeKey(found[0].id)).toBe(found[0].key);
    expect(placeKey("51other")).not.toBe(found[0].key);
  });

  it("says India for places inside India's official boundary that OpenStreetMap puts elsewhere", () => {
    const [gilgit] = searchResultsFrom(
      { results: [result({ name: "Gilgit", address_line2: "Gilgit-Baltistan, Pakistan", country_code: "pk", lon: 74.3, lat: 35.9 })] },
      insideIndia,
    );
    expect(gilgit.context).toBe("India");
  });

  it("copes with an empty or broken answer", () => {
    expect(searchResultsFrom(null, insideIndia)).toEqual([]);
    expect(searchResultsFrom({ results: [{ name: "x" }] }, insideIndia)).toEqual([]);
  });
});

describe("outlines from place details", () => {
  const details = (geometry: unknown, props: Record<string, unknown> = {}) => ({
    features: [
      {
        properties: { feature_type: "details", name: "Amsterdam", address_line2: "North Holland, Netherlands", country_code: "nl", lon: 4.9, lat: 52.37, ...props },
        geometry: geometry as never,
      },
    ],
  });

  it("gives a light outline for a place with a boundary", () => {
    const out = outlineFromDetails(details({ type: "Polygon", coordinates: circle(4.9, 52.37, 0.1, 20000) }), INDIA)!;
    expect(out.name).toBe("Amsterdam");
    expect(out.point).toEqual([4.9, 52.37]);
    const f = out.outline!.features[0];
    expect(f.properties.role).toBe("outline");
    expect(countPoints((f.geometry as { coordinates: Poly[] }).coordinates)).toBeLessThanOrEqual(5000);
  });

  it("shows a place inside India's boundary as a pin, not OpenStreetMap's outline", () => {
    const out = outlineFromDetails(
      details({ type: "Polygon", coordinates: square(74, 35.5, 75, 36) }, { name: "Gilgit", country_code: "pk", lon: 74.3, lat: 35.9 }),
      INDIA,
    )!;
    expect(out.outline).toBeNull();
    expect(out.point).toEqual([74.3, 35.9]);
    expect(out.context).toBe("India");
  });

  it("monuments are pins", () => {
    const out = outlineFromDetails(
      details({ type: "Polygon", coordinates: square(78.04, 27.17, 78.05, 27.18) }, { result_type: "amenity", country_code: "in" }),
      INDIA,
    )!;
    expect(out.outline).toBeNull();
  });

  it("gives nothing for an answer without a shape", () => {
    expect(outlineFromDetails({ features: [] }, INDIA)).toBeNull();
    expect(outlineFromDetails(null, INDIA)).toBeNull();
  });
});

describe("fitToIndia", () => {
  it("leaves places far from India alone", () => {
    const ams = [square(4.7, 52.2, 5.1, 52.5)];
    expect(fitToIndia(ams, INDIA, "nl")).toBe(ams);
  });

  it("takes India's part out of a neighbour's region (as with Xinjiang and Aksai Chin)", () => {
    const out = fitToIndia([square(85, 30, 100, 40)], INDIA, "cn")!;
    expect(pointIn([95, 35], out)).toBe(true); // outside India: kept
    expect(pointIn([88, 33], out)).toBe(false); // inside India: taken out
  });

  it("keeps only India's part of a place OpenStreetMap puts in India", () => {
    const out = fitToIndia([square(85, 30, 100, 40)], INDIA, "in")!;
    expect(pointIn([88, 33], out)).toBe(true);
    expect(pointIn([95, 35], out)).toBe(false);
  });

  it("drops slivers left along the border, keeping real pieces", () => {
    // The second piece lies almost wholly inside India: cutting leaves a 0.0001°-wide strip at
    // 70°E, which goes. The first piece, well outside, stays.
    const out = fitToIndia([square(50, 10, 60, 20), square(69.9999, 10, 75, 11)], INDIA, "pk")!;
    expect(out).toHaveLength(1);
    expect(pointIn([55, 15], out)).toBe(true);
  });

  it("gives nothing when the whole place is inside India but listed elsewhere", () => {
    expect(fitToIndia([square(74, 35, 75, 35.5)], INDIA, "pk")).toBeNull();
  });
});

describe("simplify", () => {
  it("fits the point budget and keeps the shape", () => {
    const out = simplify([circle(0, 0, 1, 30000)], 5000);
    expect(countPoints(out)).toBeLessThanOrEqual(5000);
    expect(pointIn([0, 0], out)).toBe(true);
    expect(pointIn([0, 0.98], out)).toBe(true);
  });

  it("drops islands too small to see, keeps big ones", () => {
    const out = simplify([circle(0, 0, 1, 100), circle(5, 5, 0.0001, 10), circle(3, 0, 0.5, 100)]);
    expect(out).toHaveLength(2);
  });
});

describe("where a pin goes", async () => {
  const { readFileSync } = await import("node:fs");
  const { placeAt } = await import("./locate");
  const all = JSON.parse(readFileSync(new URL("../../../map-outlines/out/places.json", import.meta.url), "utf8"));
  // Map files come from disk here instead of the network.
  globalThis.fetch = (async (url: string) =>
    new Response(readFileSync(new URL(`../../../map-outlines/out/${String(url).replace(/^\/maps\//, "")}`, import.meta.url)))) as never;

  it("a point in India goes on its district", async () => {
    expect((await placeAt(all, 70.91, 26.92, "Rajasthan, India"))?.id).toBe("in-rajasthan-jaisalmer");
  });

  it("a point on a border goes to the country the search names", async () => {
    expect((await placeAt(all, 86.925, 27.988, "Khumbupasanglahmu, Solukhumbu, Nepal"))?.id).toBe("npl");
  });

  it("a point abroad goes on its country", async () => {
    expect((await placeAt(all, 135.77, 35.01, "Kyoto Prefecture, Japan"))?.id).toBe("jpn");
  });
});
