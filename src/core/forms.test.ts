import { describe, expect, it } from "vitest";
import type { Character, NarrativeCard } from "./cards/types";
import { NO_IMAGE, portraitFor } from "./expressions";
import {
  DEFAULT_FORM,
  USER_KNOWS,
  bracketSwitches,
  isOwnName,
  unbracketForms,
  formLines,
  formReminder,
  formTargetsFor,
  formsAfterReply,
  formsInstruction,
  formsJson,
  formsNow,
  hasForms,
  formLooks,
  mergeLooks,
  parseForms,
  resolveForm,
  stripForms,
  withForm,
  type FormTarget,
} from "./forms";
import { buildPrompt } from "./promptBuilder";
import { spriteFor } from "./sprites";
import { asPlayer, playerInForm } from "./storyCast";
import { visibleText } from "./thoughts";

const elinor: Character = {
  id: "el",
  name: "Elinor",
  description: "A noblewoman hunting her brother's killer.",
  personality: "Proud, sharp.",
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
  avatar: "data:image/png;base64,MAIN",
  expressions: [
    { name: "happy", image: "data:image/png;base64,HAPPY", also: ["glad"] },
    { name: "angry", image: "data:image/png;base64,ANGRY" },
  ],
  sprite: "data:image/png;base64,SPRITE",
  pronouns: "she/her",
  forms: [
    {
      id: "f1",
      name: "Disguise",
      displayName: "Sir Ashby",
      pronouns: "he/him",
      appearance: "Short hair, a borrowed coat of arms.",
      avatar: "data:image/png;base64,ASHBY",
      expressions: [{ name: "happy", image: NO_IMAGE }],
      secret: true,
      knownBy: [USER_KNOWS, "Ruth"],
    },
    { id: "f2", name: "Werewolf", personality: "Feral.", sprite: NO_IMAGE },
  ],
  sourceData: {},
};
const plain: Character = { ...elinor, id: "pl", name: "Mira", forms: undefined, pronouns: undefined };
const targets: FormTarget[] = [{ id: "el", name: "Elinor", character: elinor }];

