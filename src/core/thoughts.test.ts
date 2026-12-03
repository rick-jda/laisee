import { describe, expect, it } from "vitest";
import {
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
