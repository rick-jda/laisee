/**
 * Beat tags: the staging decisions that ride on the lover-side output in
 * tête-à-tête mode (the design spec's beat layer). One block per reply,
 * written at the end of it, carrying the staging keys the stage understands.
 * The block is stripped by core/thoughts' splitReply beside the choices
 * block, so it never reaches a rendered box, a log line or a prompt echo,
 * and it keeps the choices contract exactly: robust to a half-written tag
 * mid-stream, never throws on garbage, a missing block stages nothing.
 *
 * Expressions are not a beat key — the face-tag convention (<laisee-face>)
 * already carries them and the sprite pipeline reads it. Beats carry what
 * the face tags can't: the Form a staged state moves to, the room's light,
 * the shot the scene cuts in as, and the pace it moves at.
 *
 * The heuristic fallback is by construction: mood-driven sprite selection
 * and the location's own lighting keep working with no block at all, so a
 * reply that ignores the convention degrades to neutral presentation and
 * never breaks the scene.
 */

import { tidyLighting, type Lighting } from "./lighting";

/** The block tag, in the laisee-* family beside laisee-choices and laisee-face. */
export const BEATS_TAG = "laisee-beats";

/** The staging keys a block may carry; anything else in a block is ignored. */
export const BEAT_KEYS = ["form", "light", "shot", "pace"] as const;
export type BeatKey = (typeof BEAT_KEYS)[number];

export interface Beats {
  form?: string;
  light?: string;
  shot?: string;
  pace?: string;
}

/** The longest value kept, in characters: a beat is a word or two, not a paragraph. */
const MAX_VALUE = 40;

const BLOCK_RE = new RegExp(`<${BEATS_TAG}>([\\s\\S]*?)(?:</${BEATS_TAG}>|$)`, "gi");
/** A closing tag with no opening one, which some models write on its own. */
const STRAY_CLOSE_RE = new RegExp(`</${BEATS_TAG}>`, "gi");

/** The optional-character prefix of a tag, so a half-written one is held back mid-stream. */
function prefixPattern(word: string): string {
  return [...word].reduceRight((acc, ch) => `(?:${ch.replace(/[-]/g, "\\-")}${acc})?`, "");
}

/**
 * Takes the beats block out of a stored or streaming reply. With more than
 * one block (a Continue that brought its own), the last one counts. `beats`
 * is null when the reply carries no block at all.
 */
export function stripBeats(raw: string): { text: string; beats: Beats | null } {
  let beats: Beats | null = null;
  const text = raw
    .replace(BLOCK_RE, (_, body: string) => {
      beats = parseBeats(body);
      return "";
    })
    .replace(STRAY_CLOSE_RE, "")
    // Half a tag at the end while it streams in: "<laisee-be".
    .replace(new RegExp(`<\\/?${prefixPattern(BEATS_TAG)}$`, "i"), "");
  return { text, beats };
}

/** Reads the inside of a beats block: "key: value" per line, tolerant of junk. */
export function parseBeats(body: string): Beats | null {
  const beats: Beats = {};
  for (const line of body.split("\n")) {
    const clean = line
      // A half-written closing tag while it streams in.
      .replace(/<\/?[\w-]*$/, "")
      // List markers and numbering are the model's habits, not the staging's.
      .replace(/^\s*(?:[-*•]|\(?\d{1,2}[.):])\s*/, "")
      .trim();
    if (!clean) continue;
    const at = clean.indexOf(":");
    if (at <= 0) continue;
    const key = clean.slice(0, at).trim().toLowerCase().replace(/[\s_-]/g, "");
    if (!(BEAT_KEYS as readonly string[]).includes(key)) continue;
    const value = clean.slice(at + 1).trim().replace(/^[-*•]\s*/, "");
    // A value longer than a beat is the model running on: dropped, not truncated.
    if (!value || value.length > MAX_VALUE) continue;
    beats[key as BeatKey] = value;
  }
  return Object.keys(beats).length ? beats : null;
}

/**
 * The light presets a beat may name, in the Lighting the relight pipeline
 * speaks (brightness and warmth, -100..100). A beat naming anything else is
 * ignored and the location's own lighting stands — the neutral fallback.
 */
export const LIGHT_PRESETS: Record<string, Lighting> = {
  candle: { brightness: -30, warmth: 45 },
  firelight: { brightness: -15, warmth: 55 },
  "warm-dim": { brightness: -20, warmth: 25 },
  moon: { brightness: -30, warmth: -25 },
  cold: { brightness: -5, warmth: -35 },
  bright: { brightness: 20, warmth: -5 },
};

/** The Lighting a beat's light value names, or null to leave the room's own light standing. */
export function beatLight(name: string | undefined): Lighting | null {
  const hit = LIGHT_PRESETS[(name ?? "").trim().toLowerCase()];
  return hit ? tidyLighting(hit) : null;
}