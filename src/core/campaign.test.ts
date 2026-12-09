import { describe, expect, it } from "vitest";
import { builderSystemPrompt, builderTurns, campaignPlan, draftCampaignId, libraryCampaignCard, mergeCards, mergeDetails, parseDetailsBlock, normalizeCampaignCard, roleOf, switchRole, missingParts, parseCardBlock, splitCampaignReply, type CampaignCard } from "./campaign";

let n = 0;
const id = () => `id${++n}`;

const reply = `Lovely. Here it is:

<laisee-card>
type: location
title: The Drowned Bell
keywords: Drowned Bell, tavern
content:
A low harbour tavern.
Its bell rings before storms.
</laisee-card>

Next, shall we write the opening scene?`;

describe("splitCampaignReply", () => {
  it("takes card blocks out of the chat text", () => {
    const { text, cards, writing } = splitCampaignReply(reply);
    expect(text).toBe("Lovely. Here it is:\n\nNext, shall we write the opening scene?");
    expect(writing).toBe(false);
    expect(cards).toEqual([
      { kind: "location", title: "The Drowned Bell", content: "A low harbour tavern.\nIts bell rings before storms.", personality: "", keywords: ["Drowned Bell", "tavern"] },
    ]);
  });

  it("hides a card that is still streaming in", () => {
    const partial = reply.slice(0, reply.indexOf("Its bell"));
    expect(splitCampaignReply(partial)).toEqual({ text: "Lovely. Here it is:", cards: [], details: [], writing: true });
    expect(splitCampaignReply("Here it is: <laisee-ca").text).toBe("Here it is:");
  });

  it("drops code fences a model puts around the block, and reasoning", () => {
    const fenced = "<think>plan</think>Done!\n```\n<laisee-card>\ntype: rule\ntitle: Voice\ncontent: Second person.\n</laisee-card>\n```";
    const { text, cards } = splitCampaignReply(fenced);
    expect(text).toBe("Done!");
    expect(cards[0]).toMatchObject({ kind: "rule", title: "Voice", content: "Second person." });
  });
});

describe("parseCardBlock", () => {
  it("reads a main character with personality and loose labels", () => {
    expect(parseCardBlock("**Type:** Main character\nName: Wren\npersonality: Dry and kind.\nDescription: Keeps the lighthouse.")).toEqual({
      kind: "character",
      title: "Wren",
      content: "Keeps the lighthouse.",
      personality: "Dry and kind.",
      keywords: [],
      role: "main",
    });
  });

  it("takes unlabelled text as the content and names an untitled opening", () => {
    expect(parseCardBlock("type: opening scene\nYou wake to the sound of gulls.")).toMatchObject({ kind: "opening", title: "Opening scene", content: "You wake to the sound of gulls." });
  });

  it("ignores blocks with an unknown type or no text", () => {
    expect(parseCardBlock("type: spaceship\ncontent: big")).toBeNull();
    expect(parseCardBlock("type: lore\ntitle: Empty\ncontent:")).toBeNull();
  });
});

describe("mergeCards", () => {
  const base: CampaignCard[] = [
    { id: "a", kind: "location", title: "The Drowned Bell", content: "old", personality: "", keywords: [] },
    { id: "b", kind: "premise", title: "Storm coast", content: "old premise", personality: "", keywords: [] },
  ];

  it("replaces a card with the same type and title, keeping its place and id", () => {
    const out = mergeCards(base, [{ kind: "location", title: "the drowned bell", content: "new", personality: "", keywords: [] }], id);
    expect(out.map((c) => [c.id, c.content])).toEqual([["a", "new"], ["b", "old premise"]]);
  });

  it("keeps one premise, character and opening, whatever the title", () => {
    const out = mergeCards(base, [{ kind: "premise", title: "Renamed", content: "new premise", personality: "", keywords: [] }], id);
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ id: "b", title: "Renamed" });
  });

  it("adds new cards at the end", () => {
    const out = mergeCards(base, [{ kind: "npc", title: "Tamsin", content: "Reeve.", personality: "", keywords: [] }], id);
    expect(out).toHaveLength(3);
    expect(out[2]!.title).toBe("Tamsin");
  });
});

