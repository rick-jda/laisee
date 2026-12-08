import { describe, expect, it } from "vitest";
import {
  splitHalfOpen,
  actionText,
  cleanAlso,
  personaPortraitFor,
  expressionKeyword,
  expressionNameFromFile,
  findExpression,
  parseExpressions,
  portraitFor,
  stripFace,
  usableExpressions,
  withFace,
} from "./expressions";
import { NARRATOR_ID } from "./narrator";
import { historyForPrompt, splitReply, visibleText, withThought } from "./thoughts";

const mira = {
  id: "c1",
  avatar: "data:main",
  expressions: [
    { name: "Smug", image: "data:smug" },
    { name: "very angry", image: "data:angry" },
    { name: "smug", image: "data:second-smug" },
    { name: "", image: "data:nameless" },
    { name: "blank", image: "" },
  ],
};

describe("stripFace", () => {
  it("takes the tag out and returns the name", () => {
    expect(stripFace("<laisee-face>smug</laisee-face>\nYou're late.")).toEqual({ text: "You're late.", face: "smug" });
  });

  it("reads a tag the model forgot to close at the end of its line", () => {
    expect(stripFace("<laisee-face>smug\nYou're late.")).toEqual({ text: "You're late.", face: "smug" });
  });

  it("hides a tag that is still streaming in", () => {
    expect(stripFace("<laisee-fa").text).toBe("");
    expect(stripFace("<laisee-face>sm").text).toBe("");
    expect(stripFace("<laisee-face>smug</laisee-f").text).toBe("");
  });

  it("strips every tag but keeps the first name", () => {
    expect(stripFace("<laisee-face>smug</laisee-face>Hi. <laisee-face>sad</laisee-face>Bye.")).toEqual({ text: "Hi. Bye.", face: "smug" });
  });

  it("leaves text without a tag alone", () => {
    expect(stripFace("A <b>bold</b> move.")).toEqual({ text: "A <b>bold</b> move.", face: "" });
  });
});

describe("picking a portrait", () => {
  it("matches names without caring about case, spaces or punctuation", () => {
    expect(findExpression(mira, "SMUG.")?.image).toBe("data:smug");
    expect(findExpression(mira, "very_angry")?.image).toBe("data:angry");
  });

  it("uses the first of two expressions with the same name, and skips unnamed or empty ones", () => {
    expect(usableExpressions(mira).map((e) => e.image)).toEqual(["data:smug", "data:angry"]);
  });

  it("falls back to the main portrait for a missing or unknown expression", () => {
    expect(portraitFor(mira, "<laisee-face>smug</laisee-face>Hi")).toBe("data:smug");
    expect(portraitFor(mira, "<laisee-face>sleepy</laisee-face>Hi")).toBe("data:main");
    // A sprite-only keyword: its "also matches" words find the portrait.
    const withSprites = { ...mira, sprites: [{ name: "blushing", image: "data:sprite", also: ["smug"] }] };
    expect(portraitFor(withSprites, "<laisee-face>blushing</laisee-face>Hi")).toBe("data:smug");
    expect(portraitFor(mira, "Hi")).toBe("data:main");
    expect(portraitFor(mira, "<laisee-face>none</laisee-face>Hi")).toBe("data:main");
    expect(portraitFor({ ...mira, avatar: "" }, "Hi")).toBe("");
    expect(portraitFor({ id: "c2", avatar: "data:only" }, "<laisee-face>smug</laisee-face>Hi")).toBe("data:only");
  });

  it("gives the Narrator no expressions", () => {
    expect(usableExpressions({ ...mira, id: NARRATOR_ID })).toEqual([]);
  });
});

