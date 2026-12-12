import { describe, expect, it } from "vitest";
import {
  isPlayersThought,
  formatThought,
  historyForPrompt,
  isAside,
  latestThought,
  parseThoughtsAnswer,
  splitReply,
  stripReasoning,
  thoughtsInstruction,
  visibleText,
  withThought,
  continuedReply,
  effectiveFocus,
  namesMatch,
  thoughtsCandidates,
  thoughtsTurns,
} from "./thoughts";

const reply = `"You're late," she says, sliding a mug across the bar.

<laisee-inner>
mood: Nervous
thoughts: He hasn't noticed the letter under the till. Good.
</laisee-inner>`;

describe("splitReply", () => {
  it("takes the thoughts block out of the chat text", () => {
    const r = splitReply(reply);
    expect(r.text).toBe(`"You're late," she says, sliding a mug across the bar.`);
    expect(r.thought).toEqual({ who: "", mood: "Nervous", text: "He hasn't noticed the letter under the till. Good." });
  });

  it("hides a block that is still streaming in, and half a tag", () => {
    expect(splitReply("Hello.\n\n<laisee-inner>\nmood: Ha").text).toBe("Hello.");
    expect(splitReply("Hello.\n\n<laisee-in").text).toBe("Hello.");
    expect(splitReply("Hello.\n\n<").text).toBe("Hello.");
  });

  it("reads who, and takes unlabelled text as the thought", () => {
    expect(splitReply("Hi.<laisee-inner>\nwho: **Old Tam**\nmood: suspicious, wary\nthoughts: \"Another stranger.\"\n</laisee-inner>").thought).toEqual({
      who: "Old Tam",
      mood: "Suspicious",
      text: "Another stranger.",
    });
    expect(splitReply("Hi.<laisee-inner>She smells of the sea.</laisee-inner>").thought?.text).toBe("She smells of the sea.");
  });

  it("returns no thought when there is no block or it is empty", () => {
    expect(splitReply("Just words.").thought).toBeNull();
    expect(splitReply("Words.<laisee-inner>\nmood: Happy\n</laisee-inner>").thought).toBeNull();
  });
});

describe("stripReasoning", () => {
  it("removes reasoning blocks so they never show as chat or thoughts", () => {
    expect(stripReasoning("<think>Plan the reply.</think>\nThe door creaks.")).toBe("The door creaks.");
    expect(stripReasoning("<thinking>a</thinking>Hi <reasoning>b</reasoning>there")).toBe("Hi there");
  });

  it("hides an unfinished reasoning block at the start", () => {
    expect(stripReasoning("<think>Still working it out")).toBe("");
  });

  it("drops reasoning when only the closing tag arrives", () => {
    expect(stripReasoning("Hmm, the user wants...</think>\n\nThe door creaks.")).toBe("The door creaks.");
  });

  it("leaves a <think> in the middle of the story alone", () => {
    expect(stripReasoning("She wrote <think> on the wall.")).toBe("She wrote <think> on the wall.");
  });

  it("is applied by visibleText", () => {
    expect(visibleText(`<think>x</think>${reply}`)).toBe(`"You're late," she says, sliding a mug across the bar.`);
  });
});

describe("withThought", () => {
  it("replaces a reply's thoughts and keeps its words", () => {
    const out = withThought(reply, { who: "", mood: "Calm", text: "All is well." });
    expect(splitReply(out)).toEqual({ text: `"You're late," she says, sliding a mug across the bar.`, thought: { who: "", mood: "Calm", text: "All is well." }, face: "" });
  });

  it("round-trips through formatThought", () => {
    const t = { who: "Narrator", mood: "", text: "Something moves below deck." };
    expect(splitReply(`Waves.\n\n${formatThought(t)}`).thought).toEqual(t);
    expect(isAside(t)).toBe(true);
  });
});

