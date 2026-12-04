import { describe, expect, it } from "vitest";
import { parseExpressions } from "./expressions";
import { describeLighting, lightingGains, lightingMatrix, locationLighting, parseLighting, percent } from "./lighting";

describe("sprite lighting", () => {
  it("does nothing at 0", () => {
    expect(lightingMatrix({ brightness: 0, warmth: 0 })).toBeNull();
    expect(lightingMatrix(null)).toBeNull();
    expect(parseLighting({ brightness: 0, warmth: 0 })).toBeNull();
  });

  it("darkens without going black: -50 is a medium shade, -100 a deep one", () => {
    const half = lightingGains({ brightness: -50, warmth: 0 })!;
    const full = lightingGains({ brightness: -100, warmth: 0 })!;
    expect(half.gain).toEqual([0.65, 0.65, 0.65]);
    expect(full.gain).toEqual([0.3, 0.3, 0.3]);
    expect(full.lift).toBe(0);
  });

  it("brightens and lifts shadows above 0", () => {
    const g = lightingGains({ brightness: 100, warmth: 0 })!;
    expect(g.gain[0]).toBeGreaterThan(1.4);
    expect(g.lift).toBeGreaterThan(0);
  });

  it("warms toward orange and cools toward blue", () => {
    const [wr, , wb] = lightingGains({ brightness: 0, warmth: 100 })!.gain;
    expect(wr).toBeGreaterThan(1);
    expect(wb).toBeLessThan(1);
    const [cr, , cb] = lightingGains({ brightness: 0, warmth: -100 })!.gain;
    expect(cr).toBeLessThan(1);
    expect(cb).toBeGreaterThan(1);
  });

  it("combines both: dark and warm is candlelight, every channel darker, red least", () => {
    const [r, g, b] = lightingGains({ brightness: -60, warmth: 60 })!.gain;
    expect(r).toBeLessThan(1);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });

  it("never touches alpha", () => {
    expect(lightingMatrix({ brightness: 80, warmth: -40 })!.endsWith("0 0 0 1 0")).toBe(true);
  });

  it("tidies stored values", () => {
    expect(parseLighting('{"brightness": -250, "warmth": 12.4}')).toEqual({ brightness: -100, warmth: 12 });
    expect(parseLighting("not json")).toBeNull();
    expect(parseLighting("")).toBeNull();
  });

  it("uses the variant's own lighting, else the main image's", () => {
    const card = {
      light: { brightness: -40, warmth: 0 },
      expressions: [
        { name: "cellar", image: "x", light: { brightness: -90, warmth: 30 } },
        { name: "hall", image: "y" },
        { name: "lamp", image: "z", light: { brightness: 0, warmth: 0 } },
      ],
    };
    expect(locationLighting(card, "")).toEqual({ brightness: -40, warmth: 0 });
    expect(locationLighting(card, "cellar")).toEqual({ brightness: -90, warmth: 30 });
    // Untouched: follows the main image. Set back to 0 by hand: as drawn, even under a dark main image.
    expect(locationLighting(card, "hall")).toEqual({ brightness: -40, warmth: 0 });
    expect(locationLighting(card, "lamp")).toBeNull();
    expect(locationLighting(null, "")).toBeNull();
  });

  it("keeps a variant's lighting when expressions are read back", () => {
    const [v] = parseExpressions(JSON.stringify([{ name: "cellar", image: "x", light: { brightness: -90, warmth: 30 } }]));
    expect(v).toEqual({ name: "cellar", image: "x", light: { brightness: -90, warmth: 30 } });
    // A variant set back to 0 keeps that, so it doesn't fall back to the main image's.
    expect(parseExpressions(JSON.stringify([{ name: "a", image: "x", light: { brightness: 0, warmth: 0 } }]))[0]).toEqual({ name: "a", image: "x", light: { brightness: 0, warmth: 0 } });
  });

  it("describes a setting", () => {
    expect(percent(-40)).toBe("-40%");
    expect(percent(25)).toBe("+25%");
    expect(describeLighting({ brightness: -10, warmth: 20 })).toBe("Darker, warmer");
    expect(describeLighting({ brightness: 0, warmth: 0 })).toBe("As drawn");
  });
});