describe("campaignPlan", () => {
  const card = (kind: CampaignCard["kind"], title: string, content = `${title} text`, extra: Partial<CampaignCard> = {}): CampaignCard => ({
    id: id(),
    kind,
    title,
    content,
    personality: "",
    keywords: [],
    ...extra,
  });

  it("makes a Narrator campaign when there is no main character", () => {
    const plan = campaignPlan([card("premise", "Storm coast"), card("location", "Harbour"), card("location", "Cliffs"), card("character", "Tamsin", "A reeve.", { role: "side", keywords: ["Tamsin", "reeve"] }), card("opening", "Opening scene", "You wake.")]);
    expect(plan.character).toBeNull();
    expect(plan.sides).toEqual([{ character: expect.objectContaining({ name: "Tamsin", description: "A reeve." }), keywords: ["reeve"] }]);
    expect(plan.title).toBe("Storm coast");
    expect(plan.opening).toBe("You wake.");
    expect(plan.cards.map((c) => [c.type, c.activation, c.keywords, c.priority])).toEqual([
      ["premise", "always", [], 0],
      ["location", "current", ["Harbour"], 10],
      ["location", "current", ["Cliffs"], 0],
    ]);
    expect(plan.startIndex).toBe(1);
  });

  it("gives a main character the opening scene as their greeting", () => {
    const plan = campaignPlan([card("character", "Wren", "Keeper.", { personality: "Dry." }), card("opening", "Opening scene", "Tea?")]);
    expect(plan.title).toBe("Story with Wren");
    expect(plan.character).toMatchObject({ name: "Wren", description: "Keeper.", personality: "Dry.", firstMessage: "Tea?" });
    expect(plan.startIndex).toBeNull();
  });

  it("keeps keywords the player chose and skips untitled cards", () => {
    const plan = campaignPlan([card("lore", "Wreckers", "x", { keywords: ["false light"] }), card("item", "  ")]);
    expect(plan.cards).toHaveLength(1);
    expect(plan.cards[0]!.keywords).toEqual(["false light"]);
  });

  it("names what is still missing", () => {
    expect(missingParts([card("premise", "P")])).toHaveLength(4);
  });
});

describe("builder prompt", () => {
  it("lists the current cards so the player's edits are what the builder sees", () => {
    const system = builderSystemPrompt([{ id: "a", kind: "character", title: "Wren", content: "Keeper.", personality: "Dry.", keywords: [] }]);
    expect(system).toContain("[main_character] Wren\npersonality: Dry.\nKeeper.");
    // Lacy greets once (in the opening message) and acts on clear requests without re-confirming.
    expect(system).toContain("never introduce yourself");
    expect(system).toContain("write it right away");
    expect(system).not.toContain("Shall I write this card?");
    expect(system.startsWith("You are Lacy")).toBe(true);
    expect(system).toContain("one card at a time");
    expect(system).toContain("a card missing from this list was deleted");
  });

  it("drops the oldest chat when the context runs short, and never opens with the builder", () => {
    const messages = [
      { role: "assistant" as const, content: "Hello" },
      ...Array.from({ length: 40 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: `${i} ${"word ".repeat(100)}` })),
    ];
    const turns = builderTurns({ messages, cards: [] }, 4096, 800);
    expect(turns[0]!.role).toBe("system");
    expect(turns[1]!.role).toBe("user");
    expect(turns.length).toBeLessThan(messages.length);
    expect(turns.at(-1)!.content.startsWith("39 ")).toBe(true);
  });
});

