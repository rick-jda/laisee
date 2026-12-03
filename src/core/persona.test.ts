import { describe, expect, it } from "vitest";
import { PERSONA_TARGET, cleanPersona, cutPersona, needsSummary, personaTurns, shortenAtSentence } from "./persona";

const long = "Mira is a lighthouse keeper on a storm-battered coast. ".repeat(20).trim();

describe("persona summarizer", () => {
  it("only asks the model when the card is long or has a personality", () => {
    expect(needsSummary({ name: "Mira", description: "A lighthouse keeper." })).toBe(false);
    expect(needsSummary({ name: "Mira", description: long })).toBe(true);
    expect(needsSummary({ name: "Mira", description: "A keeper.", personality: "Stubborn." })).toBe(true);
  });

  it("sends the name, description and personality, and asks for the target length", () => {
    const turns = personaTurns({ name: "Mira", description: "{{char}} keeps the light.", personality: "Stubborn." });
    expect(turns[0]!.content).toContain(`at most ${PERSONA_TARGET} characters`);
    expect(turns[0]!.content).toContain("player decides");
    expect(turns[1]!.content).toContain("Name: Mira");
    expect(turns[1]!.content).toContain("{{char}} keeps the light.");
    expect(turns[1]!.content).toContain("Personality:\nStubborn.");
  });

  it("tidies the model's answer and makes {{char}} the player", () => {
    const out = cleanPersona("```\n**Mira:**\n{{char}} keeps the light on Gull Rock.\n```", "Mira");
    expect(out).toEqual({ description: "{{user}} keeps the light on Gull Rock.", how: "model", cut: false });
  });

  it("cuts a summary that runs well over, and says so", () => {
    const out = cleanPersona(long, "Mira");
    expect(out.cut).toBe(true);
    expect(out.description.length).toBeLessThanOrEqual(PERSONA_TARGET * 1.25);
    expect(out.description.endsWith(".")).toBe(true);
  });

  it("falls back to a cut at a sentence without a model", () => {
    expect(cutPersona({ name: "Mira", description: "{{char}} keeps the light." })).toEqual({
      description: "{{user}} keeps the light.",
      how: "none",
      cut: false,
    });
    const cut = cutPersona({ name: "Mira", description: long });
    expect(cut.how).toBe("cut");
    expect(cut.description).toBe(shortenAtSentence(long, PERSONA_TARGET));
    // Dropping the personality is a cut too, so the player is told.
    expect(cutPersona({ name: "Mira", description: "A keeper.", personality: "Stubborn." }).cut).toBe(true);
  });
});
