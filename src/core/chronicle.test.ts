import { describe, expect, it } from "vitest";
import { cleanRecap, entriesForRecap, extractionTurns, findLocation, isRepeat, latestRecap, parseExtraction, RECAP_AFTER, RECAP_LIMIT, recapLooksSane, recallEntries, type ChronicleEntry } from "./chronicle";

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
      { summary: "Mira learned Captain Vey betrayed the guild.", kind: "revelation", importance: 3, keywords: ["Vey", "guild"], cardIds: ["captain"], at: 0 },
      { summary: "A brawl broke out {by the bar}.", kind: "event", importance: 2, keywords: [], cardIds: [], at: 0 },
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
    const turns = extractionTurns({ ...ctx, playerName: "Ash", characterName: "Mira", exchanges: [{ player: "Hi", reply: "Hello" }], known: [] });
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

  it("leaves out entries a newer one made out of date", () => {
    const entries = [e(1, { pinned: true, summary: "Mira was wounded." }), e(2, { pinned: true, replaces: "e1", summary: "Mira healed." })];
    expect(recallEntries(entries, base).map((x) => x.turn)).toEqual([2]);
  });

  it("always brings back the few entries just above the memory line", () => {
    const entries = [1, 2, 3, 4, 5, 6].map((t) => e(t));
    expect(recallEntries(entries, { ...base, firstVisibleTurn: 6 }).map((x) => x.turn)).toEqual([3, 4, 5]);
  });

  it("puts what matters now before what is merely important, and lets the recap cover old important ones", () => {
    const entries = [e(1, { importance: 3 }), e(2, { keywords: ["lantern"] }), e(20, { importance: 3 }), ...[30, 31, 32].map((t) => e(t))];
    const line = (t: number) => `- Turn ${t}: Something at turn ${t}.`.length;
    const got = recallEntries(entries, { ...base, scanText: "lantern", recapUpto: 10, maxTokens: line(2) + line(30) * 3 });
    expect(got.map((x) => x.turn)).toEqual([2, 30, 31, 32]);
    // With room, the uncovered important entry joins; the covered one doesn't.
    expect(recallEntries(entries, { ...base, scanText: "lantern", recapUpto: 10 }).map((x) => x.turn)).toEqual([2, 20, 30, 31, 32]);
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

describe("catch-up passes", () => {
  const known = [{ ref: "E1", summary: "Mira was wounded by the guard." }];
  const exchanges = [
    { player: "We run.", reply: "Mira limps after you." },
    { player: "", reply: "Days later, Mira's wound has closed." },
  ];
  it("numbers several exchanges and lists what's already recorded", () => {
    const user = extractionTurns({ ...ctx, playerName: "Ash", characterName: "Mira", exchanges, known })[1]!.content;
    expect(user).toContain("[E1] Mira was wounded by the guard.");
    expect(user).toContain("Exchange 1:\nAsh: We run.");
    // A reply that followed another reply has no player line.
    expect(user).toContain("Exchange 2:\nMira: Days later");
  });

  it("ties entries to their exchange, takes updates, and drops repeats", () => {
    const answer = JSON.stringify({
      entries: [
        { summary: "Mira was wounded by the guard.", kind: "change" },
        { summary: "Mira's wound healed.", kind: "change", at: 2, updates: "[e1]" },
        { summary: "Ash and Mira fled the city.", kind: "move", at: 1 },
        { summary: "Ash and Mira fled from the city.", kind: "move", at: 1 },
        { summary: "Something else.", at: 9, updates: "E7" },
      ],
      scene: null,
    });
    const r = parseExtraction(answer, { ...ctx, exchanges, known })!;
    expect(r.entries.map((x) => [x.summary, x.at, x.updates])).toEqual([
      ["Mira's wound healed.", 1, "E1"],
      ["Ash and Mira fled the city.", 0, undefined],
      ["Something else.", 1, undefined],
    ]);
  });

  it("spots repeats with a word or two changed", () => {
    expect(isRepeat("Mira admitted she sold the map to the guild.", "Mira admitted that she sold the map to the Guild.")).toBe(true);
    expect(isRepeat("Mira sold the map.", "Mira burned the map in the hearth.")).toBe(false);
  });
});

describe("recap", () => {
  const e = (turn: number, over: Partial<ChronicleEntry> = {}): ChronicleEntry => ({
    id: `e${turn}`, storyId: "s", turn, summary: `S${turn}.`, kind: "event", cardIds: [], keywords: [], importance: 1, pinned: false, ...over,
  });
  it("waits until enough entries have scrolled out of view, unless asked", () => {
    const entries = Array.from({ length: RECAP_AFTER + 2 }, (_, i) => e(i + 1));
    expect(entriesForRecap(entries, null, RECAP_AFTER)).toBeNull();
    expect(entriesForRecap(entries, null, RECAP_AFTER, true)?.length).toBe(RECAP_AFTER - 1);
    expect(entriesForRecap(entries, null, 100)?.length).toBe(RECAP_AFTER + 2);
    const recap = { id: "r", storyId: "s", uptoTurn: 5, text: "x" };
    expect(entriesForRecap(entries, recap, 100, true)?.map((x) => x.turn)[0]).toBe(6);
  });

  it("skips out-of-date entries and picks the newest recap", () => {
    const entries = [e(1), e(2, { replaces: "e1" })];
    expect(entriesForRecap(entries, null, 100, true)?.map((x) => x.turn)).toEqual([2]);
    expect(latestRecap([{ id: "a", storyId: "s", uptoTurn: 4, text: "" }, { id: "b", storyId: "s", uptoTurn: 9, text: "" }])?.id).toBe("b");
  });

  it("tidies the model's answer", () => {
    expect(cleanRecap("```\nRecap:\nAsh met Mira.\n```")).toBe("Ash met Mira.");
    const long = cleanRecap("Ash walked far. ".repeat(200));
    expect(long.length).toBeLessThanOrEqual(RECAP_LIMIT);
    expect(long.endsWith(".")).toBe(true);
    // CJK recaps cut at a whole sentence ender, not mid-stream (a hard clip
    // would end with the ellipsis clip() adds instead).
    const sentence = "アッシュはミラに会ったよ。";
    const cjkLong = sentence.repeat(200);
    const cjk = cleanRecap(cjkLong);
    expect(cjk.length).toBeLessThanOrEqual(RECAP_LIMIT);
    expect(cjk.endsWith("。")).toBe(true);
    expect(cjkLong.startsWith(cjk)).toBe(true);
  });

  it("keeps corrections that flip an event out of the dedupe", () => {
    // Word overlap is ~1.0 here; the flip is the whole point of the correction.
    expect(isRepeat("Mira did not leave the guild.", "Mira did leave the guild.")).toBe(false);
    expect(isRepeat("Mira left the guild.", "Mira left the guild.")).toBe(true);
    // Synonymous negations in otherwise identical sentences still dedupe.
    expect(isRepeat("The debt was not settled before the storm arrived at the harbor that night.", "The debt was never settled before the storm arrived at the harbor that night.")).toBe(true);
    // Extra wording around a flip doesn't hide it.
    expect(isRepeat("Ash paid the debt.", "Ash did not pay the debt, not yet.")).toBe(false);
    // Contractions count with a curly apostrophe too, the way models often write them.
    expect(isRepeat("Mira did leave the guild at dawn.", "Mira didn\u2019t leave the guild at dawn.")).toBe(false);
    expect(isRepeat("Mira didn\u2019t leave the guild at dawn.", "Mira didn't leave the guild at dawn.")).toBe(true);
  });

  it("gates recaps that don't match the story they claim to cover", () => {
    const covered = [e(1, { summary: "Mira met Ash at the dock." }), e(2, { summary: "Captain Vey betrayed the guild." })];
    // A garbage answer shares no content word with the entries it claims to cover.
    expect(recapLooksSane(null, covered, "Sure! Here is a summary of the conversation.")).toBe(false);
    // A real recap of the same entries passes.
    expect(recapLooksSane(null, covered, "Mira met Ash at the dock, and Captain Vey betrayed the guild.")).toBe(true);
    // An empty answer never passes.
    expect(recapLooksSane(null, covered, "   ")).toBe(false);
    // A substantial previous recap collapsing to a fraction of itself is rejected
    // even when it mentions the right things.
    const prev = "Mira met Ash at the dock. ".repeat(30);
    expect(recapLooksSane(prev, covered, "Mira met Ash at the dock.")).toBe(false);
    expect(recapLooksSane(prev, covered, `${prev}More later.`)).toBe(true);
    // Entries with too few content words to judge: only the shrink rule applies.
    expect(recapLooksSane(null, [e(1, { summary: "It went bad." })], "Something went wrong.")).toBe(true);
  });
});
