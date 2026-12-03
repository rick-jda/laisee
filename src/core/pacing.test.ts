import { describe, expect, it } from "vitest";
import { looksCutOff, PACING_INSTRUCTION } from "./pacing";
import { buildPrompt } from "./promptBuilder";
import { narratorCharacter } from "./narrator";

describe("looksCutOff", () => {
  it("treats a reply that ends mid-sentence as cut off", () => {
    expect(looksCutOff("She reaches for the door and")).toBe(true);
    expect(looksCutOff("He turns toward the window, ")).toBe(true);
  });

  it("treats closing punctuation, quotes and emphasis as finished", () => {
    for (const t of ["She smiles.", "Really?", "Run!", "Well…", '"Come in."', "“Come in.”", "*She waits.*", "_Later._", "He stops—"]) {
      expect(looksCutOff(t)).toBe(false);
    }
  });

  it("isn't fooled by an empty reply", () => {
    expect(looksCutOff("   ")).toBe(false);
  });
});

describe("pacing in the prompt", () => {
  const base = { persona: null, cards: [], currentLocationId: null, authorNote: "", contextSize: 8192, maxTokens: 300 };
  const history = [{ role: "user" as const, content: "Hi." }];

  it("is sent after the default system prompt", () => {
    const r = buildPrompt({ ...base, character: null, history });
    expect(r.turns[0]!.content).toContain(PACING_INSTRUCTION);
    expect(r.sections.map((s) => s.name).slice(0, 2)).toEqual(["System prompt", "Pacing"]);
  });

  it("is sent even when the card brings its own system prompt", () => {
    const character = { ...narratorCharacter(), systemPrompt: "You are a terse butler." };
    const r = buildPrompt({ ...base, character, history });
    expect(r.turns[0]!.content).toContain("You are a terse butler.");
    expect(r.turns[0]!.content).toContain(PACING_INSTRUCTION);
  });
});