describe("keywords and moods", () => {
  const kit = {
    id: "c3",
    avatar: "data:main",
    expressions: [
      { name: "miserable", image: "data:miserable" },
      { name: "Angry", image: "data:angry" },
      { name: "very angry", image: "data:veryangry" },
    ],
  };

  it("lowercases keywords and joins their words", () => {
    expect(expressionKeyword("Very Angry!")).toBe("veryangry");
    expect(expressionKeyword("  Smug_face ")).toBe("smugface");
    expect(expressionKeyword("Être")).toBe("être");
  });

  it("picks the first keyword found in a mood, reading left to right", () => {
    expect(findExpression(kit, "Angry and miserable")?.image).toBe("data:angry");
    expect(findExpression(kit, "miserable, then angry")?.image).toBe("data:miserable");
    expect(findExpression(kit, "a bit ANGRY.")?.image).toBe("data:angry");
    expect(findExpression(kit, "calm")).toBeNull();
  });

  it("prefers a whole match, then the longest run of words", () => {
    expect(findExpression(kit, "Very angry")?.image).toBe("data:veryangry");
    expect(findExpression(kit, "very angry and miserable")?.image).toBe("data:veryangry");
    expect(findExpression(kit, "veryangry")?.image).toBe("data:veryangry");
  });

  it("matches \"also matches\" words, after real keywords", () => {
    const c = {
      id: "a",
      expressions: [
        { name: "happy", image: "data:happy", also: ["Amused", "glad"] },
        { name: "amusedsmirk", image: "data:smirk" },
        { name: "sad", image: "data:sad", also: ["happy"] },
      ],
    };
    expect(findExpression(c, "Amused")?.image).toBe("data:happy");
    expect(findExpression(c, "rather glad")?.image).toBe("data:happy");
    // A real keyword beats another picture's "also matches" word.
    expect(findExpression(c, "happy")?.image).toBe("data:happy");
    expect(findExpression(c, "amused smirk")?.image).toBe("data:smirk");
  });

  it("falls back to a word of the same mood family, never another family", () => {
    const c = {
      id: "f",
      expressions: [
        { name: "happy", image: "data:happy" },
        { name: "slightlyhappy", image: "data:slightlyhappy" },
        { name: "sad", image: "data:sad" },
      ],
    };
    expect(findExpression(c, "Amused")?.image).toBe("data:happy");
    expect(findExpression(c, "slightly amused")?.image).toBe("data:slightlyhappy");
    expect(findExpression(c, "Shocked, grinning")?.image).toBe("data:happy");
    expect(findExpression(c, "tearful")?.image).toBe("data:sad");
    expect(findExpression(c, "Furious")).toBeNull();
    expect(findExpression(c, "sits down")).toBeNull();
    // An exact keyword anywhere in the mood beats a family match earlier in it.
    expect(findExpression(c, "amused, sad")?.image).toBe("data:sad");
  });

  it("cleans \"also matches\" text into keywords", () => {
    expect(cleanAlso("Amused, glad ,, Very Glad; happy", "happy")).toEqual(["amused", "glad", "veryglad"]);
    expect(cleanAlso(["a", "A", ""])).toEqual(["a"]);
  });

  it("tells adjectives apart and never joins words across phrases", () => {
    const moods = {
      id: "m",
      expressions: [
        { name: "slightlyangry", image: "data:slightly" },
        { name: "veryangry", image: "data:very" },
        { name: "angry", image: "data:angry" },
      ],
    };
    const pick = (mood: string) => findExpression(moods, mood)?.image;
    expect(pick("Shocked, slightly angry")).toBe("data:slightly");
    expect(pick("SLIGHTLY-ANGRY")).toBe("data:slightly");
    expect(pick("Very angry")).toBe("data:very");
    expect(pick("a little angry")).toBe("data:angry");
    expect(pick("Calm. Very, angry")).toBe("data:angry");
    expect(pick("very; angry")).toBe("data:angry");
    // No keyword, but "furious" is in the angry family.
    expect(pick("Furious, very")).toBe("data:angry");
    // Each *action* is its own phrase: emphasis on "very" doesn't join a later action.
    expect(pick(actionText("I'm *very* tired. *angry glare*"))).toBe("data:angry");
    expect(pick(actionText("*frowns, slightly angry*"))).toBe("data:slightly");
  });

  it("lets the player's mood win over the reply's tag, and falls back when it matches nothing", () => {
    const raw = "<laisee-face>miserable</laisee-face>Hi";
    expect(portraitFor(kit, raw, "Angry and miserable")).toBe("data:angry");
    expect(portraitFor(kit, raw, "Sleepy")).toBe("data:miserable");
    expect(portraitFor(kit, raw)).toBe("data:miserable");
    expect(portraitFor(kit, "<laisee-face>angry and sad</laisee-face>Hi")).toBe("data:angry");
  });

  it("tells the model the tidy keywords", () => {
    expect(usableExpressions(kit).map((e) => e.name)).toEqual(["miserable", "angry", "veryangry"]);
  });
});

