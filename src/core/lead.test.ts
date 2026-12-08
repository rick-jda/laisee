import { describe, expect, it } from "vitest";
import { endsWithPlayerTurn, LEAD_INSTRUCTION } from "./lead";
import { narratorCharacter } from "./narrator";
import { CONTINUE_ADVANCE_CUE, CONTINUE_FINISH_CUE, travelCue } from "./pacing";
import { buildPrompt } from "./promptBuilder";

const base = { persona: { id: "p", name: "Ash", description: "A courier." }, cards: [], currentLocationId: null, authorNote: "", contextSize: 8192, maxTokens: 300 };
const earlier = [
  { role: "user" as const, content: "We make camp." },
  { role: "assistant" as const, content: "The fire crackles." },
];

describe("following the player's lead", () => {
  it("sends the lead rule after the cast, even when the card brings its own prompt", () => {
    const character = { ...narratorCharacter(), systemPrompt: "You are a terse butler." };
    const r = buildPrompt({ ...base, character, history: [...earlier, { role: "user", content: "I draw my sword." }] });
    expect(r.sections.map((s) => s.name).slice(0, 5)).toEqual(["System prompt", "Pacing", "Style", "Cast", "Lead"]);
    expect(r.turns[0]!.content).toContain("Ash's newest turn sets the story's direction.");
    expect(LEAD_INSTRUCTION).toContain("don't ignore, soften, delay or reverse");
  });

  it("labels the player's newest message as their turn and reminds the model to start from it", () => {
    const r = buildPrompt({ ...base, character: null, history: [...earlier, { role: "user", content: "I draw my sword." }] });
    const last = r.turns.at(-1)!.content;
    expect(last.startsWith("[Ash's turn]\nI draw my sword.")).toBe(true);
    expect(last).toContain("Start from Ash's turn and its immediate consequences");
    // Only the newest one.
    expect(r.turns[1]!.content).toBe("We make camp.");
  });

  it("adds neither the label nor the reminder on Continue", () => {
    for (const cue of [CONTINUE_ADVANCE_CUE, CONTINUE_FINISH_CUE, travelCue("Camp", "Saltmarrow Village")]) {
      const r = buildPrompt({ ...base, character: null, history: [...earlier, { role: "user", content: cue }] });
      const last = r.turns.at(-1)!.content;
      expect(last).not.toContain("Ash's turn]");
      expect(last).not.toContain("Start from Ash's turn");
    }
  });

  it("knows a player message from a cue", () => {
    expect(endsWithPlayerTurn([{ role: "user", content: "Hi." }])).toBe(true);
    expect(endsWithPlayerTurn([{ role: "assistant", content: "Hi." }])).toBe(false);
    expect(endsWithPlayerTurn([{ role: "user", content: CONTINUE_ADVANCE_CUE }])).toBe(false);
    expect(endsWithPlayerTurn([{ role: "user", content: travelCue(null, "Saltmarrow Village") }])).toBe(false);
    expect(endsWithPlayerTurn([])).toBe(false);
  });
});

describe("travel cue", () => {
  it("names where from and where to, and fills in the player's name", () => {
    const r = buildPrompt({ ...base, character: null, history: [...earlier, { role: "user", content: travelCue("the camp", "Saltmarrow Village", "A fishing village.") }] });
    const last = r.turns.at(-1)!.content;
    expect(last).toContain("Ash goes from the camp to Saltmarrow Village now.");
    expect(last).toContain("About Saltmarrow Village: A fishing village.");
  });

  it("leaves out the starting point when there is none and keeps the description short", () => {
    const cue = travelCue(null, "The Keep", "word ".repeat(300));
    expect(cue).toContain("goes to The Keep now.");
    expect(cue.length).toBeLessThan(900);
    expect(cue.endsWith("…]")).toBe(true);
  });
});
