import { describe, expect, it } from "vitest";
import { starterCharacter } from "./starter";
import { storyToJson, storyToMarkdown, type StoryExportInput } from "./storyExport";

const starter = starterCharacter();
const lamp = { id: "loc1", ...starter.lore.find((c) => c.type === "location")! };
const input: StoryExportInput = {
  story: { id: "s1", title: "The wreck", authorNote: "", currentLocationId: "loc1", createdAt: Date.UTC(2026, 11, 1) },
  messages: [
    { role: "assistant", swipes: ["Hello {{user}}.", "Hi."], activeSwipe: 0, createdAt: 1 },
    { role: "user", swipes: ["Who are you?"], activeSwipe: 0, createdAt: 2 },
    { role: "assistant", swipes: [""], activeSwipe: 0, createdAt: 3 },
  ],
  chronicle: [{ id: "e1", storyId: "s1", turn: 2, summary: "Ash met {{char}}.", kind: "event", cardIds: ["loc1"], keywords: [], importance: 1, pinned: false }],
  cards: [lamp],
  character: { id: "c1", ...starter.character },
  persona: { id: "p1", name: "Ash", description: "A sailor." },
};

describe("story export", () => {
  it("writes a readable transcript with names filled in", () => {
    const md = storyToMarkdown(input);
    expect(md).toContain("# The wreck");
    expect(md).toContain("**Wren:**\n\nHello Ash.");
    expect(md).toContain("**Ash:**\n\nWho are you?");
    expect(md).toContain("- Turn 2: Ash met Wren.");
    expect(md.match(/\*\*Wren:\*\*/g)).toHaveLength(1); // the empty reply is skipped
  });

  it("keeps every version, the chronicle and the cards in JSON", () => {
    const json = JSON.parse(storyToJson(input));
    expect(json.format).toBe("laisee-story");
    expect(json.currentLocation).toBe("The lamp room");
    expect(json.messages[0]).toMatchObject({ text: "Hello {{user}}.", versions: ["Hello {{user}}.", "Hi."], shown: 0 });
    expect(json.messages[1].versions).toBeUndefined();
    expect(json.chronicle[0].involves).toEqual(["The lamp room"]);
    expect(json.cards[0]).not.toHaveProperty("id");
  });
});

describe("starter character", () => {
  it("fits the length limits and comes with every kind of card it teaches", async () => {
    const { LIMITS } = await import("./limits");
    const c = starter.character;
    expect(c.description.length).toBeLessThanOrEqual(LIMITS["character.description"]);
    expect(c.firstMessage.length).toBeLessThanOrEqual(LIMITS["character.firstMessage"]);
    for (const card of starter.lore) expect(card.content.length, card.title).toBeLessThanOrEqual(LIMITS[card.type]);
    expect(new Set(starter.lore.map((x) => x.type))).toEqual(new Set(["premise", "rule", "location", "npc", "item", "lore"]));
    expect(c.avatar.startsWith("data:image/png;base64,")).toBe(true);
  });
});