describe("expression helpers", () => {
  it("names an expression after its file, dropping the character's name", () => {
    expect(expressionNameFromFile("angry.png")).toBe("angry");
    expect(expressionNameFromFile("Mira_Blushing-Hard.webp", "Mira")).toBe("blushinghard");
    expect(expressionNameFromFile("Mira.png", "Mira")).toBe("mira");
  });

  it("reads stored lists and ignores junk", () => {
    expect(parseExpressions('[{"name":"smug","image":"data:x"},{"name":3},null]')).toEqual([{ name: "smug", image: "data:x" }]);
    expect(parseExpressions("not json")).toEqual([]);
    expect(parseExpressions('{"name":"smug"}')).toEqual([]);
  });

  it("keeps the expression when thoughts or edits rewrite a reply", () => {
    const raw = "<laisee-face>smug</laisee-face>\nYou're late.";
    const t = { who: "", mood: "Calm", text: "He looks tired." };
    const withT = withThought(raw, t);
    expect(splitReply(withT)).toEqual({ text: "You're late.", thought: t, face: "smug" });
    expect(splitReply(withFace("You're early.", "sad")).face).toBe("sad");
    expect(visibleText(withT)).toBe("You're late.");
  });

  it("keeps tags in the prompt history only when asked", () => {
    const history = [
      { role: "assistant", content: "<laisee-face>smug</laisee-face>\nHi." },
      { role: "user", content: "Hello." },
    ];
    expect(historyForPrompt(history, false)[0]!.content).toBe("Hi.");
    expect(historyForPrompt(history, false, true)[0]!.content).toBe("<laisee-face>smug</laisee-face>\nHi.");
  });
});

describe("persona portraits", () => {
  const img = (n: string) => `data:image/png;base64,${n}`;
  const persona = { id: "p1", avatar: img("main"), expressions: [{ name: "grin", image: img("grin") }, { name: "angry", image: img("angry") }] };

  it("reads the actions written in asterisks or underscores", () => {
    expect(actionText("*grins* Fine. _sighs heavily_ But *not* today.")).toBe("grins, sighs heavily, not");
    expect(actionText("2 * 3 * 4 and snake_case_name")).toBe("");
  });

  it("reads a half-open action up to the nearest phrase break", () => {
    expect(actionText("*angry")).toBe("angry");
    expect(actionText("angry*")).toBe("angry");
    expect(actionText("Fine. *very angry, I'll come")).toBe("very angry");
    expect(actionText("I'll come, very angry* he says")).toBe("very angry");
    // Within one phrase only: the next sentence is not part of the action.
    expect(actionText("*grins. I'm not angry")).toBe("grins");
    // Closed actions still pair first, and keep their order with half-open ones.
    expect(actionText("sighs* Fine. *grins* and *very angry")).toBe("sighs, grins, very angry");
    // Spaced asterisks and emphasis-style doubles are not actions.
    expect(actionText("2 * 3 * 4")).toBe("");
    expect(actionText("2 *3 and 4* 5")).toBe("3 and 4");
  });

  it("picks an expression from a half-open action", () => {
    expect(personaPortraitFor(persona, "*angry Get out.")).toBe(img("angry"));
    expect(personaPortraitFor(persona, "Get out, angry*")).toBe(img("angry"));
    expect(personaPortraitFor(persona, "*sighs. I'm angry")).toBe(img("main"));
  });

  it("reads the Author's note's actions after the message's own", () => {
    expect(personaPortraitFor(persona, "Get out.", "", "*angry* tonight")).toBe(img("angry"));
    expect(personaPortraitFor(persona, "Get out.", "", "Keep it short.")).toBe(img("main"));
    // The message's own action wins.
    expect(personaPortraitFor(persona, "*grin* Get out.", "", "*angry*")).toBe(img("grin"));
  });

  it("picks the mood first, then a keyword in an action, then the main portrait", () => {
    expect(personaPortraitFor(persona, "*grin* hello", "Angry and tired")).toBe(img("angry"));
    expect(personaPortraitFor(persona, "*a slow grin* hello")).toBe(img("grin"));
    // A keyword outside an action doesn't count: "I'm not angry" is talk, not a face.
    expect(personaPortraitFor(persona, "I'm not angry.")).toBe(img("main"));
    expect(personaPortraitFor({ id: "p2" }, "*grin*")).toBe("");
  });
});

describe("splitHalfOpen", () => {
  const show = (t: string) => splitHalfOpen(t).map((r) => (r.action ? `[${r.text}]` : r.text)).join("");
  it("marks a lone leading asterisk up to the phrase break", () => {
    expect(show('*shakes head. "No."')).toBe('[shakes head]. "No."');
  });
  it("marks a lone trailing asterisk back to the phrase break", () => {
    expect(show("Fine, very angry* now")).toBe("Fine, [very angry] now");
  });
  it("leaves plain text and arithmetic alone", () => {
    expect(show('I shook my head. "No."')).toBe('I shook my head. "No."');
    expect(show("2 * 3 is six")).toBe("2 * 3 is six");
  });
});
