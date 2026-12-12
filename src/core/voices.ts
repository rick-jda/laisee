/**
 * The three-voice split for tête-à-tête mode: quoted spans are the lover's
 * dialogue, the prose around them is the narrator's. The quote convention is
 * what the mode's prompt section teaches the model, and a parser that knows
 * only this convention stays honest when small models ignore everything else.
 *
 * Segments come back in the order they appear so the stage can fill the LOVER
 * and NARRATOR boxes in sequence. Input is expected pre-cleaned: the thoughts
 * block, expression tag and choices block are already stripped by
 * core/thoughts' splitReply before this runs.
 */

import { splitReply, type Thought } from "./thoughts";

export type Voice = "lover" | "narrator";

export interface VoiceSegment {
  voice: Voice;
  text: string;
}

/**
 * Splits reply prose into voice segments. Double quotes — straight or curly —
 * open and close dialogue; single quotes and apostrophes stay narration, so
 * "don't" never flips a segment. A quote left open at the end of the text (a
 * stream cut mid-sentence) reads as the lover's until it closes. Pairing is
 * strictly left-to-right: nested quotation is not tracked, which is the flat
 * convention the mode's prompt teaches.
 */
export function splitVoices(text: string): VoiceSegment[] {
  const out: VoiceSegment[] = [];
  let start = 0;
  let voice: Voice = "narrator";
  let inQuote = false;
  const push = (from: number, to: number) => {
    const slice = text.slice(from, to).trim();
    if (slice) out.push({ voice, text: slice });
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (!inQuote && (ch === '"' || ch === "“")) {
      push(start, i); // the narration up to the quote
      start = i;
      voice = "lover";
      inQuote = true;
    } else if (inQuote && (ch === '"' || ch === "”")) {
      push(start, i + 1); // the dialogue, quotes included
      start = i + 1;
      voice = "narrator";
      inQuote = false;
    }
  }
  push(start, text.length);
  return out;
}

/** What the tête-à-tête stage shows for one reply: the lover's lines, the narration, and the thought. */
export interface StageText {
  lover: VoiceSegment[];
  narrator: VoiceSegment[];
  thought: Thought | null;
}

/**
 * Splits a reply's stored text (thoughts block and tags still in it, as
 * rawMessageText gives it) into what the stage shows. Pass the raw text: the
 * thought is read from the block here, so already-cleaned text has none.
 */
export function stageText(raw: string): StageText {
  const parsed = splitReply(raw);
  const segs = splitVoices(parsed.text);
  return {
    lover: segs.filter((s) => s.voice === "lover"),
    narrator: segs.filter((s) => s.voice === "narrator"),
    thought: parsed.thought,
  };
}
