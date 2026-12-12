import { describe, expect, it } from "vitest";
import { splitVoices, stageText } from "./voices";
import { visibleText } from "./thoughts";

describe("splitVoices", () => {
  it("returns prose as one narrator segment", () => {
    expect(splitVoices("The room goes quiet. Only the lamp keeps talking.")).toEqual([
      { voice: "narrator", text: "The room goes quiet. Only the lamp keeps talking." },
    ]);
  });

  it("returns a quoted line as one lover segment, quotes included", () => {
    expect(splitVoices('"Ah, you’re so beautiful…"')).toEqual([
      { voice: "lover", text: '"Ah, you’re so beautiful…"' },
    ]);
  });

  it("fills the boxes in sequence when dialogue sits inside narration", () => {
    // The mode's example exchange: narration, quoted line, narration again.
    const segs = splitVoices('His hand slides down. "You like this, don\'t you?" He smiles.');
    expect(segs).toEqual([
      { voice: "narrator", text: "His hand slides down." },
      { voice: "lover", text: '"You like this, don\'t you?"' },
      { voice: "narrator", text: "He smiles." },
    ]);
  });

  it("pairs curly quotes and keeps apostrophes as narration", () => {
    const segs = splitVoices("“You’re beautiful…” “Yes?”");
    expect(segs.map((s) => s.voice)).toEqual(["lover", "lover"]);
    // A single-quoted line is not dialogue: the mode teaches double quotes.
    expect(splitVoices("'like this,' she said.")).toEqual([{ voice: "narrator", text: "'like this,' she said." }]);
  });

  it("reads a quote left open at the end as the lover's, to the last word", () => {
    // A stream cut mid-sentence: everything from the open quote on is dialogue.
    const segs = splitVoices('He whispers, "you are so');
    expect(segs).toEqual([
      { voice: "narrator", text: "He whispers," },
      { voice: "lover", text: '"you are so' },
    ]);
  });

  it("reads an unmatched quote as the start of dialogue — the stream-cut contract", () => {
    // Pairing is left-to-right and deterministic: a quote that never closes
    // opens dialogue at that point, even when it was really a stray mark. The
    // alternative (waiting for a close before trusting an open) would lose the
    // cut-in-the-middle case above, which is the common one.
    expect(splitVoices('A stray " mark.')).toEqual([
      { voice: "narrator", text: "A stray" },
      { voice: "lover", text: '" mark.' },
    ]);
  });

  it("splits adjacent quotes into two lover segments with nothing between", () => {
    expect(splitVoices('"A""B"')).toEqual([
      { voice: "lover", text: '"A"' },
      { voice: "lover", text: '"B"' },
    ]);
    expect(splitVoices('"A" "B"')).toEqual([
      { voice: "lover", text: '"A"' },
      { voice: "lover", text: '"B"' },
    ]);
  });

  it("keeps a multi-line dialogue as one segment", () => {
    const segs = splitVoices('"line one\nline two," she says.');
    expect(segs).toEqual([
      { voice: "lover", text: '"line one\nline two,"' },
      { voice: "narrator", text: "she says." },
    ]);
  });

  it("drops whitespace-only fragments and returns nothing for nothing", () => {
    expect(splitVoices("")).toEqual([]);
    expect(splitVoices("   \n  ")).toEqual([]);
  });
});

describe("stageText", () => {
  const raw = 'He smiles. "You came."\n<laisee-inner>\nwho: Ash\nmood: shy\nthoughts: She came back.\n</laisee-inner>';

  it("reads the thought from the raw reply and splits the rest into the two voices", () => {
    const s = stageText(raw);
    expect(s.lover).toEqual([{ voice: "lover", text: '"You came."' }]);
    expect(s.narrator).toEqual([{ voice: "narrator", text: "He smiles." }]);
    expect(s.thought?.text).toBe("She came back.");
    expect(s.thought?.who).toBe("Ash");
  });

  it("finds no thought in text that was already cleaned, so the stage must get the raw text", () => {
    expect(stageText(visibleText(raw)).thought).toBeNull();
  });
});
