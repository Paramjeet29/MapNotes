import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { innerLinesName, labelPlaces, norm, placeKind, placeSubtitle, searchPlaces, type Place } from "./places";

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

/** The names a country's own file puts on its page (its provinces or states). */
const namesIn = (id: string): string[] =>
  JSON.parse(readFileSync(new URL(`../../../map-outlines/out/countries/${id}.geojson`, import.meta.url), "utf8"))
    .features.filter((f: any) => f.properties.role === "label")
    .map((f: any) => f.properties.name)
    .sort();

describe("the world beyond India", () => {
  it("finds the World and the continents first", () => {
    expect(top("world")?.id).toBe("world");
    expect(top("south asia")?.id).toBe("south-asia");
    expect(top("saarc")?.id).toBe("south-asia");
    expect(top("asia")?.id).toBe("asia");
    expect(top("south america")?.id).toBe("south-america");
  });

  it("only India's states and districts are built-in places below countries", () => {
    expect(all.filter((p) => p.type === "state").every((p) => p.parent === "India")).toBe(true);
    // Other countries' provinces are found online; their names still sit on the country's page.
    expect(top("punjab")?.id).toBe("in-punjab");
    expect(all.find((p) => p.id === "chn")?.hasNames).toBe(true);
  });

  it("shows countries as India does: no Pakistani province in Kashmir", () => {
    const pak = namesIn("pak");
    expect(pak).toEqual(expect.arrayContaining(["Punjab", "Sindh", "Balochistan", "Khyber Pakhtunkhwa"]));
    expect(pak).not.toContain("Gilgit-Baltistan");
    expect(pak).not.toContain("Azad Kashmir");
  });

  it("has the current divisions of India's neighbours", () => {
    expect(namesIn("npl")).toEqual(["Bagmati", "Gandaki", "Karnali", "Koshi", "Lumbini", "Madhesh", "Sudurpashchim"]);
    expect(namesIn("bgd")).toHaveLength(8);
    expect(namesIn("lka")).toHaveLength(9);
  });
});

describe("helpers", () => {
  it("norm drops accents and punctuation", () => {
    expect(norm("Côte d'Ivoire")).toBe("cote d ivoire");
  });

  it("subtitles read like 'District · Rajasthan'", () => {
    expect(placeSubtitle(top("jaipur")!)).toBe("District · Rajasthan");
    expect(placeSubtitle(top("china")!)).toBe("Country");
    expect(placeSubtitle(top("asia")!)).toBe("Continent");
    expect(placeSubtitle({ type: "state", parent: "Pakistan", kind: "Province" })).toBe("Province · Pakistan");
  });

  it("kinds read like a phrase: District in Rajasthan", () => {
    expect(placeKind(top("jaipur")!)).toBe("District in Rajasthan");
    expect(placeKind(top("china")!)).toBe("Country");
    expect(placeKind({ type: "state", parent: "Pakistan", kind: "Province" })).toBe("Province in Pakistan");
  });

  it("names on India are the 36 states and UTs; on Rajasthan its 41 districts", () => {
    expect(labelPlaces(all, top("india")!)).toHaveLength(36);
    expect(labelPlaces(all, top("rajasthan")!)).toHaveLength(41);
    // China's province names come from its own file, not from separate places.
    expect(labelPlaces(all, top("china")!)).toEqual([]);
  });

  it("names on the World are countries; on a continent, its countries", () => {
    const world = labelPlaces(all, top("world")!);
    expect(world.length).toBeGreaterThan(150);
    expect(world.every((p) => p.type === "country")).toBe(true);
    const asia = labelPlaces(all, top("asia")!).map((p) => p.name);
    expect(asia).toEqual(expect.arrayContaining(["India", "China", "Japan", "Russia"]));
    expect(asia).not.toContain("Brazil");
    const south = labelPlaces(all, top("south asia")!).map((p) => p.name).sort();
    expect(south).toEqual(
      ["Afghanistan", "Bangladesh", "Bhutan", "India", "Maldives", "Myanmar", "Nepal", "Pakistan", "Sri Lanka"].sort(),
    );
  });

  it("names the inner lines for the page", () => {
    expect(innerLinesName(top("india")!)).toBe("State lines");
    expect(innerLinesName(top("rajasthan")!)).toBe("District lines");
    expect(innerLinesName(top("jaipur")!)).toBeNull();
    expect(innerLinesName(top("world")!)).toBe("Country lines");
    expect(innerLinesName(all.find((p) => p.id === "usa")!)).toBe("State lines");
    expect(innerLinesName(top("china")!)).toBe("Province lines");
  });

  it("every place id is safe to use in a URL and in the API", () => {
    expect(all.every((p) => /^[a-z0-9-]{1,120}$/.test(p.id))).toBe(true);
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
  });
});