describe("historyForPrompt", () => {
  const history = [
    { role: "assistant", content: "First.<laisee-inner>thoughts: old secret</laisee-inner>" },
    { role: "user", content: "Hi." },
    { role: "assistant", content: "<think>x</think>Second.<laisee-inner>\nmood: Sad\nthoughts: new secret\n</laisee-inner>" },
    { role: "user", content: "And?" },
  ];

  it("keeps only the latest reply's thoughts", () => {
    const out = historyForPrompt(history, true).map((m) => m.content);
    expect(out[0]).toBe("First.");
    expect(out[2]).toBe("Second.\n\n<laisee-inner>\nmood: Sad\nthoughts: new secret\n</laisee-inner>");
    expect(out[3]).toBe("And?");
  });

  it("keeps none when thoughts are off", () => {
    expect(historyForPrompt(history, false).map((m) => m.content)).toEqual(["First.", "Hi.", "Second.", "And?"]);
  });
});

describe("latestThought", () => {
  it("reads only the newest reply", () => {
    expect(latestThought([{ role: "assistant", raw: reply }, { role: "user", raw: "Hi" }])?.mood).toBe("Nervous");
    expect(latestThought([{ role: "assistant", raw: reply }, { role: "assistant", raw: "No thoughts here." }])).toBeNull();
  });
});

describe("thoughtsInstruction", () => {
  it("asks for the character's own thoughts in LAISEE's tag", () => {
    const t = thoughtsInstruction({ narrator: false, moods: ["Happy", "Sad"] });
    expect(t).toContain("<laisee-inner>");
    expect(t).toContain("{{char}}'s inner thoughts");
    expect(t).not.toMatch(/<think|<thoughts>/);
  });

  it("asks a narrator for whoever spoke last, or a hint rather than a reveal", () => {
    const t = thoughtsInstruction({ narrator: true, moods: ["Happy"] });
    expect(t).toContain("who: their name");
    expect(t).toContain('"who: Narrator"');
    expect(t).toContain("without giving it away");
  });
});

describe("parseThoughtsAnswer", () => {
  it("accepts the block with or without tags", () => {
    expect(parseThoughtsAnswer("<laisee-inner>\nmood: Happy\nthoughts: Yes!\n</laisee-inner>")).toEqual({ who: "", mood: "Happy", text: "Yes!" });
    expect(parseThoughtsAnswer("mood: Angry\nthoughts: How dare he.")).toEqual({ who: "", mood: "Angry", text: "How dare he." });
    expect(parseThoughtsAnswer("")).toBeNull();
  });
});

describe("replies saved before the rename to LAISEE", () => {
  const old = "Hi.<lmrp-inner>\nmood: Wary\nthoughts: Who is this?\n</lmrp-inner>";

  it("still reads the old tag and hides it from the chat", () => {
    const r = splitReply(old);
    expect(r.text).toBe("Hi.");
    expect(r.thought).toEqual({ who: "", mood: "Wary", text: "Who is this?" });
  });

  it("sends the latest one back to the model in the new tag", () => {
    const out = historyForPrompt([{ role: "assistant", content: old }], true).map((m) => m.content);
    expect(out[0]).toBe("Hi.\n\n<laisee-inner>\nmood: Wary\nthoughts: Who is this?\n</laisee-inner>");
  });
});

describe("cut-off thoughts", () => {
  it("marks a block that never closed, and keeps the words out of the chat", () => {
    const raw = "The barkeep slams the mug down.\n\n<laisee-inner>\nwho: Barkeep\nmood: Angry\nthoughts: Not on my watch. I won't let some shadowy figure";
    const { text, thought } = splitReply(raw);
    expect(text).toBe("The barkeep slams the mug down.");
    expect(thought).toEqual({ who: "Barkeep", mood: "Angry", text: "Not on my watch. I won't let some shadowy figure", cut: true });
  });

  it("doesn't mark a finished block, and replacing a cut one closes it", () => {
    const done = "Hi.\n\n<laisee-inner>\nmood: Calm\nthoughts: Fine.\n</laisee-inner>";
    expect(splitReply(done).thought?.cut).toBeUndefined();
    const cut = "Hi.\n\n<laisee-inner>\nmood: Calm\nthoughts: Half a";
    const fixed = withThought(cut, { who: "", mood: "Calm", text: "Half a thought, now whole." });
    expect(splitReply(fixed)).toEqual({ text: "Hi.", thought: { who: "", mood: "Calm", text: "Half a thought, now whole." }, face: "" });
  });
});

