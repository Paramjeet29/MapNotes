import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { innerLinesName, labelPlaces, norm, placeSubtitle, searchPlaces, type Place } from "./places";

// The real search list, straight from the prepared map data.
const all: Place[] = JSON.parse(
  readFileSync(new URL("../../../map-outlines/out/places.json", import.meta.url), "utf8"),
);
const top = (q: string) => searchPlaces(all, q)[0];
const names = (q: string, n = 10) => searchPlaces(all, q, n).map((p) => p.name);

describe("searchPlaces (the guide's checklist)", () => {
  it.each([
    ["rajasthan", "in-rajasthan"],
    ["china", "chn"],
    ["usa", "usa"],
    ["jaipur", "in-rajasthan-jaipur"],
    ["ladakh", "in-ladakh"],
    ["delhi", "in-delhi"],
    ["India", "in"],
    ["  RAJASTHAN ", "in-rajasthan"],
  ])("%s → %s", (q, id) => {
    expect(top(q)?.id).toBe(id);
  });

  it('"raj" shows Rajasthan first, then Rajkot and the other Raj… places, then the rest', () => {
    const found = names("raj", 20);
    expect(found[0]).toBe("Rajasthan");
    expect(found).toContain("Rajkot");
    // Names starting with "Raj" come before names that only contain it (Kokrajhar).
    const startsAt = found.map((n) => /\braj/i.test(n));
    expect(startsAt.indexOf(false)).toBeGreaterThan(startsAt.lastIndexOf(true));
  });

  it("finds countries by their long names and abbreviations", () => {
    expect(top("People's Republic of China")?.id).toBe("chn");
    expect(top("u.s.a.")?.id).toBe("usa");
    expect(top("United States of America")?.id).toBe("usa");
  });

  it("matches a later word in a name", () => {
    expect(names("nicobar")).toContain("Andaman and Nicobar Islands");
  });

  it("returns nothing for empty or unknown text", () => {
    expect(searchPlaces(all, "")).toEqual([]);
    expect(searchPlaces(all, "   ")).toEqual([]);
    expect(searchPlaces(all, "zzqqxx")).toEqual([]);
  });

  it("respects the limit", () => {
    expect(searchPlaces(all, "a", 5)).toHaveLength(5);
  });
});

describe("helpers", () => {
  it("norm drops accents and punctuation", () => {
    expect(norm("Côte d'Ivoire")).toBe("cote d ivoire");
  });

  it("subtitles read like 'District · Rajasthan'", () => {
    expect(placeSubtitle(top("jaipur")!)).toBe("District · Rajasthan");
    expect(placeSubtitle(top("china")!)).toBe("Country");
  });

  it("names on India are the 36 states and UTs; on Rajasthan its 41 districts", () => {
    expect(labelPlaces(all, top("india")!)).toHaveLength(36);
    expect(labelPlaces(all, top("rajasthan")!)).toHaveLength(41);
    expect(labelPlaces(all, top("china")!)).toEqual([]);
  });

  it("names the inner lines for the page", () => {
    expect(innerLinesName(top("india")!)).toBe("State lines");
    expect(innerLinesName(top("rajasthan")!)).toBe("District lines");
    expect(innerLinesName(top("jaipur")!)).toBeNull();
  });

  it("every place id is safe to use in a URL and in the API", () => {
    expect(all.every((p) => /^[a-z0-9-]{1,120}$/.test(p.id))).toBe(true);
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
  });
});
