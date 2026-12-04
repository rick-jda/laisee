import { describe, expect, it } from "vitest";
import { boxFromAlpha } from "./figureBox";

describe("finding the figure in a sprite", () => {
  it("trims the see-through margins", () => {
    // 100×100, solid from x 20–59 and y 30–79.
    const box = boxFromAlpha((x, y) => (x >= 20 && x < 60 && y >= 30 && y < 80 ? 255 : 0), 100, 100)!;
    expect(box).toEqual({ left: 0.2, right: 0.6, top: 0.3, bottom: 0.8 });
  });

  it("ignores a stray speck", () => {
    const box = boxFromAlpha((x, y) => ((x >= 20 && x < 60 && y >= 30 && y < 80) || (x === 2 && y === 2) ? 255 : 0), 100, 100)!;
    expect(box.top).toBe(0.3);
    expect(box.left).toBe(0.2);
  });

  it("gives up on a picture with no see-through background", () => {
    expect(boxFromAlpha(() => 255, 50, 50)).toBeNull();
  });
});
