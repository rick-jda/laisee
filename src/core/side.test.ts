import { describe, expect, it } from "vitest";
import type { Character } from "./cards/types";
import { parseCardJson, toCardV2 } from "./cards/characterCard";
import { parseForms, formsJson } from "./forms";
import { cleanSide, cutSide, SIDE_MIN_TARGET, SIDE_TARGET, sideBasisOf, sideTarget, sideIsStale, sideSource, sideText, sideTurns } from "./side";

const elinor: Character = {
  id: "c1",
  name: "Elinor",
  description: "{{char}} is a court mage who hides her past.",
  personality: "Guarded, witty.",
  scenario: "A masked ball.",
  firstMessage: "",
  alternateGreetings: [],
  exampleDialogue: "",
  systemPrompt: "",
  postHistoryInstructions: "",
  creatorNotes: "",
  creator: "",
  characterVersion: "",
  tags: [],
  avatar: "",
  sourceData: {},
  pronouns: "she/her",
  forms: [{ id: "f1", name: "Disguise", displayName: "Sir Ashby", pronouns: "he/him", appearance: "A tall knight in grey.", personality: "Gruff." }],
};

describe("side character mode", () => {
  it("is written from the card, or from the card in a Form", () => {
    const [sys, user] = sideTurns(sideSource(elinor));
    expect(sys!.content).toMatch(/side character/);
    expect(sys!.content).toContain(`at most ${sideTarget(sideSource(elinor))} characters`);
    expect(sys!.content).toContain("much shorter than the card");
    expect(user!.content).toContain("Personality:\nGuarded, witty.");
    expect(user!.content).not.toContain("masked ball");
    const [fsys, fuser] = sideTurns(sideSource(elinor, "f1"));
    expect(fsys!.content).toContain('"Disguise" form');
    expect(fuser!.content).toContain("Personality:\nGruff.");
    expect(fuser!.content).toContain("Known in this form as: Sir Ashby");
    expect(fuser!.content).toContain("Pronouns in this form: he/him");
    expect(fuser!.content).toContain("A tall knight in grey.");
  });

  it("tidies the model's text and writes {{char}} out", () => {
    expect(cleanSide("Elinor:\n{{char}} is a mage.", sideSource(elinor))).toBe("Elinor is a mage.");
    expect(cutSide(sideSource(elinor))).toBe("Elinor is a court mage who hides her past.\n\nPersonality: Guarded, witty.");
  });

  it("notices when the card changed since the side version was written", () => {
    const written = { ...elinor, side: "Elinor, a guarded mage.", sideBasis: sideBasisOf(sideSource(elinor)) };
    expect(sideIsStale(written)).toBe(false);
    expect(sideIsStale({ ...written, description: "Elinor is a retired mage." })).toBe(true);
    // No side version, or one typed with nothing to compare: never stale.
    expect(sideIsStale({ ...elinor, description: "x" })).toBe(false);
    expect(sideIsStale({ ...written, sideBasis: "" , description: "x" })).toBe(false);
  });

  it("gives each Form its own side version, falling back to the card's", () => {
    const withSide: Character = { ...elinor, side: "Card side." };
    expect(sideText(withSide)).toBe("Card side.");
    expect(sideText(withSide, "f1")).toBe("Card side.");
    const formSide = { ...withSide, forms: [{ ...elinor.forms![0]!, side: "Knight side.", sideBasis: sideBasisOf(sideSource(withSide, "f1")) }] };
    expect(sideText(formSide, "f1")).toBe("Knight side.");
    expect(sideIsStale(formSide, "f1")).toBe(false);
    const changed = { ...formSide, forms: [{ ...formSide.forms[0]!, appearance: "Now in black armour." }] };
    expect(sideIsStale(changed, "f1")).toBe(true);
    // The Form's side text is kept with the rest of the Form.
    expect(parseForms(formsJson(formSide)).forms![0]).toMatchObject({ side: "Knight side." });
  });

  it("travels in exported cards and comes back on import", () => {
    const withSide: Character = { ...elinor, side: "Elinor, a guarded mage.", sourceData: { extensions: { other: 1, laisee: { keep: true } } } };
    const card = toCardV2(withSide, []) as { data: { extensions: Record<string, unknown> } };
    expect(card.data.extensions).toEqual({ other: 1, laisee: { keep: true, side: "Elinor, a guarded mage." } });
    const back = parseCardJson(card);
    expect(back.character.side).toBe("Elinor, a guarded mage.");
    expect(sideIsStale({ ...back.character, id: "x" })).toBe(false);
    // Removing it removes it from the export too.
    const none = toCardV2({ ...withSide, side: "", sourceData: card.data }, []) as { data: { extensions: Record<string, unknown> } };
    expect(none.data.extensions).toEqual({ other: 1, laisee: { keep: true } });
  });
});

describe("side version length", () => {
  const src = (n: number) => ({ name: "A", description: "x".repeat(n), personality: "" });
  it("aims well under the card's own length, never padding a short card", () => {
    expect(sideTarget(src(3500))).toBe(SIDE_TARGET);
    expect(sideTarget(src(1500))).toBe(600);
    expect(sideTarget(src(400))).toBe(SIDE_MIN_TARGET);
  });
});
