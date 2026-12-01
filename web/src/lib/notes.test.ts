import { describe, expect, it } from "vitest";
import { cleanTitle, suggestTitle, upgradeNote } from "./notes";

describe("suggestTitle", () => {
  it("uses the place name for the first note", () => {
    expect(suggestTitle("Rajasthan", [])).toBe("Rajasthan");
  });

  it("numbers the next ones, skipping names already used", () => {
    expect(suggestTitle("Rajasthan", [{ title: "Rajasthan" }])).toBe("Rajasthan 2");
    expect(suggestTitle("Rajasthan", [{ title: "rajasthan" }, { title: "Rajasthan 2" }])).toBe("Rajasthan 3");
    expect(suggestTitle("Rajasthan", [{ title: "Rajasthan" }, { title: "Rajasthan 2" }, { title: "Rajasthan 3" }])).toBe(
      "Rajasthan 4",
    );
  });

  it("keeps the place name free when the other notes have their own names", () => {
    expect(suggestTitle("Rajasthan", [{ title: "Rajasthan forts" }])).toBe("Rajasthan");
  });
});

describe("cleanTitle", () => {
  it("trims, joins lines and caps the length", () => {
    expect(cleanTitle("  Rajasthan \n  forts ")).toBe("Rajasthan forts");
    expect(cleanTitle("   ")).toBe("");
    expect(cleanTitle("x".repeat(200))).toHaveLength(120);
  });
});

describe("upgradeNote", () => {
  it("gives a note from before its place id and name", () => {
    expect(upgradeNote({ placeId: "in-rajasthan", name: "Rajasthan" })).toEqual({
      placeId: "in-rajasthan",
      name: "Rajasthan",
      id: "in-rajasthan",
      title: "Rajasthan",
    });
  });

  it("leaves a current note alone", () => {
    const n = { id: "abc", title: "Forts", placeId: "in-rajasthan", name: "Rajasthan" };
    expect(upgradeNote(n)).toEqual(n);
  });
});
