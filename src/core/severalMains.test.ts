import { describe, expect, it } from "vitest";
import type { Character, Expression } from "./cards/types";
import { faceFor, portraitFor } from "./expressions";
import { buildPrompt, type PromptInput } from "./promptBuilder";
import { SEVERAL_MAINS_PROMPT } from "./prompt";
import { castCard, joinNames, moreMains } from "./storyCast";

const person = (id: string, name: string, over: Partial<Character> = {}): Character => ({
  id,
  name,
  description: `{{char}} is ${name}.`,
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
  ...over,
});

const face = (name: string): Expression => ({ name, image: `data:${name}` });
const ana = person("a", "Ana", { systemPrompt: "{{char}} speaks in short sentences.", postHistoryInstructions: "{{char}} never lies.", expressions: [face("smug")], exampleDialogue: "{{char}}: Hm." });
const ben = person("b", "Ben", { expressions: [face("calm"), face("angry")] });

const base = (over: Partial<PromptInput> = {}): PromptInput => ({
  character: ana,
  mains: [ben],
  persona: { id: "p", name: "Ash", description: "A courier." },
  cards: [castCard({ characterId: "b", role: "main", activation: "keyword", keywords: [], priority: 0 }, ben)],
  currentLocationId: null,
  history: [{ role: "user", content: "Hello, both of you." }],
  authorNote: "{{char}} are in the inn.",
  contextSize: 100_000,
  maxTokens: 500,
  countTokens: (s) => s.length,
  ...over,
});

const systemOf = (over: Partial<PromptInput> = {}) => buildPrompt(base(over)).turns[0]!.content;

describe("several main characters", () => {
  it("uses the storyteller prompt and puts each card's own prompt in its section", () => {
    const sys = systemOf();
    expect(sys.startsWith(SEVERAL_MAINS_PROMPT.replaceAll("{{char}}", "Ana and Ben").replaceAll("{{user}}", "Ash"))).toBe(true);
    expect(sys).toContain("## Ana\nAna is Ana.\nHow to play Ana: Ana speaks in short sentences.");
    expect(sys).toContain("## Ben\nBen is Ben.");
  });

  it("sends each main in full once, not again as a side character", () => {
    const built = buildPrompt(base());
    const names = built.sections.map((s) => s.name);
    expect(names).toContain("Main character: Ana");
    expect(names).toContain("Main character: Ben");
    expect(names).not.toContain("Ben");
  });

  it("fills {{char}} with each card's own name in its text, and all names in shared text", () => {
    const built = buildPrompt(base());
    const last = built.turns.at(-1)!.content;
    expect(last).toContain("Ana never lies.");
    expect(last).toContain("Ana and Ben are in the inn.");
    expect(built.turns[0]!.content).toContain("## Example dialogue: Ana\nAna: Hm.");
  });

  it("asks for a face per name, from each one's list", () => {
    const sys = systemOf();
    expect(sys).toContain("- Ana: smug");
    expect(sys).toContain("- Ben: calm, angry");
    expect(sys).toContain("<laisee-face>Ana: smug; Ben: calm; present: Ana, Ben</laisee-face>");
  });

  it("names side characters with sprites in the tag too, so the stage knows who spoke", () => {
    const tess = person("t", "Tess", {});
    const side = castCard({ characterId: "t", activation: "always", keywords: [], priority: 0 }, tess);
    const sys = systemOf({ mains: [], cards: [side], sideFaces: { t: ["wary"] } });
    expect(sys).toContain("- Ana: smug");
    expect(sys).toContain("- Tess: wary");
    expect(sys).toContain("<laisee-face>Ana: smug; Tess: wary; present: Ana, Tess</laisee-face>");
    expect(sys).toContain("speaks or does something");
    expect(sys).toContain("still in the scene when the reply ends, including those who stay silent");
    // A side character with no list of their own is asked for a free mood.
    expect(systemOf({ mains: [], cards: [side], sideFaces: { t: [] } })).toContain("- Tess: any one word for their mood");
    // Without sprites, or not sent this turn, they aren't named.
    expect(systemOf({ mains: [], cards: [side] })).not.toContain("- Tess");
    expect(systemOf({ mains: [], cards: [{ ...side, activation: "keyword" }], sideFaces: { t: ["wary"] } })).not.toContain("- Tess");
  });

  it("keeps one main as before", () => {
    const sys = systemOf({ mains: [], cards: [] });
    expect(sys.startsWith("Ana speaks in short sentences.")).toBe(true);
    expect(sys).toContain("## Ana");
  });
});

describe("faces by name", () => {
  it("picks each one's part of the tag", () => {
    expect(faceFor("Ana: smug; Ben: angry", "Ben")).toBe("angry");
    expect(faceFor("Ana: smug; Ben: angry", "ana")).toBe("smug");
    expect(faceFor("Ana: smug", "Ben")).toBe("");
  });
  it("gives a tag without names to the first main only", () => {
    expect(faceFor("smug", "Ana")).toBe("smug");
    expect(faceFor("smug", "Ben", false)).toBe("");
  });
  it("shows the named face in each portrait", () => {
    const raw = "<laisee-face>Ana: smug; Ben: angry</laisee-face>\nThey nod.";
    expect(portraitFor(ana, raw)).toBe("data:smug");
    expect(portraitFor(ben, raw)).toBe("data:angry");
  });
});

describe("story cast helpers", () => {
  it("joins names for shared text", () => {
    expect(joinNames(["Ana"])).toBe("Ana");
    expect(joinNames(["Ana", "Ben"])).toBe("Ana and Ben");
    expect(joinNames(["Ana", "Ben", "Cid"])).toBe("Ana, Ben and Cid");
  });
  it("lists the other mains and sends them every reply", () => {
    const cast = [
      { characterId: "b", role: "main" as const, activation: "keyword" as const, keywords: [], priority: 0 },
      { characterId: "a", activation: "keyword" as const, keywords: [], priority: 0 },
    ];
    expect(moreMains(cast, [ana, ben]).map((c) => c.name)).toEqual(["Ben"]);
    expect(castCard(cast[0]!, ben)).toMatchObject({ activation: "always", castMain: true });
  });
});
