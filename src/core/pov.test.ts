import { describe, expect, it } from "vitest";
import type { Character } from "./cards/types";
import { impersonateCue, IMPERSONATE_OVERRIDE_THIRD, IMPERSONATE_SYSTEM, IMPERSONATE_SYSTEM_THIRD } from "./impersonate";
import { fillMacros } from "./macros";
import { narratorCharacter } from "./narrator";
import { buildPrompt, type PromptInput } from "./promptBuilder";
import { effectiveMainPov, EVERYONE_THIRD, MAIN_FIRST, MAIN_THIRD, mainPovLocked, POV_WINS, povSection, USER_SECOND, USER_THIRD, userPov } from "./pov";

const char = (id: string, name: string): Character => ({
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
const mira = char("m", "Mira");
const ash = { id: "p", name: "Ash", description: "A courier." };

const input = (over: Partial<PromptInput> = {}): PromptInput => ({
  character: mira,
  persona: ash,
  cards: [],
  currentLocationId: null,
  history: [{ role: "user", content: "Hello." }],
  authorNote: "",
  contextSize: 100_000,
  maxTokens: 500,
  countTokens: (s) => s.length,
  ...over,
});
const system = (over: Partial<PromptInput> = {}) => buildPrompt(input(over)).turns[0]!.content;
const filled = (s: string, charName = "Mira", user = "Ash") => fillMacros(s, { char: charName, user });

describe("point of view rules", () => {
  it("locks the Main to third person with several Mains or the Narrator", () => {
    expect(mainPovLocked({ several: false, narrator: false })).toBe(false);
    expect(mainPovLocked({ several: true, narrator: false })).toBe(true);
    expect(mainPovLocked({ several: false, narrator: true })).toBe(true);
    expect(effectiveMainPov("first", false)).toBe("first");
    expect(effectiveMainPov("first", true)).toBe("third");
    expect(effectiveMainPov(undefined, false)).toBe("third");
  });
  it("refers to the player as you only when they play someone", () => {
    expect(userPov(true)).toBe("second");
    expect(userPov(false)).toBe("third");
  });
  it("names both in one short section", () => {
    expect(povSection({ main: "first", locked: false, user: "second" })).toBe(`## Point of view\n${MAIN_FIRST}\n${USER_SECOND}\n${POV_WINS}`);
    expect(povSection({ main: "first", locked: true, user: "third" })).toBe(`## Point of view\n${EVERYONE_THIRD}\n${USER_THIRD}\n${POV_WINS}`);
  });
});

describe("point of view in the prompt", () => {
  it("defaults to third person for the Main and you for the player", () => {
    const s = system();
    expect(s).toContain(filled(MAIN_THIRD));
    expect(s).toContain(filled(USER_SECOND));
  });
  it("sends first person for a single Main when picked", () => {
    expect(system({ mainPov: "first" })).toContain(filled(MAIN_FIRST));
  });
  it("ignores first person with several Mains or the Narrator", () => {
    const several = system({ mainPov: "first", mains: [char("o", "Odile")] });
    expect(several).toContain(EVERYONE_THIRD);
    expect(several).not.toContain("tells their own part");
    const narrator = system({ mainPov: "first", character: narratorCharacter() });
    expect(narrator).toContain(EVERYONE_THIRD);
  });
  it("uses third person for the player when playing as no one", () => {
    const s = system({ persona: null });
    expect(s).toContain(USER_THIRD);
    expect(s).not.toContain(filled(USER_SECOND, "Mira", "User"));
  });
  it("comes after the Lead line", () => {
    const s = system();
    expect(s.indexOf("## Point of view")).toBeGreaterThan(s.indexOf("newest turn sets the story's direction"));
  });
});

describe("Impersonate follows the player's point of view", () => {
  it("writes in first person when the player is you", () => {
    const s = system({ impersonate: impersonateCue({ pov: "second" }) });
    expect(s.startsWith(filled(IMPERSONATE_SYSTEM).trim())).toBe(true);
    expect(s).not.toContain("## Point of view");
  });
  it("writes the player's direction in third person when playing as no one", () => {
    const cue = impersonateCue({ pov: "third", guide: "the guard lets them in" });
    expect(cue).toContain("third person");
    expect(cue).not.toContain("first person");
    expect(cue).toContain("the guard lets them in");
    const s = system({ persona: null, impersonate: cue });
    expect(s.startsWith(filled(IMPERSONATE_SYSTEM_THIRD, "Mira", "User").trim())).toBe(true);
    expect(s.endsWith(filled(IMPERSONATE_OVERRIDE_THIRD, "Mira", "User").trim())).toBe(true);
  });
});