describe("cards written as a code block", () => {
  const fenced = "Here's the card.\n\n```laisee-card\ntype: npc\ntitle: Odile\nkeywords: Odile\ncontent:\nThe lighthouse keeper.\n```\n\nShall we add a location next?";

  it("reads a block labelled laisee-card as a card", () => {
    const { text, cards, writing } = splitCampaignReply(fenced);
    expect(text).toBe("Here's the card.\n\nShall we add a location next?");
    expect(writing).toBe(false);
    expect(cards).toEqual([{ kind: "character", role: "side", title: "Odile", content: "The lighthouse keeper.", personality: "", keywords: ["Odile"] }]);
  });

  it("hides the block while it streams in", () => {
    expect(splitCampaignReply(fenced.slice(0, fenced.indexOf("content:")))).toEqual({ text: "Here's the card.", cards: [], details: [], writing: true });
    expect(splitCampaignReply("Here's the card.\n\n```laisee-ca").text).toBe("Here's the card.");
  });

  it("leaves a labelled block that isn't a card in the chat", () => {
    const odd = "Like this:\n```laisee-card\nA tavern by the sea.\n```";
    expect(splitCampaignReply(odd)).toEqual({ text: odd, cards: [], details: [], writing: false });
  });

  it("still hides an open tag card when an earlier ordinary block is closed", () => {
    const r = splitCampaignReply("Ideas:\n```\n- a\n```\nWriting it now.\n<laisee-card>\ntype: lore");
    expect(r.writing).toBe(true);
    expect(r.text).toBe("Ideas:\n```\n- a\n```\nWriting it now.");
  });
});

describe("characters and their roles", () => {
  const written = (type: string, name: string, extra = "") => parseCardBlock(`type: ${type}\ntitle: ${name}\npersonality: Gruff.\n${extra}content:\n${name} text.`)!;
  const wren: CampaignCard = { id: "w", kind: "character", title: "Wren", content: "Keeper.", personality: "Dry.", keywords: [], role: "main" };

  it("reads every character as one kind of card, the type giving the role", () => {
    expect(written("main_character", "Wren")).toMatchObject({ kind: "character", role: "main" });
    expect(written("Main Character", "Wren")).toMatchObject({ kind: "character", role: "main" });
    expect(written("side_character", "Hobb")).toMatchObject({ kind: "character", role: "side" });
    expect(written("npc", "Hobb")).toMatchObject({ kind: "character", role: "side" });
    for (const type of ["player_character", "persona", "your_character", "**Persona**"]) expect(written(type, "Ash")).toMatchObject({ kind: "character", role: "player" });
    expect(written("main_character", "Wren").loose).toBeUndefined();
  });

  it("reads a side version", () => {
    expect(written("side_character", "Hobb", "side: A ferryman who sees everything.\n")).toMatchObject({ side: "A ferryman who sees everything.", content: "Hobb text." });
  });

  it("adds a second plain character with another name as a side character", () => {
    const out = mergeCards([wren], [written("character", "Tamsin")], id);
    expect(out[0]).toEqual(wren);
    expect(out[1]).toMatchObject({ kind: "character", role: "side", title: "Tamsin", content: "Tamsin text.", personality: "Gruff.", keywords: ["Tamsin"] });
  });

  it("lets a plain character with the same name update a character in their role, and main_character add another", () => {
    expect(mergeCards([wren], [written("character", "wren")], id)).toEqual([{ ...wren, title: "wren", content: "wren text.", personality: "Gruff." }]);
    const two = mergeCards([wren], [written("main_character", "Ash")], id);
    expect(two.map((c) => [roleOf(c), c.title])).toEqual([
      ["main", "Wren"],
      ["main", "Ash"],
    ]);
  });

  it("moves a character to another role when written under the other type, keeping their side version", () => {
    const out = mergeCards([{ ...wren, side: "Short Wren." }], [written("side_character", "Wren")], id);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "w", role: "side", side: "Short Wren.", content: "Wren text." });
  });

  it("keeps one character played by the player", () => {
    const out = mergeCards([{ ...wren, role: "player" }], [written("player_character", "Ash")], id);
    expect(out.map((c) => [c.title, roleOf(c)])).toEqual([
      ["Wren", "side"],
      ["Ash", "player"],
    ]);
  });

  it("switches a card's role, keeping everything else", () => {
    const side = switchRole(wren, "side");
    expect(side).toMatchObject({ kind: "character", role: "side", personality: "Dry.", content: "Keeper.", keywords: ["Wren"] });
    expect(switchRole(side, "player")).toMatchObject({ role: "player" });
    expect(roleOf({ kind: "lore" })).toBeNull();
    expect(roleOf({ kind: "character" })).toBe("main");
  });

  it("reads NPC and persona cards from older drafts as characters", () => {
    expect(normalizeCampaignCard({ id: "n", kind: "npc", title: "Hobb", content: "Ferryman.", personality: "", keywords: [] })).toMatchObject({ kind: "character", role: "side", side: "Ferryman." });
    expect(normalizeCampaignCard({ id: "p", kind: "persona", title: "Ash", content: "Courier.", personality: "", keywords: [] })).toMatchObject({ kind: "character", role: "player", side: "Courier." });
  });

  it("plans several main characters: the first opens the story, the rest join it", () => {
    const plan = campaignPlan([wren, { ...wren, id: "a", title: "Ash", content: "A drifter." }, { id: "o", kind: "opening", title: "Opening scene", content: "Rain.", personality: "", keywords: [] }]);
    expect(plan.character).toMatchObject({ name: "Wren", firstMessage: "Rain." });
    expect(plan.mains.map((m) => [m.name, m.firstMessage])).toEqual([["Ash", ""]]);
    expect(plan.title).toBe("Story with Wren and Ash");
  });

  it("plans the player's character in full, with their side version", () => {
    const plan = campaignPlan([{ ...wren, role: "player", side: "Wren, a keeper." }]);
    expect(plan.character).toBeNull();
    expect(plan.player).toMatchObject({ name: "Wren", description: "Keeper.", personality: "Dry.", side: "Wren, a keeper." });
  });

  it("makes the first plain character the main character", () => {
    expect(mergeCards([], [written("character", "Wren")], id)[0]).toMatchObject({ kind: "character", role: "main", title: "Wren" });
  });

  it("explains the roles to the builder and lists each character under their role's type", () => {
    const system = builderSystemPrompt([wren, { ...wren, id: "h", title: "Hobb", role: "side", side: "A ferryman." }]);
    expect(system).toContain("main_character, side_character or player_character");
    expect(system).toContain("[main_character] Wren\npersonality: Dry.\nKeeper.");
    expect(system).toContain("[side_character] Hobb\npersonality: Dry.\nside: A ferryman.\nKeeper.");
    expect(system).not.toContain("[persona]");
    expect(system).not.toContain("- persona:");
  });
});

