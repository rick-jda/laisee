import { describe, expect, it } from "vitest";
import type { ChronicleEntry } from "./chronicle";
import { alwaysFilled, sequelSubjects, cleanSequelDetail, endingOf, entriesAbout, needsSequelDetail, NOTHING_CHANGED, SEQUEL_DETAIL_LIMIT, SEQUEL_ENDING_CHARS, sequelDetailTurns, sequelTitle, withSequelDetail, type SequelSource, type SequelSubject } from "./sequel";

const entry = (id: string, summary: string, more: Partial<ChronicleEntry> = {}): ChronicleEntry => ({
  id,
  storyId: "s",
  turn: 1,
  summary,
  kind: "event",
  cardIds: [],
  keywords: [],
  importance: 2,
  pinned: false,
  ...more,
});

const src = (over: Partial<SequelSource> = {}): SequelSource => ({
  title: "The Drowned Bell",
  campaignId: "drowned-bell",
  playerName: "Ash",
  recap: "Ash and Mira raised the bell from the bay.",
  entries: [
    entry("e1", "Mira stole the map from the Harbor Guild.", { cardIds: ["guild"] }),
    entry("e2", "The lighthouse collapsed in the storm."),
    entry("e3", "Mira Vale was wounded by the guild's enforcer.", { keywords: ["Mira"] }),
    entry("e4", "Mira healed at the chapel.", { replaces: "e3" }),
  ],
  messages: [
    { speaker: "Ash", text: "We did it." },
    { speaker: "Mira Vale", text: "The bell rings again." },
  ],
  ...over,
});

const mira: SequelSubject = { id: "m", kind: "character", name: "Mira Vale", text: "A smuggler.", role: "main" };
const guild: SequelSubject = { id: "guild", kind: "lore", name: "The Harbor Guild", text: "Merchants.", keywords: ["guild"] };
const lighthouse: SequelSubject = { id: "lh", kind: "location", name: "Lighthouse", text: "A tall tower." };
const chapel: SequelSubject = { id: "ch", kind: "location", name: "Old Mill", text: "Quiet." };

describe("entriesAbout", () => {
  it("finds entries tied to the card or naming it, leaving out ones made out of date", () => {
    expect(entriesAbout(mira, src().entries).map((e) => e.id)).toEqual(["e1", "e4"]);
    expect(entriesAbout(guild, src().entries).map((e) => e.id)).toEqual(["e1"]);
    expect(entriesAbout(lighthouse, src().entries).map((e) => e.id)).toEqual(["e2"]);
  });
});

describe("needsSequelDetail", () => {
  it("always fills main and player characters and the premise", () => {
    expect(alwaysFilled({ kind: "character", role: "main" })).toBe(true);
    expect(alwaysFilled({ kind: "character", role: "player" })).toBe(true);
    expect(alwaysFilled({ kind: "premise" })).toBe(true);
    expect(alwaysFilled({ kind: "character", role: "side" })).toBe(false);
    expect(needsSequelDetail({ ...mira, role: "main" }, src({ entries: [] , recap: "" }))).toBe(true);
  });

  it("fills anything else only when the original touched it", () => {
    expect(needsSequelDetail(lighthouse, src())).toBe(true);
    expect(needsSequelDetail(chapel, src())).toBe(false);
    expect(needsSequelDetail(chapel, src({ recap: "They hid at the Old Mill." }))).toBe(true);
  });
});

describe("sequelDetailTurns", () => {
  it("asks for what changed, with the card, the recap, the entries and the ending", () => {
    const withOwn = { ...guild, campaignDetails: [{ id: "d", campaigns: ["drowned-bell"], text: "Run by Mira's aunt here." }, { id: "x", campaigns: ["other"], text: "Unrelated." }] };
    const [system, user] = sequelDetailTurns(withOwn, src(), "The Drowned Bell II");
    expect(system!.content).toContain('the lore card "The Harbor Guild"');
    expect(system!.content).toContain("The Drowned Bell II");
    expect(system!.content).toContain(NOTHING_CHANGED);
    expect(user!.content).toContain("Merchants.");
    expect(user!.content).toContain('Already true of it in "The Drowned Bell":\nRun by Mira\'s aunt here.');
    expect(user!.content).not.toContain("Unrelated.");
    expect(user!.content).toContain("- Mira stole the map from the Harbor Guild.");
    expect(user!.content).not.toContain("lighthouse");
    expect(user!.content).toContain("How the story ended:\nAsh: We did it.\n\nMira Vale: The bell rings again.");
  });

  it("writes {{char}} and {{user}} out: the character itself, or on a card the main character", () => {
    const user = (x: SequelSubject) => sequelDetailTurns(x, src({ mainName: "Wren" }), "")[1]!.content;
    expect(user({ ...mira, text: "{{char}} owes {{user}}." })).toContain("Mira Vale owes Ash.");
    expect(user({ ...guild, text: "{{char}} once ran it." })).toContain("Wren once ran it.");
  });

  it("names a character's role", () => {
    expect(sequelDetailTurns({ ...mira, role: "player" }, src(), "")[0]!.content).toContain("the character the player plays");
    expect(sequelDetailTurns({ ...mira, role: "side" }, src(), "")[0]!.content).toContain("a side character");
  });
});