describe("forms", () => {
  it("only counts named forms", () => {
    expect(hasForms(elinor)).toBe(true);
    expect(hasForms(plain)).toBe(false);
    expect(hasForms({ forms: [{ id: "x", name: "  " }] })).toBe(false);
  });

  it("a form keeps its own pictures and borrows the rest", () => {
    const ashby = withForm(elinor, "f1");
    expect(ashby.avatar).toBe("data:image/png;base64,ASHBY");
    expect(ashby.personality).toBe("Proud, sharp.");
    // "happy" is No image in this form, which has its own main portrait, so it shows that portrait.
    expect(portraitFor(ashby, "<laisee-face>glad</laisee-face>\nHi")).toBe("data:image/png;base64,ASHBY");
    // Ashby has a main portrait of its own, so a mood it has no picture for shows Ashby, not Elinor's angry face.
    expect(portraitFor(ashby, "<laisee-face>angry</laisee-face>\nHi")).toBe("data:image/png;base64,ASHBY");
    expect(portraitFor(ashby, "Hi")).toBe("data:image/png;base64,ASHBY");
    const wolf = withForm(elinor, "f2");
    expect(wolf.personality).toBe("Feral.");
    expect(wolf.avatar).toBe(elinor.avatar);
    expect(spriteFor(wolf, "")).toBe("");
    expect(spriteFor(elinor, "")).toBe("data:image/png;base64,SPRITE");
    expect(withForm(elinor, DEFAULT_FORM)).toBe(elinor);
  });

  it("No image on a default expression shows no picture rather than the main one", () => {
    const c = { ...plain, expressions: [{ name: "tired", image: NO_IMAGE }] };
    expect(portraitFor(c, "<laisee-face>tired</laisee-face>\nYawn")).toBe("");
    expect(portraitFor(c, "Yawn")).toBe(c.avatar);
  });

  it("a form with its own main picture falls back to it, not to the default's same mood", () => {
    const farmgirl: Character = {
      ...plain,
      sprite: "FARM",
      sprites: [
        { name: "angry", image: "FARM-ANGRY" },
        { name: "happy", image: "FARM-HAPPY" },
      ],
      forms: [
        { id: "nun", name: "Nun", sprite: "NUN", sprites: [{ name: "happy", image: "NUN-HAPPY" }] },
        { id: "ghost", name: "Ghost", sprites: [{ name: "happy", image: "GHOST-HAPPY" }] },
        { id: "hidden", name: "Hidden", sprite: NO_IMAGE },
        { id: "nun2", name: "Nun2", sprite: "NUN", sprites: [{ name: "angry", image: NO_IMAGE }, { name: "happy", image: NO_IMAGE }] },
        { id: "ghost2", name: "Ghost2", sprites: [{ name: "angry", image: NO_IMAGE }] },
      ],
    };
    const nun = withForm(farmgirl, "nun");
    expect(spriteFor(nun, "<laisee-face>angry</laisee-face>\nHi")).toBe("NUN");
    expect(spriteFor(nun, "<laisee-face>happy</laisee-face>\nHi")).toBe("NUN-HAPPY");
    expect(spriteFor(nun, "Hi")).toBe("NUN");
    // No main sprite of its own: moods it lacks still borrow the default's, as before.
    const ghost = withForm(farmgirl, "ghost");
    expect(spriteFor(ghost, "<laisee-face>angry</laisee-face>\nHi")).toBe("FARM-ANGRY");
    expect(spriteFor(ghost, "<laisee-face>happy</laisee-face>\nHi")).toBe("GHOST-HAPPY");
    // "No image" as the main sprite isn't a picture of its own, so moods still borrow.
    expect(spriteFor(withForm(farmgirl, "hidden"), "<laisee-face>angry</laisee-face>\nHi")).toBe("FARM-ANGRY");
    // A mood set to No image in a Form with its own main sprite shows that main sprite, like a mood with no sprite.
    expect(spriteFor(withForm(farmgirl, "nun2"), "<laisee-face>angry</laisee-face>\nHi")).toBe("NUN");
    expect(spriteFor(withForm(farmgirl, "nun2"), "<laisee-face>happy</laisee-face>\nHi")).toBe("NUN");
    // Without a main sprite of its own, No image still hides the default's sprite for that mood.
    expect(spriteFor(withForm(farmgirl, "ghost2"), "<laisee-face>angry</laisee-face>\nHi")).toBe("");
    expect(formLooks([{ name: "happy", image: "a" }], "MAIN", [{ name: "happy", image: "b", also: ["glad"] }, { name: "sad", image: "c" }])).toEqual([
      { name: "happy", image: "a", also: ["glad"] },
    ]);
  });

  it("merges by keyword, own first", () => {
    const m = mergeLooks([{ name: "Happy", image: "a" }], [{ name: "happy", image: "b", also: ["glad"] }, { name: "sad", image: "c" }]);
    expect(m).toEqual([{ name: "Happy", image: "a", also: ["glad"] }, { name: "sad", image: "c" }]);
  });

  it("strips tags anywhere, half-written ones too", () => {
    expect(stripForms("<laisee-form>Elinor: Disguise</laisee-form>\nShe pins her hair.")).toEqual({
      text: "She pins her hair.",
      switches: [{ who: "Elinor", form: "Disguise" }],
    });
    expect(stripForms("Text.\n<laisee-form>Werewolf\nMore.").switches).toEqual([{ who: "", form: "Werewolf" }]);
    expect(stripForms("Hello <laisee-fo").text).toBe("Hello ");
    expect(visibleText("<laisee-form>Disguise</laisee-form>\n<laisee-face>happy</laisee-face>\nHi")).toBe("Hi");
  });

  it("reads form names, display names and the default", () => {
    expect(resolveForm(elinor, "disguise")).toBe("f1");
    expect(resolveForm(elinor, "Sir Ashby")).toBe("f1");
    expect(resolveForm(elinor, "Default")).toBe(DEFAULT_FORM);
    expect(resolveForm(elinor, "Elinor")).toBe(DEFAULT_FORM);
    expect(resolveForm(elinor, "dragon")).toBeNull();
  });

  it("on Auto a tag switches the form; a pick always wins", () => {
    expect(formsAfterReply("<laisee-form>Elinor: Disguise</laisee-form>\nOff she goes.", {}, {}, targets)).toEqual({ el: "f1" });
    expect(formsAfterReply("Nothing changes.", { el: "f1" }, {}, targets)).toEqual({ el: "f1" });
    expect(formsAfterReply("<laisee-form>Werewolf</laisee-form>\nHowl.", { el: "f1" }, {}, targets)).toEqual({ el: "f2" });
    expect(formsAfterReply("<laisee-form>Werewolf</laisee-form>\nHowl.", {}, { el: DEFAULT_FORM }, targets)).toEqual({ el: DEFAULT_FORM });
  });

  it("now: the pick, else the newest saved form, else the default", () => {
    expect(formsNow([], {}, targets)).toEqual({ el: DEFAULT_FORM });
    expect(formsNow([{ el: "f1" }, undefined], {}, targets)).toEqual({ el: "f1" });
    expect(formsNow([{ el: "f1" }, { el: "f2" }], { el: "f1" }, targets)).toEqual({ el: "f1" });
    // A deleted form falls back to the default.
    expect(formsNow([{ el: "gone" }], {}, targets)).toEqual({ el: DEFAULT_FORM });
  });

  it("tells the model the form, the pronouns and the secret", () => {
    const lines = formLines(elinor, "f1").join("\n");
    expect(lines).toContain("Current form: Disguise. Elinor is appearing as Sir Ashby (he/him).");
    expect(lines).toContain("Appearance in this form: Short hair");
    expect(lines).toContain("Only {{user}} and Ruth know that Sir Ashby is really Elinor.");
    expect(lines).toContain("calling them Sir Ashby and using he/him, never she/her");
    expect(formLines(elinor, DEFAULT_FORM)).toEqual(["Current form: Default, Elinor as herself (she/her)."]);
    expect(formLines(plain, DEFAULT_FORM)).toEqual([]);
    expect(formReminder(elinor, "f1")).toBe("Elinor is in the Disguise form, appearing as Sir Ashby (he/him).");
    expect(formsInstruction(targets)).toContain("- Elinor: Default (Elinor, she/her); Disguise (Sir Ashby, he/him); Werewolf");
  });

  it("round-trips through the stored column", () => {
    expect(parseForms(formsJson(elinor))).toEqual({ pronouns: "she/her", forms: elinor.forms });
    expect(formsJson(plain)).toBe("{}");
    expect(parseForms("not json")).toEqual({});
    expect(parseForms('{"forms":[{"id":"default","name":"x"},{"name":"no id"}]}')).toEqual({});
  });

  it("keeps a Form's own Dynamic Shots, dropping broken ones", () => {
    const howl = { id: "howl", name: "Howl", image: "data:x", keywords: ["howls"] };
    const json = JSON.stringify({ forms: [{ id: "w", name: "Werewolf", shots: [howl, { name: "no picture" }] }, { id: "n", name: "Nun", shots: [] }] });
    expect(parseForms(json).forms).toEqual([{ id: "w", name: "Werewolf", shots: [howl] }, { id: "n", name: "Nun" }]);
  });

  it("finds the story's character and linked NPCs with forms", () => {
    const npc: NarrativeCard = { id: "n1", type: "npc", title: "Lady E", content: "", activation: "keyword", keywords: [], priority: 0, link: { kind: "character", id: "el", basis: "" } };
    expect(formTargetsFor(plain, [npc], [plain, elinor], () => false).map((t) => t.id)).toEqual(["n1"]);
    expect(formTargetsFor(elinor, [], [elinor], () => false).map((t) => t.id)).toEqual(["el"]);
    expect(formTargetsFor(plain, [], [plain], () => false)).toEqual([]);
  });
});

