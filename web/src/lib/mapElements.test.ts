import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import {
  isMapElement,
  pageProjection,
  replaceMapElements,
  roleState,
  setRoleVisible,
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
