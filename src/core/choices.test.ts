import { describe, expect, it } from "vitest";
import { CHOICES_QUOTE_RULE, choiceLabel, choicesInstruction, choicesTurns, formatChoices, parseChoices, parseChoicesAnswer, stripChoices, withChoices } from "./choices";
import { continuedReply, splitReply, thoughtsInstruction, visibleText, withThought } from "./thoughts";

const block = "<laisee-choices>\n1. I ask Wren where the path leads.\n2. \"We should turn back.\"\n3. I follow the tracks.\n</laisee-choices>";

describe("choices", () => {
  it("takes the block out of a reply and reads its options", () => {
    const { text, choices } = stripChoices(`The path splits.\n\n${block}`);
    expect(text.trim()).toBe("The path splits.");
    expect(choices).toEqual(["I ask Wren where the path leads.", '"We should turn back."', "I follow the tracks."]);
  });

  it("has no choices when there's no block", () => {
    expect(stripChoices("Just words.").choices).toBeNull();
  });

  it("drops bullets, numbering and labels, keeps at most three and no repeats", () => {
    expect(parseChoices("- one\n* two\n**Option 3:** three\n4) four\n- one")).toEqual(["one", "two", "three"]);
    expect(parseChoices("1) a\n(2) b\nB. c")).toEqual(["a", "b", "c"]);
  });

  it("hides a block still streaming in, and half a tag", () => {
    expect(stripChoices("Words.\n<laisee-choices>\n1. I r").text.trim()).toBe("Words.");
    expect(stripChoices("Words.\n<laisee-ch").text.trim()).toBe("Words.");
    expect(stripChoices("Words.\n<laisee-choices>\n1. I run\n</laisee-cho").choices).toEqual(["I run"]);
  });

  it("is hidden from the visible reply and from splitReply's text, with thoughts either side", () => {
    const thought = "<laisee-inner>\nmood: Calm\nthoughts: Fine.\n</laisee-inner>";
    for (const raw of [`Hi.\n\n${thought}\n\n${block}`, `Hi.\n\n${block}\n\n${thought}`]) {
      const s = splitReply(raw);
      expect(s.text).toBe("Hi.");
      expect(s.thought?.text).toBe("Fine.");
      expect(s.choices).toHaveLength(3);
    }
    expect(visibleText(`Hi.\n${block}`)).toBe("Hi.");
  });

  it("survives a thought being added, and a Continue takes only the new options", () => {
    const raw = `Hi.\n\n${block}`;
    const added = withThought(raw, { who: "", mood: "Calm", text: "Fine." });
    expect(splitReply(added).choices).toHaveLength(3);
    expect(splitReply(added).thought?.text).toBe("Fine.");
    const joined = `Hi. More.\n\n${formatChoices(["I wave."])}`;
    expect(splitReply(continuedReply(raw, joined)).choices).toEqual(["I wave."]);
    expect(splitReply(continuedReply(raw, "Hi. More.")).choices).toBeUndefined();
  });

  it("puts options on a reply, replacing old ones", () => {
    const out = withChoices(`Hi.\n\n${block}`, ["I sit."]);
    expect(stripChoices(out).choices).toEqual(["I sit."]);
    expect(out.match(/<laisee-choices>/g)).toHaveLength(1);
  });

  it("reads the fallback call's answer with or without tags", () => {
    expect(parseChoicesAnswer(block)).toHaveLength(3);
    expect(parseChoicesAnswer("1. I run\n2. I hide")).toEqual(["I run", "I hide"]);
    expect(parseChoicesAnswer("<think>hmm</think>\n" + block)).toHaveLength(3);
  });

  it("asks for the block last, after thoughts when they're on", () => {
    expect(choicesInstruction()).toContain("<laisee-choices>");
    expect(choicesInstruction({ afterThoughts: true })).toContain("after the inner thoughts block");
    const t = thoughtsInstruction({ narrator: false, moods: ["Calm"], choicesAfter: true });
    expect(t).not.toContain("Write nothing after the block.");
    expect(t).toContain("write only the <laisee-choices> block");
    expect(choicesTurns({ characterName: "Wren", playerName: "Ash", playerMessage: "Hi", reply: "Hello" })[1]!.content).toContain("Wren: Hello");
  });

  it("asks for spoken words in options to be quoted, in both prompts", () => {
    expect(choicesInstruction()).toContain(CHOICES_QUOTE_RULE);
    expect(choicesTurns({ characterName: "Wren", playerName: "Ash", playerMessage: "Hi", reply: "Hello" })[0]!.content).toContain(CHOICES_QUOTE_RULE);
  });

  it("shows options without Markdown marks", () => {
    expect(choiceLabel("*I draw my sword*")).toBe("I draw my sword");
    expect(choiceLabel('"**Run!**"')).toBe('"Run!"');
  });
});
