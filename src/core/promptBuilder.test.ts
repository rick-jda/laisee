import { describe, expect, it } from "vitest";
import type { Character, NarrativeCard } from "./cards/types";
import { buildPrompt, type PromptInput } from "./promptBuilder";
import { NO_REPEAT_REMINDER } from "./style";
import { MESSAGE_OVERHEAD } from "./tokens";

const character: Character = {
  id: "c",
  name: "Mira",
  description: "{{char}} runs the Gilded Gull tavern.",
  personality: "Wry, protective.",
  scenario: "A storm keeps everyone inside.",
  firstMessage: "",
  alternateGreetings: [],
  exampleDialogue: "<START>\n{{user}}: Hi\n{{char}}: You're late.",
  systemPrompt: "",
  postHistoryInstructions: "Keep replies under 150 words.",
  creatorNotes: "",
  creator: "",
  characterVersion: "",
  tags: [],
  avatar: "",
  sourceData: {},
};

let n = 0;
const card = (c: Partial<NarrativeCard>): NarrativeCard => ({
  id: `card${++n}`,
  type: "lore",
  title: "Card",
  content: "Content",
  activation: "keyword",
  keywords: [],
  priority: 0,
  ...c,
});

// One token per character keeps the arithmetic easy to follow.
const base = (over: Partial<PromptInput> = {}): PromptInput => ({
  character,
  persona: { id: "p", name: "Ash", description: "A courier with a debt." },
  cards: [],
  currentLocationId: null,
  history: [{ role: "user", content: "I step inside." }],
  authorNote: "",
  contextSize: 100_000,
  maxTokens: 500,
  countTokens: (s) => s.length,
  ...over,
});

const systemOf = (r: ReturnType<typeof buildPrompt>) => r.turns[0]!.content;

