import { describe, expect, it } from "vitest";
import { CAST_INSTRUCTION, castNames } from "./cast";
import type { NarrativeCard } from "./cards/types";
import { narratorCharacter } from "./narrator";
import { buildPrompt } from "./promptBuilder";

const npc = (id: string, title: string, extra: Partial<NarrativeCard> = {}): NarrativeCard => ({
  id, type: "npc", title, content: `${title} is here.`, activation: "keyword", keywords: [title], priority: 0, ...extra,
});

describe("cast names", () => {
  const character = { ...narratorCharacter(), id: "c1", name: "Mira", forms: [{ id: "f1", name: "Disguise", displayName: "The Stranger" }] } as never;
  const persona = { id: "p1", name: "Rowan", description: "A traveller." } as never;

  it("lists the character, its Form names, the player and every NPC card that isn't off", () => {
    const cards = [
      npc("n1", "Hobb"),
      npc("n2", "Linked Lacy", { link: { kind: "character", id: "x", basis: "" } }),
      npc("n3", "Ghost", { activation: "off" }),
      { ...npc("l1", "Great Tree"), type: "location" as const },
      npc("n4", "mira"),
    ];
    expect(castNames(character, persona, cards)).toEqual(["Mira", "The Stranger", "Rowan", "Hobb", "Linked Lacy"]);
  });

  it("leaves the Narrator out and names the player even without a persona", () => {
    expect(castNames(narratorCharacter(), null, [])).toEqual(["{{user}}"]);
  });
});

describe("cast in the prompt", () => {
  const base = { cards: [npc("n1", "Hobb")], currentLocationId: null, authorNote: "", contextSize: 8192, maxTokens: 300 };
  const history = [{ role: "user" as const, content: "Hi." }];

  it("is sent after style, even when the card brings its own prompt and the NPC's keyword didn't fire", () => {
    const character = { ...narratorCharacter(), systemPrompt: "You are a terse butler." };
    const r = buildPrompt({ ...base, character, persona: null, history });
    expect(r.sections.map((s) => s.name).slice(0, 4)).toEqual(["System prompt", "Pacing", "Style", "Cast"]);
    const system = r.turns[0]!.content;
    expect(system).toContain("Named characters in this story: User, Hobb.");
    expect(system).toContain("unless User names them.");
    expect(system).not.toContain("Hobb is here.");
    expect(CAST_INSTRUCTION).toContain("follows logically from the plot");
  });
});
