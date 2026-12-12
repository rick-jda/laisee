import { describe, expect, it } from "vitest";
import { activationsFor, CARD_TYPE_INFO, type Character, type NarrativeCard } from "./cards/types";
import { buildPrompt, type PromptInput } from "./promptBuilder";
import { extractionTurns, parseExtraction } from "./chronicle";
import { libraryLabel, LIBRARY_KINDS } from "./library";
import { toCardV2 } from "./cards/characterCard";
import {
  ARC_HOLD,
  ARC_STEER,
  arcPosition,
  arcSection,
  cleanProgress,
  parsePlot,
  plotJson,
  tropeGist,
  withBeat,
  withHold,
  withTrope,
  type PlotState,
} from "./plot";

let n = 0;
const card = (c: Partial<NarrativeCard>): NarrativeCard => ({
  id: `c${++n}`,
  type: "lore",
  title: "Card",
  content: "",
  activation: "always",
  keywords: [],
  priority: 0,
  ...c,
});

const arc = card({
  id: "arc",
  type: "arc",
  title: "Crown and Heart",
  beats: [
    { id: "b1", text: "Wren takes the job." },
    { id: "b2", text: "Wren is betrayed by Corin." },
    { id: "b3", text: "Wren realizes she loves Alice." },
  ],
});

const person = (id: string, name: string): Character => ({
  id,
  name,
  description: `${name} is here.`,
  personality: "",
  scenario: "",
  firstMessage: "",
  alternateGreetings: [],
  exampleDialogue: "",
  systemPrompt: "",
  postHistoryInstructions: "",
  creatorNotes: "",
  creator: "",
  characterVersion: "",
  tags: [],
  avatar: "",
  sourceData: {},
});

const base = (over: Partial<PromptInput> = {}): PromptInput => ({
  character: null,
  persona: null,
  cards: [],
  currentLocationId: null,
  history: [{ role: "user", content: "I step inside." }],
  authorNote: "",
  contextSize: 100_000,
  maxTokens: 500,
  ...over,
});
const system = (over: Partial<PromptInput>) => buildPrompt(base(over)).turns[0]!.content;

describe("Narrative Arc cards", () => {
  it("are new card types with their own library entries, sent while in the story or off", () => {
    expect(activationsFor("arc")).toEqual(["always", "off"]);
    expect(activationsFor("trope")).toEqual(["always", "off"]);
    expect(LIBRARY_KINDS).toEqual(expect.arrayContaining(["arc", "trope"]));
    expect(libraryLabel("arc")).toBe("Narrative Arcs");
    expect(libraryLabel("trope")).toBe("Tropes");
    expect(CARD_TYPE_INFO.arc.defaultActivation).toBe("always");
  });

  it("starts at the first beat and names the next one as a gentle direction", () => {
    const text = arcSection(arc, {});
    expect(text).toContain("## Story arc: Crown and Heart");
    expect(text).toContain("Where the story is now (beat 1 of 3): Wren takes the job.");
    expect(text).toContain("Next beat: Wren is betrayed by Corin.");
    expect(text).toContain(ARC_STEER);
    // Beats further ahead stay out of the prompt.
    expect(text).not.toContain("loves Alice");
  });

  it("moves on with Beat reached, and only says stay while held", () => {
    const at2 = withBeat({}, "arc", "b2");
    expect(arcSection(arc, at2)).toContain("now (beat 2 of 3): Wren is betrayed");
    const held = withHold(at2, "arc", true);
    const text = arcSection(arc, held);
    expect(text).toContain(ARC_HOLD);
    expect(text).not.toContain("Next beat");
    expect(text).not.toContain("loves Alice");
    expect(arcSection(arc, withBeat({}, "arc", "b3"))).toContain("last beat");
  });

  it("skips empty beats, and falls back to the first when the current one was deleted", () => {
    const gappy = { ...arc, beats: [{ id: "x", text: "  " }, ...arc.beats!] };
    expect(arcPosition(gappy, {}).beats).toHaveLength(3);
    expect(arcPosition(arc, withBeat({}, "arc", "gone")).current?.id).toBe("b1");
    expect(arcSection({ ...arc, beats: [{ id: "x", text: "" }] }, {})).toBe("");
  });

  it("is sent in the prompt after the location and tone, though its card has no text of its own", () => {
    const loc = card({ type: "location", title: "Keep", content: "Stone walls.", activation: "current" });
    const r = buildPrompt(base({ cards: [arc, loc], currentLocationId: loc.id, tone: "tense", plot: withBeat({}, "arc", "b2") }));
    const sys = r.turns[0]!.content;
    expect(sys.indexOf("## Story arc")).toBeGreaterThan(sys.indexOf("## Current location"));
    expect(r.sections.map((s) => s.name)).toContain("Arc: Crown and Heart");
    expect(system({ cards: [{ ...arc, activation: "off" }] })).not.toContain("Story arc");
  });

  it("clears the chronicle's suggestion once the player moves the arc or holds it", () => {
    const p: PlotState = { suggest: { arc: "arc", beat: "b2" } };
    expect(withBeat(p, "arc", "b2").suggest).toBeUndefined();
    expect(withHold(p, "arc", true).suggest).toBeUndefined();
    expect(withBeat(p, "other", "z").suggest).toEqual(p.suggest);
  });

  it("goes out to other apps as its beats in order", () => {
    const out = toCardV2(person("w", "Wren"), [arc]).data as { character_book: { entries: { content: string }[] } };
    expect(out.character_book.entries[0]!.content).toBe("1. Wren takes the job.\n2. Wren is betrayed by Corin.\n3. Wren realizes she loves Alice.");
  });
});