describe("buildPrompt", () => {
  it("carries the relationship mode's directives and skips the POV section for it", () => {
    const r = buildPrompt(base({ relationship: { heat: "intense" } }));
    expect(r.sections.some((s) => s.name === "Relationship mode")).toBe(true);
    const system = systemOf(r);
    expect(system).toContain("## Tête-à-tête mode");
    expect(system).toContain("This story is a tête-à-tête between Mira and Ash");
    expect(system).toContain("Heat: intense");
    // The mode disables the global point of view: its own section carries the contract.
    expect(system).not.toContain("## Point of view");
    expect(r.totalTokens).toBeLessThanOrEqual(r.budget);
    // Without the mode, the POV section is there as usual and no relationship block ships.
    const plain = buildPrompt(base());
    expect(systemOf(plain)).toContain("## Point of view");
    expect(plain.sections.some((s) => s.name === "Relationship mode")).toBe(false);
  });

  it("carries a beat-named pace into the relationship section and holds it", () => {
    const r = buildPrompt(base({ relationship: { heat: "steady", pace: "swift" } }));
    expect(systemOf(r)).toContain("current pace is swift");
    // Without a pace beat the line is simply absent.
    expect(systemOf(buildPrompt(base({ relationship: { heat: "steady" } })))).not.toContain("current pace");
  });

  it("orders the system message as the spec sets out and fills names", () => {
    const harbor = card({ type: "location", title: "Harbor", content: "Wet docks.", activation: "current" });
    const r = buildPrompt(
      base({
        cards: [
          card({ type: "lore", title: "Guild", content: "The guild rules the city.", activation: "always" }),
          harbor,
          card({ type: "premise", title: "Storm", content: "A noir mystery.", activation: "always" }),
          card({ type: "rule", content: "Write in second person.", activation: "always" }),
        ],
        currentLocationId: harbor.id,
      }),
    );
    const sys = systemOf(r);
    const order = ["creative roleplay partner", "## Rules", "## Premise", "## Mira", "## Ash", "## Current location: Harbor", "## Guild", "## Example dialogue"];
    const positions = order.map((s) => sys.indexOf(s));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(sys).toContain("Mira runs the Gilded Gull tavern.");
    expect(sys).toContain("## Example dialogue\nAsh: Hi\nMira: You're late.");
    expect(sys).not.toContain("<START>");
  });

  it("sends a sequel's own cards first, as recap, relationships, then open threads", () => {
    const cards = [
      card({ type: "custom", title: "Aaa notes", content: "Notes.", activation: "always" }),
      card({ type: "custom", title: "Open threads from Bell", content: "- The debt.", activation: "always", sequelPart: "threads" }),
      card({ type: "custom", title: "Previously on Bell", content: "Ash raised the bell.", activation: "always", sequelPart: "recap" }),
      card({ type: "custom", title: "Relationships after Bell", content: "- Wren and Ash: allies.", activation: "always", sequelPart: "relationships" }),
    ];
    const sys = systemOf(buildPrompt(base({ cards })));
    const at = (t: string) => sys.indexOf(t);
    expect(at("## Previously on Bell")).toBeGreaterThan(-1);
    expect(at("## Previously on Bell")).toBeLessThan(at("## Relationships after Bell"));
    expect(at("## Relationships after Bell")).toBeLessThan(at("## Open threads from Bell"));
    expect(at("## Open threads from Bell")).toBeLessThan(at("## Aaa notes"));
  });

  it("sends only the current location", () => {
    const a = card({ type: "location", title: "Harbor", activation: "current" });
    const b = card({ type: "location", title: "Market", activation: "current" });
    const sys = systemOf(buildPrompt(base({ cards: [a, b], currentLocationId: b.id })));
    expect(sys).toContain("Current location: Market");
    expect(sys).not.toContain("Harbor");
  });

  it("sends keyword cards only when their words appear in recent messages", () => {
    const lantern = card({ title: "Silver Lantern", content: "A cursed lamp.", keywords: ["lantern"] });
    const ship = card({ title: "Ship", content: "The Wren.", keywords: ["ship"] });
    const old = { role: "user" as const, content: "Tell me about the ship." };
    const r = buildPrompt(
      base({
        cards: [lantern, ship],
        history: [old, ...Array.from({ length: 4 }, () => ({ role: "assistant" as const, content: "..." })), { role: "user", content: "I lift the lantern." }],
      }),
    );
    expect(r.firedCardIds).toEqual([lantern.id]);
    expect(systemOf(r)).toContain("A cursed lamp.");
    expect(systemOf(r)).not.toContain("The Wren.");
  });

  it("brings in a keyword card with no keywords when its title is mentioned", () => {
    const bell = card({ title: "Drowned Bell", content: "It rings at low tide.", keywords: [] });
    const quiet = buildPrompt(base({ cards: [bell], history: [{ role: "user", content: "I walk the shore." }] }));
    expect(quiet.firedCardIds).toEqual([]);
    const named = buildPrompt(base({ cards: [bell], history: [{ role: "user", content: "Is the drowned bell real?" }] }));
    expect(named.firedCardIds).toEqual([bell.id]);
    expect(systemOf(named)).toContain("It rings at low tide.");
  });

  it("caps keyword cards at their share, keeping higher priority first", () => {
    const big = card({ title: "Low", content: "x".repeat(300), keywords: ["door"], priority: 1 });
    const important = card({ title: "High", content: "y".repeat(300), keywords: ["door"], priority: 9 });
    const r = buildPrompt(
      base({ cards: [big, important], contextSize: 2900, triggeredShare: 0.138, history: [{ role: "user", content: "I knock on the door." }] }),
    );
    // Room for one 300-character card in a 400-token share.
    expect(r.firedCardIds).toEqual([important.id, big.id]);
    expect(r.skippedCardIds).toEqual([big.id]);
  });

  it("ignores cards that are off or empty", () => {
    const r = buildPrompt(
      base({
        cards: [
          card({ title: "Off", content: "hidden", activation: "off" }),
          card({ title: "Empty", content: "  ", activation: "always" }),
        ],
      }),
    );
    expect(systemOf(r)).not.toContain("hidden");
    expect(systemOf(r)).not.toContain("## Empty");
  });

  it("drops example dialogue before cutting history, then keeps the newest messages", () => {
    const history = Array.from({ length: 10 }, (_, i) => ({
      role: (i % 2 ? "assistant" : "user") as "user" | "assistant",
      content: `message ${i} ${"z".repeat(50)}`,
    }));
    const full = buildPrompt(base({ history }));
    expect(full.exampleDialogueIncluded).toBe(true);
    expect(full.historyIncluded).toBe(10);

    const historyTokens = full.sections.find((s) => s.name.startsWith("Chat history"))!.tokens;
    const fixed = full.totalTokens - historyTokens; // includes the examples
    const examples = full.sections.find((s) => s.name === "Example dialogue")!.tokens;
    // One token short of everything: examples go, all history stays.
    const tight = buildPrompt(base({ history, contextSize: fixed + historyTokens - 1 + 500 }));
    expect(tight.exampleDialogueIncluded).toBe(false);
    expect(tight.historyIncluded).toBe(10);
    // Much smaller: history is cut from the oldest end.
    const tiny = buildPrompt(base({ history, contextSize: fixed - examples + historyTokens - 200 + 500 }));
    expect(tiny.historyIncluded).toBeLessThan(10);
    expect(tiny.turns.at(-1)!.content).toContain("message 9");
    expect(tiny.totalTokens).toBeLessThanOrEqual(tiny.budget);
  });

  it("counts the chat template's markers around every history message", () => {
    const history = Array.from({ length: 40 }, (_, i) => ({
      role: (i % 2 ? "assistant" : "user") as "user" | "assistant",
      content: "ok",
    }));
    const r = buildPrompt(base({ history }));
    const historyTokens = r.sections.find((s) => s.name.startsWith("Chat history"))!.tokens;
    // 40 two-character messages are 80 tokens of words; the markers add MESSAGE_OVERHEAD each.
    expect(historyTokens).toBe(40 * (2 + MESSAGE_OVERHEAD));
    const fixed = r.totalTokens - historyTokens;
    // Room for the words of all 40 but not their markers: older messages are dropped.
    const tight = buildPrompt(base({ history, contextSize: fixed + 80 + 500 }));
    expect(tight.historyIncluded).toBeLessThan(40);
    expect(tight.totalTokens).toBeLessThanOrEqual(tight.budget);
  });

  it("keeps a truncated newest message when one message alone exceeds the budget", () => {
    const huge = `HEAD${"x".repeat(2000)}TAIL`;
    const history = [
      { role: "user" as const, content: "early message" },
      { role: "assistant" as const, content: "early reply" },
      { role: "user" as const, content: huge },
    ];
    const full = buildPrompt(base({ history: [{ role: "user" as const, content: "x" }] }));
    const fixed = full.totalTokens - full.sections.find((s) => s.name.startsWith("Chat history"))!.tokens;
    // A budget none of the history fits into whole: the newest message must
    // survive in truncated form instead of dropping the whole conversation.
    const r = buildPrompt(base({ history, contextSize: fixed + 100 + 500 }));
    expect(r.historyIncluded).toBe(1);
    const last = r.turns.at(-1)!;
    expect(last.content).toContain("TAIL");
    expect(last.content).not.toContain("HEAD");
    expect(last.content.length).toBeLessThan(huge.length);
    expect(r.turns.map((t) => t.content).join("\n")).not.toContain("early message");
    expect(r.totalTokens).toBeLessThanOrEqual(r.budget);
  });

  it("drops example dialogue before cutting the only message short", () => {
    const huge = `HEAD${"x".repeat(2000)}TAIL`;
    const full = buildPrompt(base({ history: [{ role: "user" as const, content: "x" }] }));
    expect(full.exampleDialogueIncluded).toBe(true);
    const fixed = full.totalTokens - full.sections.find((s) => s.name.startsWith("Chat history"))!.tokens;
    const r = buildPrompt(base({ history: [{ role: "user" as const, content: huge }], contextSize: fixed + 100 + 500 }));
    expect(r.exampleDialogueIncluded).toBe(false);
    expect(r.turns.at(-1)!.content).toContain("TAIL");
    expect(r.totalTokens).toBeLessThanOrEqual(r.budget);
  });

  it("reports where the model's memory of the chat starts", () => {
    const history = Array.from({ length: 10 }, (_, i) => ({
      role: (i % 2 ? "assistant" : "user") as "user" | "assistant",
      content: `message ${i} ${"z".repeat(50)}`,
    }));
    const full = buildPrompt(base({ history }));
    expect(full.firstIncludedIndex).toBe(0);
    expect(full.replyTokens).toBe(full.contextSize - full.budget);
    const historyTokens = full.sections.find((s) => s.name.startsWith("Chat history"))!.tokens;
    const fixed = full.totalTokens - historyTokens - full.sections.find((s) => s.name === "Example dialogue")!.tokens;
    const tiny = buildPrompt(base({ history, contextSize: fixed + historyTokens - 200 + 500 }));
    expect(tiny.firstIncludedIndex).toBe(10 - tiny.historyIncluded);
    expect(tiny.turns.map((t) => t.content).join("\n")).toContain(history[tiny.firstIncludedIndex]!.content);
    expect(tiny.turns.map((t) => t.content).join("\n")).not.toContain(history[tiny.firstIncludedIndex - 1]!.content);
    // Nothing fits: memory starts after the last message.
    const none = buildPrompt(base({ history, contextSize: 600 }));
    expect(none.firstIncludedIndex).toBe(none.historyIncluded ? 10 - none.historyIncluded : 10);
  });

  it("puts post-history instructions and the author's note on the last player message", () => {
    const r = buildPrompt(
      base({
        authorNote: "{{char}} is hiding something.",
        history: [
          { role: "user", content: "Hello" },
          { role: "assistant", content: "Hi" },
          { role: "user", content: "Any rooms?" },
        ],
      }),
    );
    expect(r.turns.at(-1)).toEqual({
      role: "user",
      content: `[Ash's turn]\nAny rooms?\n\n[Keep replies under 150 words. Mira is hiding something. Start from Ash's turn and its immediate consequences, not from your previous reply. ${NO_REPEAT_REMINDER}]`,
    });
  });

  it("produces alternating turns that start with the player", () => {
    const r = buildPrompt(
      base({
        history: [
          { role: "assistant", content: "Welcome!" },
          { role: "user", content: "One" },
          { role: "user", content: "Two" },
        ],
      }),
    );
    expect(r.turns.map((t) => t.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(r.turns.at(-1)!.content.startsWith("One\n\n[Ash's turn]\nTwo")).toBe(true);
  });

  it("recalls chronicle entries that scrolled out of view, after the cards", () => {
    const history = Array.from({ length: 30 }, (_, i) => ({
      role: (i % 2 ? "assistant" : "user") as "user" | "assistant",
      content: i === 29 ? "Where is the lantern now?" : `line ${i} ${"w".repeat(40)}`,
    }));
    const entry = (turn: number, summary: string, keywords: string[]) => ({
      id: `t${turn}`, storyId: "s", turn, summary, kind: "event" as const, cardIds: [], keywords, importance: 1 as const, pinned: false,
    });
    const r = buildPrompt(
      base({
        history,
        contextSize: 2800,
        chronicle: [entry(2, "Ash hid the lantern under the floorboards.", ["lantern"]), entry(4, "It rained.", ["rain"])],
        cards: [card({ title: "Lantern", content: "A cursed lamp.", keywords: ["lantern"] })],
      }),
    );
    expect(r.historyIncluded).toBeLessThan(30);
    // The lantern entry because it's being talked about; the rain because it's just above the memory line.
    expect(r.recalledEntryIds).toEqual(["t2", "t4"]);
    const sys = systemOf(r);
    expect(sys).toContain("## Story so far\n- Turn 2: Ash hid the lantern under the floorboards.");
    expect(sys.indexOf("Story so far")).toBeGreaterThan(sys.indexOf("A cursed lamp."));
    expect(r.totalTokens).toBeLessThanOrEqual(r.budget);
  });
});

describe("chronicle recap", () => {
  it("sends the recap once older messages fall out of the window, with relevant entries under it", () => {
    const history = Array.from({ length: 30 }, (_, i) => ({
      role: (i % 2 ? "assistant" : "user") as "user" | "assistant",
      content: i === 29 ? "Where is the lantern now?" : `line ${i} ${"w".repeat(40)}`,
    }));
    const entry = (turn: number, summary: string, keywords: string[]) => ({
      id: `t${turn}`, storyId: "s", turn, summary, kind: "event" as const, cardIds: [], keywords, importance: 1 as const, pinned: false,
    });
    const r = buildPrompt(
      base({
        history,
        contextSize: 2800,
        chronicle: [entry(2, "Ash hid the lantern under the floorboards.", ["lantern"])],
        recap: { text: "Ash and Mira fled the city together.", uptoTurn: 2 },
      }),
    );
    const sys = systemOf(r);
    expect(sys).toContain("## Story so far\nAsh and Mira fled the city together.\n\nEarlier events that matter now:\n- Turn 2: Ash hid the lantern");
    expect(r.recapSent).toBe(true);
    expect(r.totalTokens).toBeLessThanOrEqual(r.budget);
    // Without entries, the recap still goes while older messages are out of the window.
    const alone = buildPrompt(base({ history, contextSize: 2800, recap: { text: "Ash met Mira.", uptoTurn: 0 } }));
    expect(alone.historyIncluded).toBeLessThan(history.length);
    expect(systemOf(alone)).toContain("## Story so far\nAsh met Mira.");
  });

  it("leaves the recap out while every message still fits", () => {
    const history = Array.from({ length: 6 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: `line ${i}` }));
    const r = buildPrompt(base({ history, recap: { text: "Ash and Mira fled the city together.", uptoTurn: 2 } }));
    expect(r.historyIncluded).toBe(history.length);
    expect(r.recapSent).toBe(false);
    expect(systemOf(r)).not.toContain("Story so far");
    expect(r.sections.some((x) => x.name === "Chronicle")).toBe(false);
  });
});

describe("tone and mood", () => {
  it("adds nothing on Auto", () => {
    const r = buildPrompt(base());
    expect(r.overrides).toEqual([]);
    expect(systemOf(r)).not.toContain("currently");
    expect(r.sections.some((s) => s.name === "Tone")).toBe(false);
  });

  it("adds the tone line and the mood right after the character's description", () => {
    const r = buildPrompt(base({ tone: "Serious", moods: { c: "Happy" } }));
    const sys = systemOf(r);
    expect(sys).toContain("Scenario: A storm keeps everyone inside.\nMira is currently happy.");
    expect(sys).toContain("The current scene is tense and serious.");
    expect(sys.indexOf("Mira is currently")).toBeLessThan(sys.indexOf("The current scene"));
    expect(r.sections.find((s) => s.name === "Tone")).toBeTruthy();
    expect(r.overrides).toEqual(["The current scene is tense and serious.", "Mira is currently happy."]);
  });

  it("puts an NPC's mood after its card and sends that card even without its keyword", () => {
    const tamsin = card({ type: "npc", title: "Tamsin", content: "The village baker.", keywords: ["Tamsin"] });
    const quiet = buildPrompt(base({ cards: [tamsin] }));
    expect(systemOf(quiet)).not.toContain("The village baker.");
    const r = buildPrompt(base({ cards: [tamsin], moods: { [tamsin.id]: "suspicious of everyone" } }));
    expect(systemOf(r)).toContain("## Tamsin\nThe village baker.\nTamsin is currently suspicious of everyone.");
    expect(r.overrides).toEqual(["Tamsin is currently suspicious of everyone."]);
  });

  it("puts the player's own mood after their persona", () => {
    const r = buildPrompt(base({ moods: { p: "Nervous" } }));
    expect(systemOf(r)).toContain("## Ash\nA courier with a debt.\nAsh is currently nervous.");
    expect(r.overrides).toEqual(["Ash is currently nervous."]);
  });
});

describe("character's thoughts", () => {
  const history = [
    { role: "user" as const, content: "I step inside." },
    { role: "assistant" as const, content: "Welcome.<laisee-inner>thoughts: The Guild sent him.</laisee-inner>" },
    { role: "user" as const, content: "A drink, please." },
    { role: "assistant" as const, content: "Here.<laisee-inner>\nmood: Wary\nthoughts: Poison or not?\n</laisee-inner>" },
    { role: "user" as const, content: "Thanks." },
  ];

  it("adds nothing and strips every thought when off", () => {
    const r = buildPrompt(base({ history }));
    const all = r.turns.map((t) => t.content).join("\n");
    expect(all).not.toContain("laisee-inner");
    expect(r.sections.some((s) => s.name === "Inner thoughts")).toBe(false);
  });

  it("asks for thoughts last in the system message and keeps only the latest one", () => {
    const r = buildPrompt(base({ history, thoughts: true }));
    const sys = systemOf(r);
    expect(sys.trimEnd().endsWith("Write nothing after the block.")).toBe(true);
    expect(sys).toContain("Mira's inner thoughts");
    const chat = r.turns.slice(1).map((t) => t.content).join("\n");
    expect(chat).toContain("Poison or not?");
    expect(chat).not.toContain("The Guild sent him.");
    expect(r.turns.at(-1)!.content).toContain("End your reply with the <laisee-inner> block, each label on its own line, thoughts in first person.");
    expect(r.sections.find((s) => s.name === "Inner thoughts")).toBeTruthy();
  });

  it("asks for the picked character's thoughts instead, by name", () => {
    const r = buildPrompt(base({ history, thoughts: true, thoughtsFocus: "Ash" }));
    const sys = systemOf(r);
    expect(sys).toContain("Ash's inner thoughts");
    expect(sys).toContain("who: Ash");
    expect(sys).not.toContain("Mira's inner thoughts");
    expect(r.turns.at(-1)!.content).toContain("<laisee-inner> block for Ash");
  });

  it("asks for RPG choices last, after the thoughts block, and never sends old options back", () => {
    const withOptions = history.map((m) => (m.role === "assistant" ? { ...m, content: `${m.content}\n\n<laisee-choices>\n1. I run.\n</laisee-choices>` } : m));
    const r = buildPrompt(base({ history: withOptions, thoughts: true, choices: true }));
    const sys = systemOf(r);
    expect(sys.indexOf("## Choices")).toBeGreaterThan(sys.indexOf("## Inner thoughts"));
    expect(sys).toContain("write only the <laisee-choices> block");
    expect(sys.trimEnd().endsWith("word for word.")).toBe(true);
    expect(r.turns.at(-1)!.content).toContain("add the <laisee-choices> block");
    expect(r.turns.slice(1).map((t) => t.content).join("\n")).not.toContain("I run.");
    expect(r.sections.map((s) => s.name)).toContain("Choices");
    const off = buildPrompt(base({ history }));
    expect(off.turns.map((t) => t.content).join("\n")).not.toContain("laisee-choices");
  });

  it("treats picking the story's own character as Auto", () => {
    const r = buildPrompt(base({ history, thoughts: true, thoughtsFocus: "Mira" }));
    expect(systemOf(r)).toBe(systemOf(buildPrompt(base({ history, thoughts: true }))));
  });

  it("doesn't let thoughts fire keyword cards", () => {
    const guild = card({ title: "Guild", content: "The guild rules the city.", keywords: ["Guild"] });
    const r = buildPrompt(base({ history, cards: [guild], thoughts: true }));
    expect(r.firedCardIds).toEqual([]);
  });
  it("asks for an expression tag only when the character has expressions", () => {
    const plain = buildPrompt(base());
    expect(systemOf(plain)).not.toContain("laisee-face");
    const withFaces = buildPrompt(
      base({
        character: { ...character, expressions: [{ name: "smug", image: "data:x" }, { name: "angry", image: "data:y" }] },
        history: [
          { role: "assistant", content: "<laisee-face>smug</laisee-face>\nYou're late." },
          { role: "user", content: "Sorry." },
        ],
      }),
    );
    const sys = systemOf(withFaces);
    expect(sys).toContain("## Expression");
    expect(sys).toContain("smug, angry");
    expect(sys).toContain("write <laisee-face>none</laisee-face> instead");
    expect(withFaces.turns.find((t) => t.role === "assistant")!.content).toBe("<laisee-face>smug</laisee-face>\nYou're late.");
    expect(withFaces.turns.at(-1)!.content).toContain("Start your reply with the <laisee-face> tag.");
    expect(withFaces.sections.map((s) => s.name)).toContain("Expression");
  });
});

describe("Side Character Mode in the prompt", () => {
  it("sends a linked NPC's Form side version while that Form is on", () => {
    const elinor: Character = {
      ...character,
      id: "el",
      name: "Elinor",
      forms: [{ id: "f1", name: "Disguise", displayName: "Sir Ashby", side: "{{char}} poses as a gruff knight." }],
    };
    const npc = card({ type: "npc", title: "Elinor", content: "Elinor, a court mage.", activation: "always", link: { kind: "character", id: "el", basis: "" } });
    const targets = [{ id: npc.id, name: "Elinor", character: elinor }];
    const on = systemOf(buildPrompt(base({ cards: [npc], formTargets: targets, forms: { [npc.id]: "f1" } })));
    expect(on).toContain("## Elinor\nElinor poses as a gruff knight.");
    expect(on).not.toContain("a court mage");
    const off = systemOf(buildPrompt(base({ cards: [npc], formTargets: targets, forms: {} })));
    expect(off).toContain("## Elinor\nElinor, a court mage.");
  });
});

describe("Campaign-Specific Details", () => {
  const system = (over: Partial<PromptInput>) => buildPrompt(base(over)).turns[0]!.content;

  it("follow a main character's text, with {{char}} as their name", () => {
    const text = system({ campaignDetails: { c: ["In this campaign {{char}} owes {{user}} a favour."] } });
    expect(text).toContain("Campaign-specific details (true in this story");
    expect(text).toContain("In this campaign Mira owes Ash a favour.");
  });

  it("follow the player's character, written as them", () => {
    const text = system({ campaignDetails: { p: ["{{char}} is a deserter here."] } });
    expect(text).toMatch(/## Ash\nA courier with a debt\.\nCampaign-specific details[^\n]*\nAsh is a deserter here\./);
  });

  it("follow a side character's card, by the character it stands for", () => {
    const side = card({ id: "s1", type: "npc", title: "Old Hobb", content: "The ferryman.", activation: "always", link: { kind: "character", id: "s1", basis: "" }, cast: true });
    const text = system({ cards: [side], campaignDetails: { s1: ["{{char}} is the smugglers' king."] } });
    expect(text).toMatch(/## Old Hobb\nThe ferryman\.\nCampaign-specific details[^\n]*\nOld Hobb is the smugglers' king\./);
  });

  it("add nothing when none apply", () => {
    expect(system({})).not.toContain("Campaign-specific details");
  });

  it("follow any other card's text: lore, location, genre, premise and rules", () => {
    const lore = card({ id: "l1", type: "lore", title: "The Guild", content: "Thieves of the harbour.", activation: "always" });
    const loc = card({ id: "loc", type: "location", title: "Harbour", content: "Salt and gulls.", activation: "current" });
    const genre = card({ id: "g", type: "genre", title: "Noir", content: "Rain.", activation: "current" });
    const premise = card({ id: "pr", type: "premise", title: "Setup", content: "A heist.", activation: "always" });
    const rule = card({ id: "r", type: "rule", title: "R", content: "No magic.", activation: "always" });
    const text = system({
      cards: [lore, loc, genre, premise, rule],
      currentLocationId: "loc",
      currentGenreId: "g",
      campaignDetails: { l1: ["The Guild fell; its hall burned."], loc: ["The docks are flooded."], g: ["Darker now."], pr: ["Two years on."], r: ["Except the old wards."] },
    });
    expect(text).toMatch(/## The Guild\nThieves of the harbour\.\nCampaign-specific details[^\n]*\nThe Guild fell; its hall burned\./);
    expect(text).toMatch(/## Current location: Harbour\nSalt and gulls\.\nCampaign-specific details[^\n]*\nThe docks are flooded\./);
    expect(text).toMatch(/## Genre: Noir\nRain\.\nCampaign-specific details[^\n]*\nDarker now\./);
    expect(text).toMatch(/## Premise\nA heist\.\nCampaign-specific details[^\n]*\nTwo years on\./);
    expect(text).toMatch(/- No magic\.\n  Campaign-specific details[^\n]*\n  Except the old wards\./);
  });

  it("send a card with no text of its own when it has details here", () => {
    const item = card({ id: "i1", type: "item", title: "The Bell", content: "", activation: "always" });
    expect(system({ cards: [item], campaignDetails: { i1: ["Cracked in the last campaign."] } })).toContain("## The Bell\nCampaign-specific details");
  });
});

describe("story size", () => {
  it("tags always-sent cards' sections with their card, and only theirs", () => {
    const always = card({ title: "Old Kingdom", activation: "always" });
    const kw = card({ title: "Gull", activation: "keyword", keywords: ["inside"] });
    const r = buildPrompt(base({ cards: [always, kw] }));
    expect(r.sections.find((s) => s.name === "Old Kingdom")?.cardId).toBe(always.id);
    expect(r.sections.find((s) => s.name === "Gull (keyword)")?.cardId).toBeUndefined();
    expect(r.sections.filter((s) => s.cardId)).toHaveLength(1);
  });

  it("leaves example dialogue out when told to", () => {
    expect(buildPrompt(base()).exampleDialogueIncluded).toBe(true);
    const r = buildPrompt(base({ exampleDialogue: false }));
    expect(r.exampleDialogueIncluded).toBe(false);
    expect(systemOf(r)).not.toContain("You're late.");
  });
});
