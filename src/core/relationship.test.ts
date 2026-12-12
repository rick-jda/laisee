import { describe, expect, it } from "vitest";
import { parseHeat, RELATIONSHIP_HEATS, relationshipInstruction } from "./relationship";
import { LIGHT_PRESETS } from "./beats";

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
      expect(text).toContain("speaker's name and a colon");
      expect(text).toContain('{{char}}: "Like this."');
      expect(text).toContain("Never write {{user}}'s words");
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

describe("the light-beat convention", () => {
  it("teaches the block and every preset name at every heat level", () => {
    // The directive interpolates the preset names, so this also pins the two
    // from drifting: a preset the prompt doesn't teach is a beat the model
    // can never write.
    for (const h of RELATIONSHIP_HEATS) {
      const text = relationshipInstruction(h);
      expect(text).toContain("<laisee-beats>");
      expect(text).toContain("</laisee-beats>");
      for (const name of Object.keys(LIGHT_PRESETS)) expect(text).toContain(name);
    }
  });

  it("teaches the pace key beside the light one", () => {
    for (const h of RELATIONSHIP_HEATS) {
      expect(relationshipInstruction(h)).toContain("pace: one word");
    }
  });
});

describe("the pace steering", () => {
  it("holds a beat-named pace and omits the line without one", () => {
    expect(relationshipInstruction("steady", "swift")).toContain("current pace is swift");
    expect(relationshipInstruction("steady", "  ")).not.toContain("current pace");
    expect(relationshipInstruction("steady")).not.toContain("current pace");
  });
});