describe("drafts saved before the rename to LAISEE", () => {
  it("still reads cards in the old tag", () => {
    const r = splitCampaignReply("Done.\n<lmrp-card>\ntype: rule\ntitle: Voice\ncontent: Second person.\n</lmrp-card>");
    expect(r.text).toBe("Done.");
    expect(r.cards.map((c) => c.title)).toEqual(["Voice"]);
  });

  it("still reads a block labelled with the old tag", () => {
    const r = splitCampaignReply("Here.\n\n```lmrp-card\ntype: npc\ntitle: Odile\ncontent:\nThe keeper.\n```");
    expect(r.cards.map((c) => c.title)).toEqual(["Odile"]);
  });
});

describe("Campaign-Specific Details in the builder", () => {
  const tag = (body: string) => `<laisee-card>\n${body}\n</laisee-card>`;

  it("reads a campaign_details block apart from cards", () => {
    const reply = `Got it.\n${tag("type: campaign_details\ntitle: Old Hobb\nreuse: 2\ncontent:\nHe is the smugglers' king here.")}`;
    const out = splitCampaignReply(reply);
    expect(out.text).toBe("Got it.");
    expect(out.cards).toEqual([]);
    expect(out.details).toEqual([{ title: "Old Hobb", text: "He is the smugglers' king here.", reuse: [2] }]);
    expect(parseDetailsBlock("type: campaign details\ntitle: Hobb\nreuse: 1, 3")).toEqual({ title: "Hobb", text: "", reuse: [1, 3] });
    expect(parseDetailsBlock("type: campaign_details\ntitle: Hobb\ncontent: none")).toEqual({ title: "Hobb", text: "", reuse: [], clear: true });
    expect(parseDetailsBlock("type: location\ntitle: Hobb\ncontent: x")).toBeNull();
  });

  it("puts details on the named character, mapping reuse numbers to entries", () => {
    const hobb: CampaignCard = { id: "h", kind: "character", title: "Old Hobb", content: "Ferryman.", personality: "", keywords: [], role: "side", libraryId: "lib" };
    const entriesOf = () => [
      { id: "e1", campaigns: ["a"], text: "One." },
      { id: "e2", campaigns: ["b"], text: "Two." },
    ];
    const [after] = mergeDetails([hobb], [{ title: "old hobb", text: "New here.", reuse: [2, 9] }], entriesOf);
    expect(after).toMatchObject({ details: "New here.", reuse: ["e2"] });
    const [cleared] = mergeDetails([after!], [{ title: "Old Hobb", text: "", reuse: [], clear: true }], entriesOf);
    expect(cleared!.details).toBeUndefined();
    expect(cleared!.reuse).toBeUndefined();
  });

  it("keeps a library character's card when the builder rewrites them, changing only the role", () => {
    const lib: CampaignCard = { id: "x", kind: "character", title: "Mira", content: "Library text.", personality: "Wry.", keywords: [], role: "main", libraryId: "lib", details: "Here she's a spy." };
    const out = mergeCards([lib], [{ kind: "character", title: "Mira", content: "Rewritten!", personality: "", keywords: [], role: "side" }], () => "n");
    expect(out).toEqual([{ ...lib, role: "side", keywords: ["Mira"] }]);
  });

  it("makes a library character a main character when there's none, else a side one", () => {
    const c = { id: "lib", name: "Mira", description: "Runs the tavern.", personality: "Wry.", side: "Mira runs the tavern." };
    expect(libraryCampaignCard(c, [], "n")).toMatchObject({ role: "main", libraryId: "lib", title: "Mira", side: "Mira runs the tavern." });
    const main: CampaignCard = { id: "m", kind: "character", title: "Ash", content: "x", personality: "", keywords: [], role: "main" };
    expect(libraryCampaignCard(c, [main], "n")).toMatchObject({ role: "side", keywords: ["Mira"] });
  });

  it("tells Lacy the campaign ID, to ask about details, and each library character's entries", () => {
    const lib: CampaignCard = { id: "x", kind: "character", title: "Mira", content: "Runs the tavern.", personality: "", keywords: [], role: "side", libraryId: "lib", reuse: ["e1"] };
    const prompt = builderSystemPrompt([lib], { campaignId: "drowned-bell", entriesOf: () => [{ id: "e1", campaigns: ["sky-court"], text: "A queen." }] });
    expect(prompt).toContain('This campaign\'s ID is "drowned-bell"');
    expect(prompt).toMatch(/ask the player explicitly whether there are any campaign-specific details/);
    expect(prompt).toContain("[side_character, from the player's library] Mira");
    expect(prompt).toContain("1. (campaigns: sky-court) [also applies to this campaign] A queen.");
  });

  it("carries a character's library link and details into the plan", () => {
    const lib: CampaignCard = { id: "x", kind: "character", title: "Mira", content: "Runs the tavern.", personality: "", keywords: ["Mira"], role: "side", libraryId: "lib", details: "A spy here.", reuse: ["e1"] };
    const plan = campaignPlan([lib]);
    expect(plan.sides[0]!.character).toMatchObject({ libraryId: "lib", details: "A spy here.", reuse: ["e1"] });
  });

  it("names a new campaign after its title unless the player typed an ID", () => {
    const premise: CampaignCard = { id: "p", kind: "premise", title: "The Drowned Bell", content: "x", personality: "", keywords: [] };
    expect(draftCampaignId({ cards: [premise] }, ["drowned-bell"])).toBe("drowned-bell-2");
    expect(draftCampaignId({ cards: [premise], campaignId: "My Bell" }, [])).toBe("my-bell");
  });
});
