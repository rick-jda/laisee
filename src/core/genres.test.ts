import { describe, expect, it } from "vitest";
import { activationLabel, activationsFor, CARD_TYPE_INFO, type NarrativeCard } from "./cards/types";
import { buildPrompt, type PromptInput } from "./promptBuilder";
import { missingStarterGenres, STARTER_GENRES } from "./genres";
import { LIMITS } from "./limits";
import { builderSystemPrompt, campaignPlan, parseCardBlock, SINGLE } from "./campaign";
import { libraryCounts, libraryLabel, LIBRARY_KINDS } from "./library";
import { toCardV2 } from "./cards/characterCard";

let n = 0;
const card = (c: Partial<NarrativeCard>): NarrativeCard => ({
  id: `g${++n}`,
  type: "genre",
  title: "Noir",
  content: "Hard-boiled.",
  activation: "current",
  keywords: [],
  priority: 0,
  ...c,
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

describe("genre cards", () => {
  it("ships the starters named in the plan, each within the field limit", () => {
    expect(STARTER_GENRES.map((g) => g.title)).toEqual(["Fantasy", "Science fiction", "Noir", "Horror", "Mystery", "Romance", "Slice of life"]);
    for (const g of STARTER_GENRES) expect(g.content.length).toBeLessThanOrEqual(LIMITS.genre);
  });

  it("adds only the starters the library is missing", () => {
    expect(missingStarterGenres([])).toHaveLength(7);
    const left = missingStarterGenres([{ type: "genre", title: " noir " }, { type: "lore", title: "Horror" }]);
    expect(left.map((g) => g.title)).not.toContain("Noir");
    expect(left.map((g) => g.title)).toContain("Horror");
    expect(left.every((g) => g.type === "genre" && g.activation === "current")).toBe(true);
  });

  it("is only ever the story's current genre or off", () => {
    expect(activationsFor("genre")).toEqual(["current", "off"]);
    expect(activationsFor("location")).toContain("current");
    expect(activationsFor("lore")).not.toContain("current");
    expect(activationLabel("genre", "current")).toBe("Sent while it's the story's genre");
    expect(CARD_TYPE_INFO.genre.defaultActivation).toBe("current");
    expect(CARD_TYPE_INFO.premise.hint).not.toMatch(/genre/i);
  });

  it("sends the current genre after the Rules and before the Premise, with the Tone after it", () => {
    const noir = card({ title: "Noir", content: "Rain and betrayal." });
    const horror = card({ title: "Horror", content: "Dread." });
    const r = buildPrompt(
      base({
        cards: [
          card({ type: "premise", title: "Storm", content: "A missing heiress.", activation: "always" }),
          noir,
          horror,
          card({ type: "rule", content: "Write in second person.", activation: "always" }),
        ],
        currentGenreId: noir.id,
        tone: "tense",
      }),
    );
    const sys = r.turns[0]!.content;
    const at = ["## Rules", "## Genre: Noir\nRain and betrayal.", "## Premise", "tense"].map((s) => sys.indexOf(s));
    expect(at.every((p) => p >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(sys).not.toContain("Dread.");
    expect(r.sections.map((s) => s.name)).toContain("Genre: Noir");
  });

  it("sends no genre when none is current, or the current one is off", () => {
    const noir = card({});
    expect(buildPrompt(base({ cards: [noir] })).turns[0]!.content).not.toContain("## Genre");
    expect(buildPrompt(base({ cards: [{ ...noir, activation: "off" }], currentGenreId: noir.id })).turns[0]!.content).not.toContain("## Genre");
  });

  it("swaps mid-story: the next prompt carries the new genre", () => {
    const noir = card({ title: "Noir", content: "N." });
    const romance = card({ title: "Romance", content: "R." });
    const sys = (id: string) => buildPrompt(base({ cards: [noir, romance], currentGenreId: id })).turns[0]!.content;
    expect(sys(noir.id)).toContain("## Genre: Noir");
    expect(sys(romance.id)).toContain("## Genre: Romance");
    expect(sys(romance.id)).not.toContain("## Genre: Noir");
  });

  it("has its own Genres entry in the library", () => {
    expect(LIBRARY_KINDS).toContain("genre");
    expect(libraryLabel("genre")).toBe("Genres");
    expect(libraryCounts(0, 0, [card({}), card({ type: "lore" })]).genre).toBe(1);
  });

  it("is one of the Quick Campaign Creator's cards, one per campaign, and starts the story", () => {
    expect(SINGLE).toContain("genre");
    expect(parseCardBlock("type: genre\ntitle: Cozy mystery\ncontent:\nGentle puzzles.")).toMatchObject({ kind: "genre", title: "Cozy mystery" });
    const prompt = builderSystemPrompt([]);
    expect(prompt).toContain("- genre:");
    expect(prompt).toContain("Slice of life");
    expect(prompt).toMatch(/premise: the story's setup and tone/);
    const plan = campaignPlan([
      { id: "a", kind: "genre", title: "Cozy mystery", content: "Gentle puzzles.", personality: "", keywords: [] },
      { id: "b", kind: "premise", title: "Gull Bay", content: "A village.", personality: "", keywords: [] },
    ]);
    expect(plan.cards[0]).toMatchObject({ type: "genre", activation: "current", keywords: [] });
  });

  it("exports as an always-on lorebook entry", () => {
    const ch = { name: "Mira", sourceData: {} } as never;
    const out = toCardV2(ch, [card({ title: "Noir" })]) as { data: { character_book: { entries: { constant: boolean }[] } } };
    expect(out.data.character_book.entries[0]!.constant).toBe(true);
  });
});
