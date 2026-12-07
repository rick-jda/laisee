import { describe, expect, it } from "vitest";
import { activePath, branchCount, branchSpot, chronicleAlong, newestUnder, noteScene, parentsOf, parseBranchScenes, pathTo, pruneScenes, sceneAlong } from "./branches";

const m = (id: string, parentId: string | null) => ({ id, parentId });

// a ─ b ─ c ─ d
//      └─ e ─ f      (forked from b later)
const tree = [m("a", null), m("b", "a"), m("c", "b"), m("d", "c"), m("e", "b"), m("f", "e")];

describe("branches", () => {
  it("follows parents from the first message down to a leaf", () => {
    expect(pathTo("d", tree).map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
    expect(pathTo("f", tree).map((x) => x.id)).toEqual(["a", "b", "e", "f"]);
    expect(pathTo("b", tree).map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("shows the saved branch, or the newest when none is saved or it's gone", () => {
    expect(activePath(tree, "d").map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
    expect(activePath(tree, null).map((x) => x.id)).toEqual(["a", "b", "e", "f"]);
    expect(activePath(tree, "gone").map((x) => x.id)).toEqual(["a", "b", "e", "f"]);
    expect(activePath([], null)).toEqual([]);
  });

  it("finds siblings where the story forks", () => {
    expect(branchSpot("c", tree)).toEqual({ index: 0, count: 2, siblings: ["c", "e"] });
    expect(branchSpot("e", tree)).toEqual({ index: 1, count: 2, siblings: ["c", "e"] });
    expect(branchSpot("d", tree).count).toBe(1);
    expect(branchCount(tree)).toBe(2);
  });

  it("goes to the newest message under a sibling", () => {
    expect(newestUnder("c", tree)).toBe("d");
    expect(newestUnder("e", tree)).toBe("f");
    expect(newestUnder("b", tree)).toBe("f");
  });

  it("joins a message left without a parent to the one before it", () => {
    // Before branching, deleting c could leave d with no parent (or a missing one).
    const old = [m("a", null), m("b", "a"), m("d", null), m("g", "zzz")];
    const parents = parentsOf(old);
    expect(parents.get("a")).toBeNull();
    expect(parents.get("d")).toBe("b");
    expect(parents.get("g")).toBe("d");
    expect(activePath(old, null).map((x) => x.id)).toEqual(["a", "b", "d", "g"]);
  });

  it("keeps each branch's own scene", () => {
    // In the hall at the start; c moved the scene to the cellar, f to the garden.
    let scenes = noteScene({}, "c", "hall", "cellar");
    scenes = noteScene(scenes, "f", "cellar", "garden");
    expect(scenes).toEqual({ "": "hall", c: "cellar", f: "garden" });
    expect(sceneAlong(pathTo("d", tree), scenes)).toEqual({ locationId: "cellar", atId: "c" });
    expect(sceneAlong(pathTo("f", tree), scenes)).toEqual({ locationId: "garden", atId: "f" });
    expect(sceneAlong(pathTo("e", tree), scenes)).toEqual({ locationId: "hall", atId: null });
    expect(sceneAlong(pathTo("e", tree), {})).toBeUndefined();
    // No location is "".
    expect(sceneAlong(pathTo("d", tree), noteScene({}, "d", "hall", null))).toEqual({ locationId: null, atId: "d" });
    expect(pruneScenes({ "": "hall", c: "x", gone: "y" }, tree)).toEqual({ "": "hall", c: "x" });
    expect(parseBranchScenes('{"a":"x","b":3}')).toEqual({ a: "x" });
    expect(parseBranchScenes("nope")).toEqual({});
  });

  it("keeps each branch's own chronicle", () => {
    const entries = [
      { id: "1", turn: 2, messageId: "b" },
      { id: "2", turn: 4, messageId: "d" },
      { id: "3", turn: 4, messageId: "f" },
      { id: "4", turn: 3 },
    ];
    expect(chronicleAlong(entries, pathTo("d", tree)).map((e) => e.id)).toEqual(["1", "2", "4"]);
    expect(chronicleAlong(entries, pathTo("f", tree)).map((e) => e.id)).toEqual(["1", "3", "4"]);
    expect(chronicleAlong(entries, pathTo("b", tree)).map((e) => e.id)).toEqual(["1"]);
  });

  it("counts an entry tied to a reply version only while that version is on show", () => {
    const entries = [
      { id: "old", turn: 2, messageId: "b", swipe: 0 },
      { id: "new", turn: 2, messageId: "b", swipe: 1 },
      { id: "any", turn: 2, messageId: "b" },
    ];
    const path = (swipe: number) => [{ ...m("a", null), activeSwipe: 0 }, { ...m("b", "a"), activeSwipe: swipe }];
    expect(chronicleAlong(entries, path(0)).map((e) => e.id)).toEqual(["old", "any"]);
    expect(chronicleAlong(entries, path(1)).map((e) => e.id)).toEqual(["new", "any"]);
  });
});
