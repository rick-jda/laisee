import { describe, expect, it } from "vitest";
import type { NarrativeCard } from "./cards/types";
import { lastTalkedTo, moodLine, moodTargets, parseMoods, toneLine } from "./mood";
import { narratorCharacter } from "./narrator";

const npc = (id: string, title: string, over: Partial<NarrativeCard> = {}): NarrativeCard => ({
  id,
  type: "npc",
  title,
  content: "Someone.",
  activation: "keyword",
  keywords: [],
  priority: 0,
  ...over,
});

describe("toneLine", () => {
  it("adds nothing on Auto", () => {
    expect(toneLine("")).toBe("");
    expect(toneLine("   ")).toBe("");
  });
  it("uses the preset's wording", () => {
    expect(toneLine("Serious")).toBe("The current scene is tense and serious.");
    expect(toneLine("serious")).toBe("The current scene is tense and serious.");
  });
  it("uses a write-in as typed, with one full stop", () => {
    expect(toneLine("slightly intimate but tense, with pregnant silence.")).toBe(
      "The current scene is slightly intimate but tense, with pregnant silence.",
    );
  });
});

describe("moodLine", () => {
  it("names the character and the mood", () => {
    expect(moodLine("Rick", "Happy")).toBe("Rick is currently happy.");
    expect(moodLine("Rick", "quietly furious")).toBe("Rick is currently quietly furious.");
    expect(moodLine("Rick", "")).toBe("");
  });
});

describe("parseMoods", () => {
  it("ignores bad data", () => {
    expect(parseMoods("not json")).toEqual({});
    expect(parseMoods("[1]")).toEqual({});
    expect(parseMoods('{"a":"Sad","b":3,"c":" "}')).toEqual({ a: "Sad" });
  });
});

describe("moodTargets and lastTalkedTo", () => {
  const rick = { ...narratorCharacter(), id: "rick", name: "Rick" };
  const cards = [npc("t", "Tamsin", { keywords: ["the baker"] }), npc("o", "Old Jory"), npc("x", "Gone", { activation: "off" })];

  it("lists the story's character, then attached NPCs that aren't off", () => {
    expect(moodTargets(rick, cards).map((t) => t.name)).toEqual(["Rick", "Tamsin", "Old Jory"]);
  });

  it("leaves the Narrator out, since it isn't in the scene", () => {
    expect(moodTargets(narratorCharacter(), cards).map((t) => t.name)).toEqual(["Tamsin", "Old Jory"]);
  });

  it("starts on the story's own character", () => {
    expect(lastTalkedTo(moodTargets(rick, cards), cards, [{ content: "Old Jory waves." }])?.name).toBe("Rick");
  });

  it("in a Narrator story, starts on the NPC named most recently", () => {
    const targets = moodTargets(narratorCharacter(), cards);
    const history = [{ content: "Old Jory waves." }, { content: "I ask the baker for bread." }, { content: "She smiles." }];
    expect(lastTalkedTo(targets, cards, history)?.name).toBe("Tamsin");
    expect(lastTalkedTo(targets, cards, [])?.name).toBe("Tamsin");
    expect(lastTalkedTo([], cards, history)).toBeNull();
  });
});
