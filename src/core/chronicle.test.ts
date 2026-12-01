import { describe, expect, it } from "vitest";
import { extractionTurns, findLocation, parseExtraction, recallEntries, type ChronicleEntry } from "./chronicle";

const cards = [
  { id: "harbor", title: "The Harbor", type: "location" },
  { id: "gull", title: "Gilded Gull", type: "location" },
  { id: "captain", title: "Captain Vey", type: "npc" },
];
const ctx = { cards, currentLocation: "Gilded Gull" };

describe("parseExtraction", () => {
  it("reads entries and a scene move, even wrapped in prose and fences", () => {
    const answer = `Sure! Here's the JSON:\n\`\`\`json\n${JSON.stringify({
      entries: [
        { summary: "Mira learned Captain Vey betrayed the guild.", kind: "revelation", importance: 3, keywords: ["Vey", "guild"], involves: ["captain vey", "Nobody"] },
        { summary: "", kind: "event" },
        { summary: "A brawl broke out {by the bar}.", kind: "fight", importance: "2" },
      ],
      scene: { to: "The Harbor", cause: "story", reason: "The guards dragged you there.", description: "Wet docks." },
    })}\n\`\`\`\nHope that helps.`;
    const r = parseExtraction(answer, ctx)!;
    expect(r.entries).toEqual([
      { summary: "Mira learned Captain Vey betrayed the guild.", kind: "revelation", importance: 3, keywords: ["Vey", "guild"], cardIds: ["captain"] },
      { summary: "A brawl broke out {by the bar}.", kind: "event", importance: 2, keywords: [], cardIds: [] },
    ]);
    expect(r.scene).toEqual({ to: "The Harbor", cause: "story", reason: "The guards dragged you there.", description: "Wet docks.", locationId: "harbor" });
  });

  it("ignores a 'move' to where the scene already is, and flags unknown places", () => {
    expect(parseExtraction('{"entries":[],"scene":{"to":"gilded gull","cause":"player"}}', ctx)!.scene).toBeNull();
    expect(parseExtraction('{"entries":[],"scene":{"to":"The Lighthouse","cause":"player"}}', ctx)!.scene).toMatchObject({
      to: "The Lighthouse",
      cause: "player",
      locationId: null,
    });
  });

  it("clips long summaries and returns null with no JSON", () => {
    const r = parseExtraction(JSON.stringify({ entries: [{ summary: "x".repeat(500) }] }), ctx)!;
    expect(r.entries[0]!.summary.length).toBeLessThanOrEqual(300);
    expect(parseExtraction("Nothing changed.", ctx)).toBeNull();
    expect(parseExtraction("{ not json", ctx)).toBeNull();
  });

  it("builds a prompt that names the known places", () => {
    const turns = extractionTurns({ ...ctx, playerName: "Ash", characterName: "Mira", playerMessage: "Hi", reply: "Hello" });
    expect(turns[1]!.content).toContain("Known locations: The Harbor, Gilded Gull");
    expect(turns[1]!.content).toContain("Ash: Hi");
  });
});

describe("recallEntries", () => {
  const e = (turn: number, over: Partial<ChronicleEntry> = {}): ChronicleEntry => ({
    id: `e${turn}`,
    storyId: "s",
    turn,
    summary: `Something at turn ${turn}.`,
    kind: "event",
    cardIds: [],
    keywords: [],
    importance: 1,
    pinned: false,
    ...over,
  });
  const base = { scanText: "", currentLocationId: null, firedCardIds: [], firstVisibleTurn: 100, maxTokens: 10_000, count: (s: string) => s.length };

  it("recalls pinned, important, keyword and location-linked entries only", () => {
    const entries = [
      e(1),
      e(2, { pinned: true }),
      e(3, { importance: 3 }),
      e(4, { keywords: ["lantern"] }),
      e(5, { cardIds: ["harbor"] }),
      e(6, { cardIds: ["vey"] }),
    ];
    const got = recallEntries(entries, { ...base, scanText: "the lantern glows", currentLocationId: "harbor", firedCardIds: ["vey"] });
    expect(got.map((x) => x.turn)).toEqual([2, 3, 4, 5, 6]);
  });

  it("skips entries still visible in the chat", () => {
    expect(recallEntries([e(5, { pinned: true }), e(50, { pinned: true })], { ...base, firstVisibleTurn: 40 }).map((x) => x.turn)).toEqual([5]);
  });

  it("keeps the most useful entries when space is short, in turn order", () => {
    const entries = [e(1, { pinned: true }), e(2, { importance: 3 }), e(3, { importance: 3 })];
    const one = "- Turn 1: Something at turn 1.".length;
    const got = recallEntries(entries, { ...base, maxTokens: one * 2 + 1 });
    expect(got.map((x) => x.turn)).toEqual([1, 3]);
  });
});

describe("findLocation", () => {
  const cards = [
    { id: "1", title: "The lamp room", type: "location", keywords: ["lamp room"] },
    { id: "2", title: "Saltmarrow village", type: "location", keywords: ["village", "the Anchor"] },
    { id: "3", title: "Tamsin Hale", type: "npc", keywords: ["Tamsin"] },
  ];
  it("matches titles loosely, keywords, and partial names", () => {
    expect(findLocation("Lamp Room", cards)?.id).toBe("1");
    expect(findLocation("the village", cards)?.id).toBe("2");
    expect(findLocation("The Anchor", cards)?.id).toBe("2");
    expect(findLocation("Saltmarrow", cards)?.id).toBe("2");
    expect(findLocation("Tamsin", cards)).toBeUndefined();
    expect(findLocation("the sea", cards)).toBeUndefined();
  });

  it("is used for scene moves, and a move to where they already are is ignored", () => {
    const ctx = { cards, currentLocation: "The lamp room" };
    const moved = parseExtraction('{"entries":[],"scene":{"to":"the village","cause":"player","reason":"to ask questions"}}', ctx);
    expect(moved?.scene).toMatchObject({ to: "the village", cause: "player", locationId: "2" });
    expect(parseExtraction('{"entries":[],"scene":{"to":"lamp room","cause":"story"}}', ctx)?.scene).toBeNull();
  });
});

describe("parseExtraction with a small model's mistakes", () => {
  const ctx = { cards: [], currentLocation: null };
  it("keeps the entries when the scene part is garbled", () => {
    const broken =
      '{"entries":[{"summary":"Wren named two people who know the way up.","kind":"event|change|relationship","importance":1,"keywords":["Thorne"]}],\n "scene}:{to:","The keeper\'s cottage","cause:","player"';
    const r = parseExtraction(broken, ctx);
    expect(r?.entries).toHaveLength(1);
    expect(r?.entries[0]).toMatchObject({ summary: "Wren named two people who know the way up.", kind: "event" });
    expect(r?.scene).toBeNull();
  });
  it("takes the first valid kind from a copied list of options", () => {
    const r = parseExtraction('{"entries":[{"summary":"x","kind":"revelation|move"}],"scene":null}', ctx);
    expect(r?.entries[0]?.kind).toBe("revelation");
  });
});