describe("forms in the prompt", () => {
  const input = {
    persona: { id: "p", name: "Ash", description: "A courier." },
    cards: [],
    currentLocationId: null,
    history: [{ role: "user" as const, content: "Hello." }],
    authorNote: "",
    contextSize: 8000,
    maxTokens: 300,
  };

  it("adds nothing for a character without forms", () => {
    const r = buildPrompt({ ...input, character: plain });
    expect(r.turns[0]!.content).not.toContain("Current form");
    expect(r.turns[0]!.content).not.toContain("## Forms");
  });

  it("on Auto: the form, the switch instructions and a reminder", () => {
    const r = buildPrompt({ ...input, character: elinor, formTargets: targets, forms: { el: "f1" }, formPicks: {} });
    const system = r.turns[0]!.content;
    expect(system).toContain("Current form: Disguise. Elinor is appearing as Sir Ashby (he/him).");
    expect(system).toContain("Only Ash and Ruth know");
    expect(system).toContain("## Forms");
    expect(r.turns.at(-1)!.content).toContain("Elinor is in the Disguise form, appearing as Sir Ashby (he/him).");
    expect(r.sections.some((s) => s.name === "Forms")).toBe(true);
  });

  it("a picked form has no switch instructions, and the form's personality is sent", () => {
    const r = buildPrompt({ ...input, character: elinor, formTargets: targets, forms: { el: "f2" }, formPicks: { el: "f2" } });
    const system = r.turns[0]!.content;
    expect(system).not.toContain("## Forms");
    expect(system).toContain("Personality: Feral.");
    expect(system).not.toContain("Proud, sharp.");
    expect(r.overrides).toContain("Current form: Werewolf (she/her).");
  });
});