describe("Trope cards", () => {
  const alice = person("alice", "Alice Vane");
  const ice = card({ id: "ice", type: "trope", title: "Defrosting Ice Queen", content: "Alice starts cold toward the hero and thaws slowly. Never all at once.", targets: [{ id: "alice" }], track: true });
  const loyal = card({ id: "loyal", type: "trope", title: "Loyal Hound", content: "A dog follows the hero everywhere and saves the day once." });

  it("with no target, goes in the short light-touch list with a few words", () => {
    const sys = system({ cards: [loyal] });
    expect(sys).toContain("## Tropes");
    expect(sys).toContain("- Loyal Hound: A dog follows the hero everywhere and saves the day once.");
    expect(sys).not.toContain("## Trope: Loyal Hound");
    expect(tropeGist("One. Two three.")).toBe("One.");
    expect(tropeGist("word ".repeat(40)).length).toBeLessThanOrEqual(91);
  });

  it("aimed at a character, waits until they're in the scene or mentioned", () => {
    const names = { alice: "Alice Vane" };
    const away = buildPrompt(base({ cards: [ice], characterNames: names }));
    expect(away.tropeModes.ice).toBe("waiting");
    expect(away.turns[0]!.content).not.toContain("Defrosting");
    // Mentioned by first name in the recent chat.
    const named = buildPrompt(base({ cards: [ice], characterNames: names, history: [{ role: "user", content: "I wave at Alice." }] }));
    expect(named.tropeModes.ice).toBe("full");
    expect(named.turns[0]!.content).toContain("## Trope: Defrosting Ice Queen\nAlice starts cold");
    // A main character is always in the scene.
    expect(buildPrompt(base({ cards: [ice], character: alice })).tropeModes.ice).toBe("full");
  });

  it("aimed at a location, genre or arc beat, comes in only there; with several targets, only when all match", () => {
    const keep = card({ id: "keep", type: "location", title: "Keep", content: "Stone.", activation: "current" });
    const noir = card({ id: "noir", type: "genre", title: "Noir", content: "Rain.", activation: "current" });
    const t = card({ id: "t", type: "trope", title: "Locked Room", content: "Someone is trapped.", targets: [{ id: "keep" }, { id: "arc", beat: "b2" }] });
    const at = (o: Partial<PromptInput>) => buildPrompt(base({ cards: [keep, noir, arc, t], ...o })).tropeModes.t;
    expect(at({ currentLocationId: "keep" })).toBe("waiting");
    expect(at({ currentLocationId: "keep", plot: withBeat({}, "arc", "b2") })).toBe("full");
    expect(at({ plot: withBeat({}, "arc", "b2") })).toBe("waiting");
    const g = card({ id: "g", type: "trope", title: "Femme Fatale", content: "A dangerous client.", targets: [{ id: "noir" }] });
    expect(buildPrompt(base({ cards: [noir, g], currentGenreId: "noir" })).tropeModes.g).toBe("full");
    expect(buildPrompt(base({ cards: [noir, g] })).tropeModes.g).toBe("waiting");
  });

  it("is sent in full while pinned, with its progress when tracked", () => {
    const plot = withTrope(withTrope({}, "ice", { pinned: true }), "ice", { progress: "Alice laughed at Wren's joke once." });
    const sys = system({ cards: [ice], plot });
    expect(sys).toContain("## Trope: Defrosting Ice Queen");
    expect(sys).toContain("Where it stands now: Alice laughed at Wren's joke once.");
  });

  it("asks the chronicle pass for trope progress and beats reached only when there are some", () => {
    const ctx = { playerName: "Wren", characterName: "Alice", currentLocation: null, cards: [], exchanges: [{ player: "Hi", reply: "Hello." }], known: [] };
    const plain = extractionTurns(ctx).map((t) => t.content).join("\n");
    expect(plain).not.toContain("beats_reached");
    expect(plain).not.toContain("tropes");
    const full = extractionTurns({ ...ctx, arcs: [{ title: "Crown and Heart", now: "Job.", next: "Betrayal." }], tropes: [{ title: "Defrosting Ice Queen", about: "Alice thaws.", progress: "" }] })
      .map((t) => t.content)
      .join("\n");
    expect(full).toContain("beats_reached");
    expect(full).toContain("Next beat: Betrayal.");
    expect(full).toContain("Defrosting Ice Queen: Alice thaws. So far: not started");
  });

  it("reads beats reached and trope progress, matching titles loosely and dropping unknown ones", () => {
    const parsed = parseExtraction(
      JSON.stringify({
        entries: [],
        scene: null,
        beats_reached: ["crown and heart", "Nope"],
        tropes: [{ title: "defrosting ice queen", progress: "Alice smiled." }, { title: "Ghost", progress: "x" }],
      }),
      { cards: [], currentLocation: null, arcs: [{ title: "Crown and Heart", now: "", next: "" }], tropes: [{ title: "Defrosting Ice Queen", about: "", progress: "" }] },
    );
    expect(parsed?.beatsReached).toEqual(["Crown and Heart"]);
    expect(parsed?.tropes).toEqual([{ title: "Defrosting Ice Queen", progress: "Alice smiled." }]);
    expect(cleanProgress('Progress: "Alice   smiled."')).toBe("Alice smiled.");
    expect(cleanProgress("word ".repeat(80)).length).toBeLessThanOrEqual(200);
  });
});

describe("plot state", () => {
  it("round-trips through JSON and drops junk", () => {
    const p = withHold(withTrope(withBeat({}, "arc", "b2"), "ice", { pinned: true, progress: "Warmer." }), "arc", true);
    expect(parsePlot(plotJson(p))).toEqual(p);
    expect(parsePlot("not json")).toEqual({});
    expect(parsePlot('{"arcs":{"a":5},"tropes":{"t":{"pinned":"yes"}}}')).toEqual({});
    expect(plotJson({})).toBe("");
    expect(withTrope(withTrope({}, "t", { pinned: true }), "t", { pinned: false }).tropes?.t).toEqual({});
  });
});
