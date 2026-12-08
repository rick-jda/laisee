import { describe, expect, it } from "vitest";
import { importNotice, importPictures, importShots } from "./formImport";

describe("importPictures", () => {
  it("adds new keywords and replaces ones already there, in place", () => {
    const r = importPictures(
      [{ name: "angry", image: "a1" }, { name: "sad", image: "s1" }],
      [{ name: "Angry", image: "a2", frame: { size: 0.5 } as never }, { name: "happy", image: "h2", also: ["glad"] }],
    );
    expect(r.next.map((e) => `${e.name}:${e.image}`)).toEqual(["angry:a2", "sad:s1", "happy:h2"]);
    expect(r.next[0]!.frame).toEqual({ size: 0.5 });
    expect(r.next[2]!.also).toEqual(["glad"]);
    expect([r.added, r.replaced, r.skipped]).toEqual([1, 1, 0]);
  });
});

describe("importShots", () => {
  const shot = { id: "s1", name: "Sword", image: "img", keywords: ["sword"], focus: { x: 0.2, y: 0.3 } };
  it("copies with new ids and skips a copy already there", () => {
    let n = 0;
    const r = importShots([], [shot], () => `new${++n}`);
    expect(r.next).toEqual([{ ...shot, id: "new1" }]);
    expect(r.next[0]!.keywords).not.toBe(shot.keywords);
    const again = importShots(r.next, [shot], () => "x");
    expect(again.added).toBe(0);
    expect(again.next).toHaveLength(1);
  });
  it("stops at the most a form can hold", () => {
    const full = Array.from({ length: 24 }, (_, i) => ({ ...shot, id: `f${i}`, name: `n${i}` }));
    expect(importShots(full, [shot], () => "x").skipped).toBe(1);
  });
});

describe("importNotice", () => {
  it("reads naturally", () => {
    expect(importNotice({ next: [], added: 2, replaced: 1, skipped: 0 }, "sprite")).toBe("Imported 2 sprites, replaced 1 sprite with the same keyword.");
    expect(importNotice({ next: [], added: 0, replaced: 0, skipped: 0 }, "shot")).toBe("Nothing new to import (those shots are already here).");
  });
});