describe("forms for the character you play", () => {
  // Elinor played by you, opposite Mira; her Disguise has its own side version.
  const you: Character = {
    ...elinor,
    side: "{{char}}, a noblewoman.",
    forms: [{ ...elinor.forms![0]!, side: "{{char}} in disguise as Sir Ashby, a hedge knight." }, elinor.forms![1]!],
  };
  const isNarratorId = (id: string) => id === "narrator";
  const youTargets = formTargetsFor(plain, [], [plain, you], isNarratorId, you);
  const input = {
    cards: [],
    currentLocationId: null,
    history: [{ role: "user" as const, content: "I adjust my borrowed coat." }],
    authorNote: "",
    contextSize: 8000,
    maxTokens: 300,
    character: plain,
    formTargets: youTargets,
    formPicks: { el: "f1" },
  };

  it("your character is a target, marked as yours", () => {
    expect(youTargets).toEqual([{ id: "el", name: "Elinor", character: you, player: true }]);
    expect(formTargetsFor(plain, [], [plain], isNarratorId, plain)).toEqual([]);
  });

  it("the model can't switch your form, and isn't told how", () => {
    const after = formsAfterReply("<laisee-form>Elinor: Werewolf</laisee-form>\nThe moon rises.", { el: "f1" }, {}, youTargets);
    expect(after.el).toBe("f1");
    expect(formsInstruction(youTargets)).toBe("");
  });

  it("your persona is sent in its Form: the Form's side text, its lines, and a reminder", () => {
    const persona = playerInForm(you, "f1");
    expect(persona.avatar).toBe("data:image/png;base64,ASHBY");
    const r = buildPrompt({ ...input, persona, forms: { el: "f1" } });
    const system = r.turns[0]!.content;
    expect(system).toContain("Elinor in disguise as Sir Ashby, a hedge knight.");
    expect(system).not.toContain("a noblewoman.");
    expect(system).toContain("Current form: Disguise. Elinor is appearing as Sir Ashby (he/him).");
    // You know your own secret; only the others who know are named.
    expect(system).toContain("Only Ruth knows that Sir Ashby is really Elinor.");
    expect(system).not.toContain("## Forms");
    expect(r.turns.at(-1)!.content).toContain("Elinor is in the Disguise form, appearing as Sir Ashby (he/him).");
  });

  it("in the default form your persona is your side text, as before", () => {
    const persona = playerInForm(you, DEFAULT_FORM);
    expect(persona).toEqual(asPlayer(you));
    const system = buildPrompt({ ...input, persona, forms: { el: DEFAULT_FORM }, formPicks: {} }).turns[0]!.content;
    expect(system).toContain("Elinor, a noblewoman.");
    expect(system).toContain("Current form: Default, Elinor as herself (she/her).");
  });
});

