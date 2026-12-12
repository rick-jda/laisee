import { describe, expect, it } from "vitest";
import { parseHeat, RELATIONSHIP_HEATS, relationshipInstruction } from "./relationship";

describe("relationship mode directives", () => {
  it("falls back to the middle heat for unknown values", () => {
    expect(parseHeat("subtle")).toBe("subtle");
    expect(parseHeat("steady")).toBe("steady");
    expect(parseHeat("intense")).toBe("intense");
    expect(parseHeat("nonsense")).toBe("steady");
    expect(parseHeat(undefined)).toBe("steady");
    expect(parseHeat(null)).toBe("steady");
    expect(parseHeat(7)).toBe("steady");
  });

  it("teaches the voice convention and the perspective contract at every level", () => {
    for (const heat of RELATIONSHIP_HEATS) {
      const text = relationshipInstruction(heat);
      expect(text).toContain("## Tête-à-tête mode");
      expect(text).toContain("tête-à-tête");
      expect(text).toContain("spoken lines in double quotes");
      expect(text).toContain("third person about {{char}}");
      expect(text).toContain("second person about {{user}}");
      expect(text).toContain("Pace the buildup");
      expect(text).toContain("Consent lives in the narration");
      expect(text).toContain("this section wins");
    }
  });

  it("keeps the heat levels distinct and carries the level's own wording", () => {
    const texts = RELATIONSHIP_HEATS.map((h) => relationshipInstruction(h));
    expect(new Set(texts).size).toBe(3);
    expect(texts[0]).toContain("Heat: slow burn");
    expect(texts[1]).toContain("Heat: steady");
    expect(texts[2]).toContain("Heat: intense");
  });
});