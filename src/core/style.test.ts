import { describe, expect, it } from "vitest";
import { narratorCharacter } from "./narrator";
import { buildPrompt } from "./promptBuilder";
import { NO_REPEAT_REMINDER, STYLE_INSTRUCTION } from "./style";

describe("style in the prompt", () => {
  const base = { persona: null, cards: [], currentLocationId: null, authorNote: "", contextSize: 8192, maxTokens: 300 };
  const history = [{ role: "user" as const, content: "Hi." }];

  it("is sent right after pacing, even when the card brings its own system prompt", () => {
    const character = { ...narratorCharacter(), systemPrompt: "You are a terse butler." };
    const r = buildPrompt({ ...base, character, history });
    expect(r.sections.map((s) => s.name).slice(0, 3)).toEqual(["System prompt", "Pacing", "Style"]);
    expect(r.turns[0]!.content).toContain("Never write User's words, thoughts or actions.");
    expect(STYLE_INSTRUCTION).toContain("{{user}}");
  });

  it("reminds the model not to repeat itself on the newest player message", () => {
    const r = buildPrompt({ ...base, character: null, history });
    expect(r.turns.at(-1)).toEqual({ role: "user", content: `Hi.\n\n[${NO_REPEAT_REMINDER}]` });
  });
});