describe("[bracket] form switches in the player's message", () => {
  const magician: Character = {
    ...plain,
    id: "you",
    name: "Rick",
    forms: [{ id: "mag", name: "Magician", displayName: "The Great Ricardo" }, { id: "wolf", name: "Werewolf" }],
  };
  const you: FormTarget = { id: "you", name: "Rick", character: magician, player: true };
  const both = [...targets, you];

  it("switches the Form named in brackets, compared like mood keywords", () => {
    expect(bracketSwitches("I put on the Phantom [Magician] outfit", [you], {})).toEqual({ you: "mag" });
    expect(bracketSwitches("I put on the [ MAGI-cian ] outfit", [you], {})).toEqual({ you: "mag" });
    expect(bracketSwitches("I become [The Great Ricardo]!", [you], {})).toEqual({ you: "mag" });
    expect(bracketSwitches("[disguise] she whispers", targets, {})).toEqual({ el: "f1" });
  });

  it("leaves other brackets alone", () => {
    expect(bracketSwitches("I check the [map] and [OOC: brb]", both, {})).toEqual({});
  });

  it("the character's own name goes back to the default form, read in order", () => {
    expect(bracketSwitches("I turned into a [werewolf]. Then [Rick] came back.", [you], {})).toEqual({ you: DEFAULT_FORM });
    expect(bracketSwitches("[ rick ] takes off the outfit", [you], { you: "mag" })).toEqual({ you: DEFAULT_FORM });
    // One word of a longer name counts too.
    expect(isOwnName({ ...magician, name: "Rick Vance" }, "Rick")).toBe(true);
    expect(isOwnName(magician, "Ricardo")).toBe(false);
  });

  it("the old shared return words no longer switch anyone", () => {
    expect(bracketSwitches("[normal] [originalform] [return]", both, { you: "mag", el: "f1" })).toEqual({});
  });

  it("with more than one candidate, the player comes first, and a name settles it", () => {
    // Elinor has a Werewolf form too.
    const two: FormTarget[] = [...targets, you];
    expect(bracketSwitches("I turn into a [werewolf]", two, {})).toEqual({ you: "wolf" });
    expect(bracketSwitches("[Elinor: werewolf]", two, {})).toEqual({ el: "f2" });
    // A name only returns that character, whoever else is changed.
    expect(bracketSwitches("[Elinor]", two, { el: "f1", you: "mag" })).toEqual({ el: DEFAULT_FORM });
    expect(bracketSwitches("[Rick]", two, { el: "f1", you: "mag" })).toEqual({ you: DEFAULT_FORM });
  });

  it("the reply that answers a [bracket] can't switch that character back", () => {
    const raw = "<laisee-form>Elinor: Disguise</laisee-form>\nShe bows.";
    expect(formsAfterReply(raw, { el: DEFAULT_FORM }, {}, targets)).toEqual({ el: "f1" });
    expect(formsAfterReply(raw, { el: DEFAULT_FORM }, {}, targets, ["el"])).toEqual({ el: DEFAULT_FORM });
  });

  it("the model reads the word without its brackets", () => {
    expect(unbracketForms("I turned into a [werewolf] and checked the [map]", [you])).toBe("I turned into a werewolf and checked the [map]");
    expect(unbracketForms("[Elinor: Disguise] on", both)).toBe("Disguise on");
  });

  it("old saved return words are dropped", () => {
    expect(parseForms(JSON.stringify({ returnWords: "human", forms: magician.forms }))).toEqual({ forms: magician.forms });
  });

  it("the model reads a returning name without its brackets", () => {
    expect(unbracketForms("[Rick] takes off his outfit", [you])).toBe("Rick takes off his outfit");
  });
});