describe("a name in place of laisee in the tag", () => {
  it("reads <name-inner> as thoughts, with the name as who", () => {
    const raw = "She smiles.\n\n<mira-inner>\nmood: Wary\nthoughts: He knows.\n</mira-inner>";
    expect(splitReply(raw)).toEqual({ text: "She smiles.", thought: { who: "Mira", mood: "Wary", text: "He knows." }, face: "" });
  });

  it("keeps a who line over the tag's name, and takes any closing tag", () => {
    const raw = "Hi.\n<mira-inner>\nwho: Old Tom\nthoughts: Trouble.\n</laisee-inner>";
    expect(splitReply(raw).thought).toEqual({ who: "Old Tom", mood: "", text: "Trouble." });
  });

  it("names nobody from our own tag", () => {
    expect(splitReply("Hi.\n<laisee-inner>\nthoughts: Fine.\n</laisee-inner>").thought?.who).toBe("");
  });

  it("spots the player's own thoughts", () => {
    const t = splitReply("Hi.\n<john-inner>\nthoughts: I should leave.\n</john-inner>").thought!;
    expect(isPlayersThought(t, "John")).toBe(true);
    expect(isPlayersThought(t, "Mira")).toBe(false);
    expect(isPlayersThought({ who: "", mood: "", text: "x" }, "John")).toBe(false);
  });

  it("leaves other angle brackets in the story alone", () => {
    expect(splitReply("A sign reads <inner gate>.").text).toBe("A sign reads <inner gate>.");
  });
});

describe("thoughts while they stream in", () => {
  const stream = (s: string) => Array.from({ length: s.length }, (_, i) => splitReply(s.slice(0, i + 1)).thought);

  it("never lets the name swallow the thought when the labels share a line", () => {
    const raw = "You step in.\n\n<laisee-inner>\nwho: Mira, mood: Wary, thoughts: He knows about the letter.\n</laisee-inner>";
    for (const t of stream(raw)) expect(t?.who.length ?? 0).toBeLessThanOrEqual(4);
    expect(splitReply(raw).thought).toEqual({ who: "Mira", mood: "Wary", text: "He knows about the letter." });
  });

  it("leaves a half-written closing tag out of the thought", () => {
    expect(splitReply("Hi.\n<laisee-inner>\nthoughts: He knows. </laisee-inn").thought?.text).toBe("He knows.");
  });

  it("drops a who line that runs on into a sentence", () => {
    expect(splitReply("Hi.\n<laisee-inner>\nwho: Mira, who has been waiting by the door all evening\nthoughts: Late again.\n</laisee-inner>").thought?.who).toBe("");
  });
});

describe("the player's own thoughts", () => {
  const t = (who: string) => ({ who, mood: "", text: "x" });
  it("matches the persona by full or first name, and by 'you'", () => {
    expect(isPlayersThought(t("John"), "John Carter")).toBe(true);
    expect(isPlayersThought(t("John Carter"), "John")).toBe(true);
    expect(isPlayersThought(t("You"), "John")).toBe(true);
    expect(isPlayersThought(t("Mira"), "John Carter")).toBe(false);
  });

  it("asks for first person", () => {
    expect(thoughtsInstruction({ narrator: true, moods: ["Calm"] })).toMatch(/first person/);
    expect(thoughtsInstruction({ narrator: true, moods: ["Calm"] })).toMatch(/never \{\{user\}\}/);
  });
});

