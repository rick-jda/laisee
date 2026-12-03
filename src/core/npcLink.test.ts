import { describe, expect, it } from "vitest";
import type { Character, Persona } from "./cards/types";
import {
  NPC_TARGET,
  cleanNpc,
  cutNpc,
  isStale,
  linkedNpcCard,
  linkedSource,
  npcKeywords,
  npcLooks,
  npcNeedsSummary,
  npcSourceFromCharacter,
  npcSourceFromPersona,
  npcTurns,
  parseLink,
  separateCopy,
  sourceBasis,
} from "./npcLink";

const mira: Character = {
  id: "c1",
  name: "Mira Vell",
  description: "{{char}} keeps the lighthouse and distrusts {{user}}.",
  personality: "Stubborn, dry.",
  scenario: "A storm.",
  firstMessage: "",
  alternateGreetings: [],
  exampleDialogue: "",
  systemPrompt: "",
  postHistoryInstructions: "",
  creatorNotes: "",
  creator: "",
  characterVersion: "",
  tags: [],
  avatar: "data:image/png;base64,AAA",
  expressions: [{ name: "angry", image: "data:image/png;base64,BBB" }],
  sourceData: {},
};
const ash: Persona = { id: "p1", name: "Ash", description: "{{user}} is a courier with a limp." };
const long = "Mira keeps a lighthouse on a storm-battered coast. ".repeat(40).trim();

describe("linked NPC text", () => {
  it("writes the character's own placeholder out as their name, keeping {{user}} as the new player", () => {
    const out = cutNpc(npcSourceFromCharacter(mira));
    expect(out).toEqual({ content: "Mira Vell keeps the lighthouse and distrusts {{user}}.\n\nPersonality: Stubborn, dry.", how: "none" });
    // In a persona, {{user}} was the persona itself.
    expect(cutNpc(npcSourceFromPersona(ash)).content).toBe("Ash is a courier with a limp.");
  });

  it("asks the model only when the card is too long, and asks it to keep how they talk", () => {
    expect(npcNeedsSummary(npcSourceFromCharacter(mira))).toBe(false);
    const big = npcSourceFromCharacter({ ...mira, description: long });
    expect(npcNeedsSummary(big)).toBe(true);
    const [system, user] = npcTurns(big);
    expect(system!.content).toContain(`at most ${NPC_TARGET} characters`);
    expect(system!.content).toContain("how they talk");
    expect(user!.content).toContain("Personality:\nStubborn, dry.");
    const cut = cutNpc(big);
    expect(cut.how).toBe("cut");
    expect(cut.content.length).toBeLessThanOrEqual(NPC_TARGET);
  });

  it("tidies the model's answer", () => {
    const src = npcSourceFromCharacter(mira);
    expect(cleanNpc("```\n**Mira Vell:**\n{{char}} tends the light.\n```", src)).toEqual({ content: "Mira Vell tends the light.", how: "model" });
  });
});

describe("linked NPC cards", () => {
  it("makes a keyword NPC named after the source, triggered by full and first name", () => {
    const src = npcSourceFromCharacter(mira);
    const card = linkedNpcCard(src, cutNpc(src), "n1");
    expect(card).toMatchObject({ id: "n1", type: "npc", title: "Mira Vell", activation: "keyword", keywords: ["Mira Vell", "Mira"], link: { kind: "character", id: "c1" } });
    expect(npcKeywords("Ash")).toEqual(["Ash"]);
  });

  it("notices a change to the source's text, but not to its portrait", () => {
    const src = npcSourceFromCharacter(mira);
    const card = linkedNpcCard(src, cutNpc(src), "n1");
    expect(isStale(card, src)).toBe(false);
    expect(isStale(card, npcSourceFromCharacter({ ...mira, avatar: "" }))).toBe(false);
    expect(isStale(card, npcSourceFromCharacter({ ...mira, personality: "Warm." }))).toBe(true);
    expect(sourceBasis(src)).not.toBe(sourceBasis({ ...src, name: "Mira" }));
  });

  it("keeps the player's settings on an update, and swaps a changed name in the keywords", () => {
    const src = npcSourceFromCharacter(mira);
    const first = { ...linkedNpcCard(src, cutNpc(src), "n1"), activation: "always" as const, priority: 5, keywords: ["Mira Vell", "Mira", "keeper"] };
    const renamed = npcSourceFromCharacter({ ...mira, name: "Mira Holt" });
    const next = linkedNpcCard(renamed, cutNpc(renamed), "ignored", first);
    expect(next).toMatchObject({ id: "n1", title: "Mira Holt", activation: "always", priority: 5, keywords: ["keeper", "Mira Holt", "Mira"] });
    expect(isStale(next, renamed)).toBe(false);
  });

  it("shows the source's portrait while linked, and keeps it on a separate copy", () => {
    const src = npcSourceFromCharacter(mira);
    const card = linkedNpcCard(src, cutNpc(src), "n1");
    expect(linkedSource(card, [mira], [])?.name).toBe("Mira Vell");
    expect(npcLooks(card, [mira], [])).toMatchObject({ avatar: mira.avatar, expressions: mira.expressions });
    const copy = separateCopy(card, src, "n2");
    expect(copy.link).toBeUndefined();
    expect(copy).toMatchObject({ id: "n2", title: "Mira Vell", content: card.content, avatar: mira.avatar, expressions: mira.expressions });
    // With the source gone, the copy shows its own.
    expect(npcLooks(copy, [], []).avatar).toBe(mira.avatar);
  });

  it("reads stored links and ignores junk", () => {
    expect(parseLink('{"kind":"persona","id":"p1","basis":"x"}')).toEqual({ kind: "persona", id: "p1", basis: "x" });
    expect(parseLink("")).toBeNull();
    expect(parseLink("{nope")).toBeNull();
    expect(parseLink('{"kind":"lore","id":"x"}')).toBeNull();
  });
});
