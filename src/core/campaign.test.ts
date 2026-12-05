import { describe, expect, it } from "vitest";
import { PLAY_AS_LIMIT, builderSystemPrompt, builderTurns, campaignPlan, playAsPlan, mergeCards, roleOf, switchRole, missingParts, parseCardBlock, splitCampaignReply, type CampaignCard } from "./campaign";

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
    expect(splitCampaignReply(partial)).toEqual({ text: "Lovely. Here it is:", cards: [], writing: true });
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
    const plan = campaignPlan([card("premise", "Storm coast"), card("location", "Harbour"), card("location", "Cliffs"), card("npc", "Tamsin"), card("opening", "Opening scene", "You wake.")]);
    expect(plan.character).toBeNull();
    expect(plan.title).toBe("Storm coast");
    expect(plan.opening).toBe("You wake.");
    expect(plan.cards.map((c) => [c.type, c.activation, c.keywords, c.priority])).toEqual([
      ["premise", "always", [], 0],
      ["location", "current", ["Harbour"], 10],
      ["location", "current", ["Cliffs"], 0],
      ["npc", "keyword", ["Tamsin"], 0],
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
    expect(cards).toEqual([{ kind: "npc", title: "Odile", content: "The lighthouse keeper.", personality: "", keywords: ["Odile"] }]);
  });

  it("hides the block while it streams in", () => {
    expect(splitCampaignReply(fenced.slice(0, fenced.indexOf("content:")))).toEqual({ text: "Here's the card.", cards: [], writing: true });
    expect(splitCampaignReply("Here's the card.\n\n```laisee-ca").text).toBe("Here's the card.");
  });

  it("leaves a labelled block that isn't a card in the chat", () => {
    const odd = "Like this:\n```laisee-card\nA tavern by the sea.\n```";
    expect(splitCampaignReply(odd)).toEqual({ text: odd, cards: [], writing: false });
  });

  it("still hides an open tag card when an earlier ordinary block is closed", () => {
    const r = splitCampaignReply("Ideas:\n```\n- a\n```\nWriting it now.\n<laisee-card>\ntype: lore");
    expect(r.writing).toBe(true);
    expect(r.text).toBe("Ideas:\n```\n- a\n```\nWriting it now.");
  });
});