describe("continuing a cut-off reply", () => {
  it("keeps the reply's expression and thoughts when the continuation has none", () => {
    const before = "<laisee-face>smug</laisee-face>\nShe leans in and\n\n<laisee-inner>\nthoughts: Got him.\n</laisee-inner>";
    const out = continuedReply(before, "She leans in and whispers.");
    expect(splitReply(out).face).toBe("smug");
    expect(splitReply(out).thought?.text).toBe("Got him.");
    expect(visibleText(out)).toBe("She leans in and whispers.");
    expect(out.startsWith("<laisee-face>smug</laisee-face>\n")).toBe(true);
  });

  it("takes the continuation's own expression when it names one", () => {
    const out = continuedReply("<laisee-face>smug</laisee-face>\nShe leans in and", "She leans in and <laisee-face>angry</laisee-face>\nsnaps.");
    expect(splitReply(out).face).toBe("angry");
    expect(out.startsWith("<laisee-face>angry</laisee-face>\n")).toBe(true);
  });

  it("adds no tag to a reply that never had one", () => {
    expect(continuedReply("She leans in and", "She leans in and whispers.")).toBe("She leans in and whispers.");
  });
});

describe("changing whose thoughts are shown", () => {
  it("asks for the picked character by name, whoever else is in the scene", () => {
    const t = thoughtsInstruction({ narrator: true, moods: ["Calm"], focus: "Odile" });
    expect(t).toContain("Odile's inner thoughts");
    expect(t).toContain("who: Odile");
    expect(t).toContain("never anyone else's");
    expect(t).toContain("Never write {{user}}'s thoughts");
    expect(t).not.toContain('"who: Narrator"');
  });

  it("asks the fallback call for the picked character too", () => {
    const turns = thoughtsTurns({ characterName: "Mira", playerName: "John", narrator: false, playerMessage: "Hi", reply: "Hello.", moods: ["Calm"], focus: "Ash" });
    expect(turns[0]!.content).toContain("who: Ash");
    expect(turns[1]!.content).toContain("Write the inner thoughts of Ash");
  });

  it("drops a pick that is the story's own character, but not in a Narrator story", () => {
    expect(effectiveFocus("Mira", "Mira", false)).toBe("");
    expect(effectiveFocus(" ", "Mira", false)).toBe("");
    expect(effectiveFocus("Ash", "Mira", false)).toBe("Ash");
    expect(effectiveFocus("Narrator", "Narrator", true)).toBe("Narrator");
  });

  it("matches a first name to a full one", () => {
    expect(namesMatch("Odile", "Odile Marsh")).toBe(true);
    expect(namesMatch("odile marsh", "Odile")).toBe(true);
    expect(namesMatch("Ash", "Mira")).toBe(false);
    expect(namesMatch("", "Mira")).toBe(false);
  });

  it("lists the character, NPCs and past thinkers, never the player or the narrator", () => {
    const messages = [
      { role: "assistant", raw: "Hi.<laisee-inner>\nwho: Bram\nthoughts: Trouble.\n</laisee-inner>" },
      { role: "user", raw: "Hello" },
      { role: "assistant", raw: "Rain.<laisee-inner>\nwho: Narrator\nthoughts: Something waits.\n</laisee-inner>" },
      { role: "assistant", raw: "Yes.<laisee-inner>\nwho: John\nthoughts: Mine.\n</laisee-inner>" },
      { role: "assistant", raw: "So.<laisee-inner>\nwho: Odile\nthoughts: Again.\n</laisee-inner>" },
    ];
    expect(thoughtsCandidates({ character: "Mira", npcs: ["Odile Marsh", "John"], messages, playerName: "John Carter" })).toEqual(["Mira", "Odile Marsh", "Bram"]);
    expect(thoughtsCandidates({ character: "", npcs: [], messages, playerName: "" })).toEqual(["Bram", "John", "Odile"]);
  });
});

describe("beats through splitReply", () => {
  it("returns the beats and keeps them out of the shown text", () => {
    const r = splitReply(`"Line." *Action.*\n<laisee-beats>\nlight: candle\n</laisee-beats>`);
    expect(r.beats).toEqual({ light: "candle" });
    expect(r.text).not.toContain("laisee-beats");
    expect(r.text).toContain("Line.");
  });

  it("is absent for a reply without a block", () => {
    expect(splitReply("Just prose.").beats).toBeUndefined();
  });

  it("holds a half-written block back mid-stream", () => {
    const r = splitReply("prose\n<laisee-beats>\nlig");
    expect(r.beats).toBeUndefined();
    expect(r.text).not.toContain("<");
  });
});
