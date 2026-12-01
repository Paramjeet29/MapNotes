import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { largestPolygon, projectionFor, ringsFrom, SIZE, type PlaceFile } from "./geojson";
import { crossesAntimeridian, fitProjection, project } from "./projection";

const file = (path: string): PlaceFile =>
  JSON.parse(readFileSync(new URL(`../../../map-outlines/out/${path}`, import.meta.url), "utf8"));

function extent(rings: { pts: [number, number][] }[]) {
  const xs = rings.flatMap((r) => r.pts.map((p) => p[0]));
  const ys = rings.flatMap((r) => r.pts.map((p) => p[1]));
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

describe("projection", () => {
  it("fits a place into the square, centred, north up", () => {
    const p = fitProjection([
      [70, 20],
      [80, 30],
    ]);
    const [xw, ys] = project(p, 70, 20); // south-west corner
    const [xe, yn] = project(p, 80, 30); // north-east corner
    expect(yn).toBeLessThan(ys); // north is up
    expect(xe).toBeGreaterThan(xw);
    expect(Math.max(xe - xw, ys - yn)).toBeCloseTo(SIZE, 0);
    expect((xw + xe) / 2).toBeCloseTo(SIZE / 2, 0);
    expect((yn + ys) / 2).toBeCloseTo(SIZE / 2, 0);
  });

  it("spots places that cross the 180° line", () => {
    expect(crossesAntimeridian([-180, 41, 180, 81])).toBe(true);
    expect(crossesAntimeridian([68, 6, 97, 37])).toBe(false);
  });

  it("keeps the poles finite", () => {
    const p = fitProjection([
      [-180, -90],
      [180, -60],
    ]);
    expect(project(p, 0, -90).every(Number.isFinite)).toBe(true);
  });
});

describe("place files → rings", () => {
  it.each(["countries/in.geojson", "states/in-rajasthan.geojson", "countries/rus.geojson", "countries/usa.geojson", "countries/nzl.geojson", "countries/ata.geojson"])(
    "%s fills the page without spilling over",
    (path) => {
      const fc = file(path);
      const rings = ringsFrom(fc, projectionFor(fc));
      expect(rings.length).toBeGreaterThan(0);
      const e = extent(rings);
      expect(e.x0).toBeGreaterThanOrEqual(-0.01);
      expect(e.y0).toBeGreaterThanOrEqual(-0.01);
      expect(e.x1).toBeLessThanOrEqual(SIZE + 0.01);
      expect(e.y1).toBeLessThanOrEqual(SIZE + 0.01);
      // The long side touches both edges.
      expect(Math.max(e.x1 - e.x0, e.y1 - e.y0)).toBeGreaterThan(SIZE - 1);
    },
  );

  it("Russia stays in one piece (Chukotka isn't thrown to the far left)", () => {
    const fc = file("countries/rus.geojson");
    const rings = ringsFrom(fc, projectionFor(fc));
    // Russia is much wider than tall; a split Russia would still be, so also check that
    // no single ring jumps more than half the page between neighbouring points.
    for (const r of rings) {
      for (let i = 1; i < r.pts.length; i++) {
        expect(Math.abs(r.pts[i][0] - r.pts[i - 1][0])).toBeLessThan(SIZE / 2);
      }
    }
  });

  it("India has a bold outline and thin state lines", () => {
    const fc = file("countries/in.geojson");
    const rings = ringsFrom(fc, projectionFor(fc));
    expect(rings.some((r) => r.role === "outline" && r.closed)).toBe(true);
    expect(rings.some((r) => r.role === "inner" && !r.closed)).toBe(true);
  });

  it("closed rings end where they start (so Excalidraw fills them)", () => {
    const fc = file("states/in-rajasthan.geojson");
    for (const r of ringsFrom(fc, projectionFor(fc)).filter((r) => r.closed)) {
      expect(r.pts.at(-1)).toEqual(r.pts[0]);
    }
  });

  it("keeps the page light: every point is rounded to 0.01", () => {
    const fc = file("states/in-rajasthan.geojson");
    const r = ringsFrom(fc, projectionFor(fc))[0];
    const rounded = (v: number) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
    expect(r.pts.every(([x, y]) => rounded(x) && rounded(y))).toBe(true);
  });

  it("finds a district's main piece inside its state's page", () => {
    const state = file("states/in-rajasthan.geojson");
    const proj = projectionFor(state);
    const poly = largestPolygon(file("districts/in-rajasthan/in-rajasthan-jaipur.geojson"), proj);
    expect(poly).not.toBeNull();
    const xs = poly![0].map((p) => p[0]);
    expect(Math.min(...xs)).toBeGreaterThan(0);
    expect(Math.max(...xs)).toBeLessThan(SIZE);
  });
});