describe("endingOf", () => {
  it("keeps the newest messages that fit, cutting the last one from its start when it alone is too long", () => {
    const long = "x".repeat(SEQUEL_ENDING_CHARS * 2);
    const out = endingOf([{ speaker: "A", text: "old" }, { speaker: "B", text: long }]);
    expect(out.startsWith("B: …")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(SEQUEL_ENDING_CHARS);
    expect(endingOf([{ speaker: "A", text: " " }])).toBe("");
  });
});

describe("cleanSequelDetail", () => {
  it("drops labels, fences and thinking, and reads NOTHING as no entry", () => {
    expect(cleanSequelDetail("```\nDetails: Mira lost her ship.\n```")).toBe("Mira lost her ship.");
    expect(cleanSequelDetail("Mira Vale: Mira lost her ship.", "Mira Vale")).toBe("Mira lost her ship.");
    expect(cleanSequelDetail("<think>hm</think>NOTHING.")).toBe("");
    expect(cleanSequelDetail("Nothing changed.")).toBe("");
    expect(cleanSequelDetail("  ")).toBe("");
  });

  it("stays within the limit, at a sentence end", () => {
    const out = cleanSequelDetail("A long sentence here. ".repeat(200));
    expect(out.length).toBeLessThanOrEqual(SEQUEL_DETAIL_LIMIT);
    expect(out.endsWith(".")).toBe(true);
  });
});

describe("withSequelDetail", () => {
  it("adds one entry naming only the sequel, leaving the others alone", () => {
    const before = [{ id: "d", campaigns: ["drowned-bell"], text: "Old." }];
    expect(withSequelDetail(before, "Bell II", "New.", () => "n")).toEqual([...before, { id: "n", campaigns: ["bell-ii"], text: "New." }]);
    expect(withSequelDetail(before, "bell-ii", "  ", () => "n")).toBe(before);
  });
});

describe("sequelTitle", () => {
  it("numbers the sequel", () => {
    expect(sequelTitle("The Drowned Bell")).toBe("The Drowned Bell II");
    expect(sequelTitle("The Drowned Bell II")).toBe("The Drowned Bell III");
    expect(sequelTitle("Salvage Run 2")).toBe("Salvage Run 3");
    expect(sequelTitle("")).toBe("Untitled II");
  });
});

describe("sequelSubjects", () => {
  it("lists mains, the player, side characters, then cards by type, without the Narrator or cast cards", () => {
    const ch = (id: string, name: string) => ({ id, name, description: `${name}.` });
    const card = (id: string, type: "lore" | "location" | "premise" | "npc", cast = false) => ({ id, type, title: id, content: "", keywords: [], ...(cast ? { cast } : {}) });
    const out = sequelSubjects({
      mainId: "narr",
      playerId: "p",
      cast: [{ characterId: "s" }, { characterId: "m2", role: "main" }],
      characters: [ch("narr", "Narrator"), ch("p", "Ash"), ch("s", "Hobb"), ch("m2", "Mira")],
      cards: [card("lore1", "lore"), card("loc1", "location"), card("s", "npc", true), card("pr", "premise")],
      isNarrator: (id) => id === "narr",
    });
    expect(out.map((s) => [s.id, s.kind, s.role ?? ""])).toEqual([
      ["m2", "character", "main"],
      ["p", "character", "player"],
      ["s", "character", "side"],
      ["pr", "premise", ""],
      ["loc1", "location", ""],
      ["lore1", "lore", ""],
    ]);
  });
});
