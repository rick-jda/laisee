import { describe, expect, it } from "vitest";
import { boxesAt, splitVoices, stageText } from "./voices";

const names = { lover: ["Wren"], user: ["Ash"], others: ["Tamsin Hale"] };
const voices = (t: string, n = names) => splitVoices(t, n).map((s) => [s.voice, s.text, s.speaker].filter(Boolean));

describe("splitVoices: quotes in order", () => {
  it("returns prose as one narrator segment", () => {
    expect(splitVoices("The room goes quiet. Only the lamp keeps talking.")).toEqual([
      { voice: "narrator", text: "The room goes quiet. Only the lamp keeps talking." },
    ]);
  });

  it("keeps the written order: lover, narration, lover", () => {
    expect(voices('"Ah, you\'re so beautiful…" His hand slides down your back. "You like this, don\'t you?"')).toEqual([
      ["lover", '"Ah, you\'re so beautiful…"'],
      ["narrator", "His hand slides down your back."],
      ["lover", '"You like this, don\'t you?"'],
    ]);
  });

  it("pairs curly quotes and keeps apostrophes and single quotes as narration", () => {
    expect(splitVoices("“You’re beautiful…” “Yes?”").map((s) => s.voice)).toEqual(["lover", "lover"]);
    expect(splitVoices("'like this,' she said.")).toEqual([{ voice: "narrator", text: "'like this,' she said." }]);
  });

  it("reads a quote left open at the end as speech, mid-stream", () => {
    expect(voices('He whispers, "you are so')).toEqual([
      ["narrator", "He whispers,"],
      ["lover", '"you are so'],
    ]);
  });

  it("never lets an unclosed quote run past its paragraph", () => {
    expect(voices('He smiles. "Come here.\n\nHe wraps his coat around you and the fire crackles.')).toEqual([
      ["narrator", "He smiles."],
      ["lover", '"Come here.'],
      ["narrator", "He wraps his coat around you and the fire crackles."],
    ]);
  });

  it("carries a speech across paragraphs when the next one opens with a quote", () => {
    expect(voices('Tamsin Hale sighs. "I waited so long.\n\n"Every night I thought of it." She looks away.')).toEqual([
      ["narrator", "Tamsin Hale sighs."],
      ["other", '"I waited so long.', "Tamsin Hale"],
      ["other", '"Every night I thought of it."', "Tamsin Hale"],
      ["narrator", "She looks away."],
    ]);
  });

  it("never throws on garbage", () => {
    for (const t of ["", '"', "“”", "**:", ":\n\n:", "*", '""""', "Wren:", "\n\n\n"]) expect(() => splitVoices(t, names)).not.toThrow();
  });
});

describe("splitVoices: who is speaking", () => {
  it("routes the player's words to the user, not the lover", () => {
    expect(voices('You nod and whisper, "Green. It swung." He laughs against your neck. "I wasn\'t planning to stop."')).toEqual([
      ["narrator", "You nod and whisper,"],
      ["user", '"Green. It swung."'],
      ["narrator", "He laughs against your neck."],
      ["lover", '"I wasn\'t planning to stop."'],
    ]);
    expect(voices('"Stay," Ash says.')[0]).toEqual(["user", '"Stay,"']);
  });

  it("gives a side character's line to them, by the tag after it", () => {
    expect(voices('Boots on the steps. "Wren? You up there?" Tamsin Hale calls. Wren lowers her voice. "Not a word."')).toEqual([
      ["narrator", "Boots on the steps."],
      ["other", '"Wren? You up there?"', "Tamsin Hale"],
      ["narrator", "Tamsin Hale calls. Wren lowers her voice."],
      ["lover", '"Not a word."'],
    ]);
  });

  it("matches first names", () => {
    expect(voices('"Wait!" Tamsin cries.')[0]).toEqual(["other", '"Wait!"', "Tamsin Hale"]);
  });

  it("keeps a broken-up line with its speaker", () => {
    expect(voices('"Stay," Tamsin said, softly, "just for tonight."')).toEqual([
      ["other", '"Stay,"', "Tamsin Hale"],
      ["narrator", "Tamsin said, softly,"],
      ["other", '"just for tonight."', "Tamsin Hale"],
    ]);
  });

  it("reads a closed sentence's speaker from the sentence before, not the one after", () => {
    expect(voices('Wren goes still. "A second light." You lean in.')[1]).toEqual(["lover", '"A second light."']);
  });

  it("defaults an unattributed quote to the lover", () => {
    expect(voices('The rain stops. "Finally."')[1]).toEqual(["lover", '"Finally."']);
  });
});

describe("splitVoices: speaker labels", () => {
  it("uses the label and hides it", () => {
    expect(voices('Wren: "A second light." She glances at the stairs.\n\nTamsin Hale: "You up there?"\n\nBoots on the steps.')).toEqual([
      ["lover", '"A second light."'],
      ["narrator", "She glances at the stairs."],
      ["other", '"You up there?"', "Tamsin Hale"],
      ["narrator", "Boots on the steps."],
    ]);
  });

  it("wins over a misleading tag", () => {
    expect(voices('Wren: "Tamsin says hello," she says.')[0]).toEqual(["lover", '"Tamsin says hello,"']);
  });

  it("reads a labelled paragraph with no quotes as all speech", () => {
    expect(voices("Wren: Not a word of this to her.")).toEqual([["lover", "Not a word of this to her."]]);
  });

  it("reads bold labels, Narrator labels and unknown speakers", () => {
    expect(voices('**Wren:** "Hush."')).toEqual([["lover", '"Hush."']]);
    expect(voices("Narrator: The lamp gutters.")).toEqual([["narrator", "The lamp gutters."]]);
    expect(voices('Old Bram: "Storm\'s coming."')).toEqual([["other", '"Storm\'s coming."', "Old Bram"]]);
  });

  it("leaves a colon in plain prose alone", () => {
    expect(voices("One thing is certain: the light was green.")).toEqual([["narrator", "One thing is certain: the light was green."]]);
  });
});

describe("splitVoices: asterisk style", () => {
  it("reads asterisks as narration and the rest as speech", () => {
    expect(voices("*leans closer* Tell me what you want. *kisses your neck*")).toEqual([
      ["narrator", "*leans closer*"],
      ["lover", "Tell me what you want."],
      ["narrator", "*kisses your neck*"],
    ]);
  });
});

describe("stageText and boxesAt", () => {
  it("reads the thought from the raw reply and the segments from the rest", () => {
    const raw = 'Wren: "Hello."\n\n<laisee-inner>\nmood: wary\nthoughts: She is hiding something.\n</laisee-inner>';
    const st = stageText(raw, names);
    expect(st.segments).toEqual([{ voice: "lover", text: '"Hello."' }]);
    expect(st.thought?.text).toContain("hiding");
  });

  it("holds each box's newest segment up to the step", () => {
    const segs = splitVoices('"A." He moves. "B." "Hi," Tamsin says. You whisper, "C."', names);
    const at2 = boxesAt(segs, 2);
    expect(at2.lover?.text).toBe('"B."');
    expect(at2.narrator?.text).toBe("He moves.");
    const end = boxesAt(segs, segs.length - 1);
    expect(end.narrator?.text).toBe("Tamsin says. You whisper,");
    expect(end.user?.text).toBe('"C."');
  });
});
