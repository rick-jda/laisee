import { describe, expect, it } from "vitest";
import type { Character } from "./cards/types";
import { asPlayer, castCard, playerText, sideCardText, simpleCharacter } from "./storyCast";

const base = simpleCharacter("c1", "Mira Vell", "{{char}} keeps the lighthouse and distrusts strangers.");
const noSide: Character = { ...base, side: undefined, personality: "Dry." };

describe("story cast", () => {
  it("sends a side character with their side version, or their description cut short", () => {
    expect(sideCardText({ ...base, side: "{{char}}, a keeper." })).toBe("Mira Vell, a keeper.");
    expect(sideCardText(noSide)).toBe("Mira Vell keeps the lighthouse and distrusts strangers.\n\nPersonality: Dry.");
  });

  it("uses a Form's side version only through the prompt, not the card", () => {
    const formed = { ...base, side: "Card side.", forms: [{ id: "f1", name: "Wolf", side: "Wolf side." }] };
    expect(sideCardText(formed)).toBe("Card side.");
  });

  it("makes a side character an NPC card with their name as keywords and extras added", () => {
    const card = castCard({ characterId: "c1", activation: "always", keywords: ["lamp", "Mira"], priority: 2 }, base);
    expect(card).toMatchObject({ id: "c1", type: "npc", title: "Mira Vell", activation: "always", keywords: ["Mira Vell", "Mira", "lamp"], priority: 2, cast: true });
  });

  it("sends the player's character as their side version, with {{char}} as {{user}}", () => {
    expect(playerText({ ...base, side: "{{char}} is a keeper." })).toBe("{{user}} is a keeper.");
    const long = { ...noSide, description: `${"A sentence about them. ".repeat(60)}` };
    expect(playerText(long).length).toBeLessThanOrEqual(600);
    expect(asPlayer(base)).toMatchObject({ id: "c1", name: "Mira Vell", description: "{{user}} keeps the lighthouse and distrusts strangers." });
  });
});
