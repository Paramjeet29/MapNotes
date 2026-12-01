import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import {
  isMapElement,
  pagePins,
  pagePlaceIds,
  pageProjection,
  removePin,
  removePlaceParts,
  replaceMapElements,
  roleState,
  setRoleVisible,
  swapLabels,
  visibleElements,
  type MapData,
} from "./mapElements";

let n = 0;
function el(customData?: Partial<MapData>, extra: Partial<ExcalidrawElement> = {}): ExcalidrawElement {
  return {
    id: `e${++n}`,
    type: "line",
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    opacity: 100,
    customData: customData && { placeId: "in-rajasthan", ...customData },
    ...extra,
  } as unknown as ExcalidrawElement;
}

const proj = { shift: false, k: 1, tx: 0, ty: 0 };

describe("map elements", () => {
  it("tells map parts from notes", () => {
    expect(isMapElement(el({ mapRole: "outline" }))).toBe(true);
    expect(isMapElement(el())).toBe(false);
  });

  it("hides and shows one kind of part, bumping versions so the change saves", () => {
    const page = [el({ mapRole: "outline" }), el({ mapRole: "inner" }), el({ mapRole: "inner" }), el()];
    expect(roleState(page, "inner")).toEqual({ present: true, visible: true });

    const hidden = setRoleVisible(page, "inner", false);
    expect(roleState(hidden, "inner")).toEqual({ present: true, visible: false });
    expect(hidden[1].opacity).toBe(0);
    expect(hidden[1].version).toBe(2);
    expect(hidden[0]).toBe(page[0]); // outline untouched
    expect(hidden[3]).toBe(page[3]); // notes untouched

    const shown = setRoleVisible(hidden, "inner", true);
    expect(roleState(shown, "inner").visible).toBe(true);
    expect(shown[1].opacity).toBe(70);
  });

  it("reports a missing kind as not present", () => {
    expect(roleState([el({ mapRole: "outline" })], "label")).toEqual({ present: false, visible: false });
  });

  it("finds the saved projection", () => {
    expect(pageProjection([el(), el({ mapRole: "outline", proj })])).toEqual(proj);
    expect(pageProjection([el()])).toBeUndefined();
  });

  it("updating the outline keeps notes and the on/off state", () => {
    const note = el(undefined, { type: "freedraw" } as Partial<ExcalidrawElement>);
    const page = setRoleVisible(
      [el({ mapRole: "outline" }), el({ mapRole: "inner" }), note],
      "inner",
      false,
    );
    const fresh = [el({ mapRole: "outline", proj }), el({ mapRole: "inner" })];
    const next = replaceMapElements(page, fresh);

    // Fresh parts first (underneath), old parts deleted, the note kept as it was.
    expect(next.slice(0, 2).map((e) => e.id)).toEqual(fresh.map((e) => e.id));
    expect(next.filter((e) => e.isDeleted)).toHaveLength(2);
    expect(next.at(-1)).toBe(note);
    expect(roleState(next, "inner").visible).toBe(false);
    expect(roleState(next, "outline").visible).toBe(true);
  });

  it("lists the places on a page by their outlines, in drawing order", () => {
    const page = [
      el({ mapRole: "outline", placeId: "in" }),
      el({ mapRole: "inner", placeId: "in" }),
      el({ mapRole: "outline", placeId: "in" }),
      el({ mapRole: "outline", placeId: "pak" }),
      el({ mapRole: "label", placeId: "note-1" }),
      el({ mapRole: "outline", placeId: "gone" }, { isDeleted: true }),
    ];
    expect(pagePlaceIds(page)).toEqual(["in", "pak"]);
  });

  it("updating a combined page keeps an online place's outline as it is", () => {
    const note = el(undefined, { type: "freedraw" } as Partial<ExcalidrawElement>);
    const india = el({ mapRole: "outline", placeId: "in", proj });
    const amsterdam = el({ mapRole: "outline", placeId: "x-ams" });
    const fresh = [el({ mapRole: "outline", placeId: "in", proj })];
    const next = replaceMapElements([india, amsterdam, note], fresh, (e) => (e.customData as MapData).placeId === "x-ams");
    const live = next.filter((e) => !e.isDeleted);
    expect(live.map((e) => e.id)).toEqual([fresh[0].id, amsterdam.id, note.id]);
    expect(next.find((e) => e.id === india.id)?.isDeleted).toBe(true);
  });

  it("lists marked places once each, with their names", () => {
    const dot = (g: string) => el(undefined, { type: "ellipse", groupIds: [g] } as Partial<ExcalidrawElement>);
    const name = (g: string, text: string) =>
      el(undefined, { type: "text", groupIds: [g], text } as unknown as Partial<ExcalidrawElement>);
    const page = [
      el({ mapRole: "outline" }),
      dot("pin-a"),
      name("pin-a", "Jaisalmer"),
      dot("pin-b"),
      name("pin-b", "Mount Abu"),
      el(undefined, { type: "freedraw", groupIds: ["mine"] } as Partial<ExcalidrawElement>),
    ];
    expect(pagePins(page)).toEqual([
      { group: "pin-a", name: "Jaisalmer" },
      { group: "pin-b", name: "Mount Abu" },
    ]);

    // Taking one off deletes its dot and its name, and nothing else.
    const next = removePin(page, "pin-a");
    expect(next.filter((e) => e.isDeleted).map((e) => e.id)).toEqual([page[1].id, page[2].id]);
    expect(next[1].version).toBe(2);
    expect(pagePins(next)).toEqual([{ group: "pin-b", name: "Mount Abu" }]);
  });

  it("takes one place off a page and keeps the page's projection", () => {
    const note = el(undefined, { type: "freedraw" } as Partial<ExcalidrawElement>);
    const page = [
      el({ mapRole: "outline", placeId: "in-rajasthan", proj }),
      el({ mapRole: "inner", placeId: "in-rajasthan" }),
      el({ mapRole: "outline", placeId: "in-gujarat" }),
      el({ mapRole: "label", placeId: "note-1" }),
      note,
    ];
    const next = removePlaceParts(page, "in-rajasthan");
    expect(next.filter((e) => e.isDeleted).map((e) => e.id)).toEqual([page[0].id, page[1].id]);
    expect(pagePlaceIds(next)).toEqual(["in-gujarat"]);
    // The projection moved to Gujarat's outline, so names and marks still land in the right place.
    expect(pageProjection(next)).toEqual(proj);
    expect(next.at(-1)).toBe(note);
    expect(next[3]).toBe(page[3]); // names are redrawn by the page, not dropped here
  });

  it("swaps the names for fresh ones above the map lines, keeping quiz mode", () => {
    const note = el(undefined, { type: "freedraw" } as Partial<ExcalidrawElement>);
    const outline = el({ mapRole: "outline" });
    const page = setRoleVisible([outline, el({ mapRole: "label", placeId: "note-1" }), note], "label", false);
    const fresh = [el({ mapRole: "label", placeId: "note-1" })];
    const next = swapLabels(page, fresh);
    const live = next.filter((e) => !e.isDeleted);
    expect(live.map((e) => e.id)).toEqual([outline.id, fresh[0].id, note.id]);
    expect(roleState(next, "label")).toEqual({ present: true, visible: false });
  });

  it("exports leave out hidden and deleted parts", () => {
    const page = [
      el({ mapRole: "outline" }),
      el({ mapRole: "inner", hidden: true }),
      el(undefined, { isDeleted: true }),
      el(),
    ];
    expect(visibleElements(page).map((e) => e.id)).toEqual([page[0].id, page[3].id]);
  });
});
