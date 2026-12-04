import { describe, expect, it } from "vitest";
import { snapPosition } from "./SpriteFraming";

describe("framing scale snapping", () => {
  it("snaps onto a 10% tick when close", () => {
    expect(snapPosition(0.388, 0)).toBe(0.4);
    expect(snapPosition(0.41, 0)).toBe(0.4);
  });

  it("leaves a position between ticks alone", () => {
    expect(snapPosition(0.38, 0)).toBe(0.38);
  });

  it("snaps onto the scale's home before a nearby tick", () => {
    expect(snapPosition(0.545, 0.537)).toBe(0.537);
  });
});