describe("main character and side characters", () => {
  const written = (type: string, name: string) => parseCardBlock(`type: ${type}\ntitle: ${name}\npersonality: Gruff.\ncontent:\n${name} text.`)!;
  const wren: CampaignCard = { id: "w", kind: "character", title: "Wren", content: "Keeper.", personality: "Dry.", keywords: [] };

  it("reads main_character, with or without the underscore", () => {
    expect(written("main_character", "Wren").kind).toBe("character");
    expect(written("Main Character", "Wren").kind).toBe("character");
    expect(written("main_character", "Wren").loose).toBeUndefined();
  });

  it("adds a second plain character with another name as an NPC", () => {
    const out = mergeCards([wren], [written("character", "Tamsin")], id);
    expect(out[0]).toEqual(wren);
    expect(out[1]).toMatchObject({ kind: "npc", title: "Tamsin", content: "Tamsin text.\nPersonality: Gruff.", personality: "", keywords: ["Tamsin"] });
  });

  it("lets a plain character with the same name update the main character, and main_character add another", () => {
    expect(mergeCards([wren], [written("character", "wren")], id)).toEqual([{ ...wren, title: "wren", content: "wren text.", personality: "Gruff." }]);
    const two = mergeCards([wren], [written("main_character", "Ash")], id);
    expect(two.map((c) => [c.kind, c.title])).toEqual([
      ["character", "Wren"],
      ["character", "Ash"],
    ]);
  });

  it("moves a character between main and side when written under the other type", () => {
    const side = mergeCards([wren], [written("side_character", "Wren")], id);
    expect(side).toHaveLength(1);
    expect(side[0]).toMatchObject({ id: "w", kind: "npc", title: "Wren" });
  });

  it("switches a card's role, keeping the personality in a side character's text", () => {
    const side = switchRole({ ...wren, personality: "Dry." }, "side");
    expect(side).toMatchObject({ kind: "npc", personality: "", keywords: ["Wren"] });
    expect(side.content.endsWith("Personality: Dry.")).toBe(true);
    expect(switchRole(side, "main")).toMatchObject({ kind: "character", keywords: [] });
    expect(roleOf({ kind: "lore" })).toBeNull();
  });

  it("plans several main characters: the first opens the story, the rest join it", () => {
    const plan = campaignPlan([wren, { ...wren, id: "a", title: "Ash", content: "A drifter." }, { id: "o", kind: "opening", title: "Opening scene", content: "Rain.", personality: "", keywords: [] }]);
    expect(plan.character).toMatchObject({ name: "Wren", firstMessage: "Rain." });
    expect(plan.mains.map((m) => [m.name, m.firstMessage])).toEqual([["Ash", ""]]);
    expect(plan.title).toBe("Story with Wren and Ash");
  });

  it("makes the first plain character the main character", () => {
    expect(mergeCards([], [written("character", "Wren")], id)[0]).toMatchObject({ kind: "character", title: "Wren" });
  });

  it("names the main character main_character in the builder prompt", () => {
    const system = builderSystemPrompt([wren]);
    expect(system).toContain("- main_character:");
    expect(system).toContain("[main_character] Wren");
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

describe("playing as the main character", () => {
  const base: CampaignCard[] = [
    { id: "c", kind: "character", title: "Wren", content: "{{char}} keeps the lighthouse.", personality: "Dry.", keywords: [] },
    { id: "l", kind: "location", title: "Lamp room", content: "Where {{char}} sleeps.", personality: "", keywords: [] },
    { id: "o", kind: "opening", title: "Opening scene", content: "{{char}} wakes to a knock.", personality: "", keywords: [] },
  ];

  it("turns the main character into the player's persona, with the Narrator's cards pointing at the player", () => {
    const plan = playAsPlan(base)!;
    expect(plan.title).toBe("Playing as Wren");
    expect(plan.persona).toEqual({ name: "Wren", description: "{{user}} keeps the lighthouse." });
    expect(plan.shortened).toBe(false);
    expect(plan.cards[0]!.content).toBe("Where {{user}} sleeps.");
    expect(plan.opening).toBe("{{user}} wakes to a knock.");
    expect(plan.startIndex).toBe(0);
    // The full card goes to the summarizer, which writes the persona.
    expect(plan.source).toEqual({ name: "Wren", description: "{{char}} keeps the lighthouse.", personality: base[0]!.personality });
  });

  it("keeps only a short description, cut at a sentence", () => {
    const long = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} about Wren.`).join(" ");
    const plan = playAsPlan([{ ...base[0]!, content: long }])!;
    expect(plan.shortened).toBe(true);
    expect(plan.persona.description.length).toBeLessThanOrEqual(PLAY_AS_LIMIT);
    expect(plan.persona.description.endsWith(".")).toBe(true);
  });

  it("needs a main character", () => {
    expect(playAsPlan(base.slice(1))).toBeNull();
  });

  it("has Lacy explain both ways to start and warn about the context window", () => {
    const system = builderSystemPrompt(base);
    expect(system).toContain('"Play as <name>"');
    expect(system).toContain("context window");
    expect(system).toContain("speak and act for them");
  });
});

describe("persona cards", () => {
  it("reads a persona block under its usual names", () => {
    for (const type of ["persona", "Player character", "your_character", "**Persona**"]) {
      expect(parseCardBlock(`type: ${type}\ntitle: Ash\ncontent: A courier with a bad knee.`)).toMatchObject({ kind: "persona", title: "Ash", content: "A courier with a bad knee." });
    }
  });

  it("keeps one persona per campaign: writing another replaces it", () => {
    const base = mergeCards([], [{ kind: "persona", title: "Ash", content: "Courier.", personality: "", keywords: [] }], id);
    const out = mergeCards(base, [{ kind: "persona", title: "Rook", content: "Thief.", personality: "", keywords: [] }], id);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: base[0]!.id, title: "Rook" });
  });

  it("goes to the plan as the player's persona, not as a narrative card", () => {
    const plan = campaignPlan([
      { id: "p", kind: "persona", title: " Ash ", content: "{{char}} is a courier.", personality: "", keywords: [] },
      { id: "l", kind: "location", title: "Harbour", content: "Wet.", personality: "", keywords: [] },
    ]);
    expect(plan.persona).toEqual({ name: "Ash", description: "{{user}} is a courier." });
    expect(plan.cards.map((c) => c.title)).toEqual(["Harbour"]);
  });

  it("leaves an empty persona card out", () => {
    expect(campaignPlan([{ id: "p", kind: "persona", title: "Ash", content: " ", personality: "", keywords: [] }]).persona).toBeNull();
  });

  it("is explained to the builder and listed with the cards written so far", () => {
    const prompt = builderSystemPrompt([{ id: "p", kind: "persona", title: "Ash", content: "Courier.", personality: "", keywords: [] }]);
    expect(prompt).toContain("- persona: the player's own character");
    expect(prompt).toContain("[persona] Ash\nCourier.");
  });
});
