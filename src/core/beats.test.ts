import { describe, expect, it } from "vitest";
import { BEATS_TAG, LIGHT_PRESETS, beatLight, parseBeats, stripBeats } from "./beats";

const wrap = (body: string) => `<${BEATS_TAG}>\n${body}\n</${BEATS_TAG}>`;

describe("stripBeats", () => {
  it("takes the block out and reads it", () => {
    const { text, beats } = stripBeats(`"Line one." *She steps closer.*\n${wrap("form: silk\nlight: candle")}`);
    expect(beats).toEqual({ form: "silk", light: "candle" });
    expect(text).toContain("Line one.");
    expect(text).not.toContain(BEATS_TAG);
  });

  it("leaves a reply without a block untouched", () => {
    const { text, beats } = stripBeats("Just prose, no staging.");
    expect(beats).toBeNull();
    expect(text).toBe("Just prose, no staging.");
  });

  it("lets the last block count when a Continue brings two", () => {
    const { beats } = stripBeats(`${wrap("pace: slow")}\nmore prose\n${wrap("pace: swift")}`);
    expect(beats).toEqual({ pace: "swift" });
  });

  it("drops a stray closing tag", () => {
    const { text, beats } = stripBeats(`prose</${BEATS_TAG}>`);
    expect(beats).toBeNull();
    expect(text).toBe("prose");
  });

  it("consumes an opened block whose body is still arriving", () => {
    // Mid-stream the half-written block is held, not shown: nothing staging-
    // looking reaches the screen until the block completes or the reply ends.
    const { text, beats } = stripBeats("prose\n<laisee-beats>\nfor");
    expect(beats).toBeNull();
    expect(text).not.toContain("<");
  });

  it("holds a half-written tag name back while it streams in", () => {
    const { text } = stripBeats("prose <laisee-b");
    expect(text).toBe("prose ");
  });

  it("never throws on garbage", () => {
    expect(() => stripBeats(`<${BEATS_TAG}>not a staging line</${BEATS_TAG}>`)).not.toThrow();
    expect(() => stripBeats("<<<<>>>")).not.toThrow();
    expect(stripBeats(`<${BEATS_TAG}>not a staging line</${BEATS_TAG}>`).beats).toBeNull();
  });
});

describe("parseBeats", () => {
  it("reads key: value lines and ignores everything else", () => {
    expect(parseBeats("form: silk-robe\nlight: candle\nnotes: hello\n\n")).toEqual({ form: "silk-robe", light: "candle" });
  });

  it("is tolerant of case, spaces and list markers", () => {
    expect(parseBeats(" Form : silk\n- light: candle\n2) shot: close")).toEqual({ form: "silk", light: "candle", shot: "close" });
  });

  it("drops over-long values and empty ones instead of truncating", () => {
    expect(parseBeats(`form: ${"x".repeat(80)}\nlight:`)).toBeNull();
  });

  it("reads nothing from a block with no known keys", () => {
    expect(parseBeats("mood: wistful\nsomething: else")).toBeNull();
  });
});

describe("beatLight", () => {
  it("maps the known presets and ignores the rest", () => {
    expect(beatLight("candle")).toEqual(LIGHT_PRESETS.candle);
    expect(beatLight(" Candle ")).toEqual(LIGHT_PRESETS.candle);
    expect(beatLight("neon-taxi")).toBeNull();
    expect(beatLight(undefined)).toBeNull();
  });

  it("keeps every preset inside the relight pipeline's range", () => {
    for (const l of Object.values(LIGHT_PRESETS)) {
      expect(Math.abs(l.brightness)).toBeLessThanOrEqual(100);
      expect(Math.abs(l.warmth)).toBeLessThanOrEqual(100);
    }
  });
});