import { describe, expect, it } from "vitest";
import type { Character } from "./cards/types";
import { impersonateCue, IMPERSONATE_CUE_START, IMPERSONATE_OVERRIDE, tidyImpersonation } from "./impersonate";
import { buildPrompt, type PromptInput } from "./promptBuilder";
import { fillMacros } from "./macros";

const mira: Character = {
  id: "c",
  name: "Mira",
  description: "{{char}} runs the Gilded Gull tavern.",
  personality: "",
  scenario: "",
  firstMessage: "",
  alternateGreetings: [],
  exampleDialogue: "<START>\n{{user}}: Hi\n{{char}}: You're late.",
  systemPrompt: "",
  postHistoryInstructions: "",
  creatorNotes: "",
  creator: "",
  characterVersion: "",
  tags: [],
  avatar: "",
  sourceData: {},
};

const input = (over: Partial<PromptInput> = {}): PromptInput => ({
  character: mira,
  persona: { id: "p", name: "Ash", description: "A courier with a debt." },
  cards: [],
  currentLocationId: null,
  history: [
    { role: "user", content: "*steps inside* \"Room for one more?\"" },
    { role: "assistant", content: "Mira looks up from the bar." },
  ],
  authorNote: "The storm gets worse.",
  contextSize: 100_000,
  maxTokens: 500,
  thoughts: true,
  choices: true,
  countTokens: (s) => s.length,
  ...over,
});

describe("impersonateCue", () => {
  it("asks for the player's turn in asterisk style, with their mood and Form", () => {
    const cue = impersonateCue({ mood: "Nervous", form: "Wolf", hasOwnTurns: true });
    expect(cue.startsWith(IMPERSONATE_CUE_START)).toBe(true);
    expect(cue).toContain("(now as Wolf)");
    expect(cue).toContain("feeling nervous");
    expect(cue).toContain("*asterisks*");
    expect(cue).toContain("Keep the length and voice of {{user}}'s earlier turns");
    expect(cue).toContain('first person as {{user}}: "I" and "my", never "you"');
  });

  it("on Auto mood, lets the mood show in an action; with no turns yet, asks for one paragraph", () => {
    const cue = impersonateCue({});
    expect(cue).toContain("mood show in an *action*");
    expect(cue).toContain("one short paragraph");
    expect(cue).not.toContain("now as");
  });

  it("writes out what the player already typed", () => {
    expect(impersonateCue({ guide: 'ask about the "ship"' })).toContain(`write it out in their voice, keeping what it says: "ask about the 'ship'"`);
  });
});

describe("buildPrompt with impersonate", () => {
  const cue = impersonateCue({ mood: "Calm" });
  const r = buildPrompt(input({ impersonate: cue }));
  const system = r.turns[0]!.content;
  const last = r.turns.at(-1)!;

  it("swaps the roles: the player's turns are the model's own, and the cue follows the story's latest reply", () => {
    expect(r.turns.map((t) => t.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(r.turns[2]!.content).toBe('*steps inside* "Room for one more?"');
    expect(last.content).toBe(`Mira looks up from the bar.\n\n${fillMacros(cue, { char: "Mira", user: "Ash" }).trim()}`);
  });

  it("puts the player's role in place of the storyteller's prompt and lines", () => {
    expect(system.startsWith("You are Ash, a character in an interactive story. The story is told by Mira")).toBe(true);
    expect(system).not.toContain("never speak for the user");
    expect(system).not.toContain("Keep the story moving");
    expect(system).not.toContain("Never write Ash's words");
    expect(system).not.toContain("You're late.");
    expect(system).toContain("Mira runs the Gilded Gull tavern.");
  });

  it("keeps the Author's note out and leaves out the reply-only tags and reminders", () => {
    const all = r.turns.map((t) => t.content).join("\n");
    expect(all).not.toContain("The storm gets worse.");
    expect(all).not.toContain("laisee-inner");
    expect(all).not.toContain("laisee-choices");
    expect(all).not.toContain("Ash's turn]");
  });

  it("ends the system message with the role swap, and keeps the persona", () => {
    expect(system.endsWith(fillMacros(IMPERSONATE_OVERRIDE, { char: "Mira", user: "Ash" }).trim())).toBe(true);
    expect(system).toContain("A courier with a debt.");
    expect(r.sections.some((s) => s.name === "Impersonate")).toBe(true);
  });

  it("after a player message that has no reply yet, the cue is a turn of its own", () => {
    const pending = buildPrompt(input({ impersonate: cue, history: [{ role: "user", content: "Hello?" }] }));
    expect(pending.turns.map((t) => t.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(pending.turns[2]!.content).toBe("Hello?");
    expect(pending.turns[3]!.content.startsWith("[Write Ash's next turn")).toBe(true);
  });

  it("a normal prompt still carries the Author's note", () => {
    const normal = buildPrompt(input());
    const all = normal.turns.map((t) => t.content).join("\n");
    expect(all).toContain("The storm gets worse.");
    expect(all).toContain("laisee-inner");
    expect(all).toContain("laisee-choices");
    expect(all).toContain("You're late.");
  });
});

describe("tidyImpersonation", () => {
  it("drops a name label, a turn label, tags and thoughts", () => {
    expect(tidyImpersonation('Ash: *grins* "Sure."', "Ash")).toBe('*grins* "Sure."');
    expect(tidyImpersonation('**Ash:** *grins*', "Ash")).toBe("*grins*");
    expect(tidyImpersonation("[Ash's turn]\n*nods*", "Ash")).toBe("*nods*");
    expect(tidyImpersonation("<think>plan</think>*nods* \"Fine.\"\n<laisee-inner>\nAsh: worried\n</laisee-inner>", "Ash")).toBe('*nods* "Fine."');
  });

  it("stops where someone else starts speaking", () => {
    expect(tidyImpersonation('*waves* "Hi."\nMira: "Sit down."', "Ash", ["Mira"])).toBe('*waves* "Hi."');
    expect(tidyImpersonation('*waves* "Hi, Mira."', "Ash", ["Mira"])).toBe('*waves* "Hi, Mira."');
  });
});
