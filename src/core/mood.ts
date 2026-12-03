import type { Character, NarrativeCard } from "./cards/types";
import { matchesKeywords } from "./keywords";
import { isNarrator } from "./narrator";

/**
 * Tone and mood: two player overrides that each add one line to the system
 * prompt. Empty means Auto, which adds nothing and leaves it to the model.
 */

/** Tone presets, each with the words that finish "The current scene is …". */
export const TONE_PRESETS: { label: string; phrase: string }[] = [
  { label: "Serious", phrase: "tense and serious" },
  { label: "Lighthearted", phrase: "lighthearted and playful" },
  { label: "Comedic", phrase: "comedic and a little absurd" },
  { label: "Romantic", phrase: "romantic and tender" },
  { label: "Dark", phrase: "dark and grim" },
  { label: "Mysterious", phrase: "mysterious and eerie" },
  { label: "Action", phrase: "fast-paced and full of action" },
  { label: "Melancholy", phrase: "quiet and melancholy" },
  { label: "Cozy", phrase: "warm and cozy" },
];

/** True when the tone is one of the presets rather than a write-in. */
export function isTonePreset(tone: string): boolean {
  return TONE_PRESETS.some((p) => p.label.toLowerCase() === tone.trim().toLowerCase());
}

/** The system prompt line for a tone, or "" for Auto. */
export function toneLine(tone: string): string {
  const t = tone.trim();
  if (!t) return "";
  const preset = TONE_PRESETS.find((p) => p.label.toLowerCase() === t.toLowerCase());
  return `The current scene is ${preset ? preset.phrase : stripEnd(t)}.`;
}

/**
 * The moods offered for every character until cards carry their own list.
 * Mood-driven expression icons will map each of these to an image, so the
 * switcher and the icons always read from the same list.
 */
export const DEFAULT_MOODS = [
  "Happy",
  "Sad",
  "Angry",
  "Excited",
  "Scared",
  "Nervous",
  "Calm",
  "Flirty",
  "Annoyed",
  "Embarrassed",
  "Confused",
  "Tired",
];

/** The one mood list for a character, shared by the mood switcher and (later) expression icons. */
export function moodsFor(_target: MoodTarget): string[] {
  return DEFAULT_MOODS;
}

/** True when the mood is one of the character's listed moods rather than a write-in. */
export function isListedMood(target: MoodTarget, mood: string): boolean {
  return moodsFor(target).some((m) => m.toLowerCase() === mood.trim().toLowerCase());
}

/** The system prompt line for a character's mood, or "" for Auto. */
export function moodLine(name: string, mood: string): string {
  const m = stripEnd(mood.trim());
  if (!m) return "";
  // Listed moods read naturally in lower case; write-ins stay as typed.
  const word = DEFAULT_MOODS.some((d) => d.toLowerCase() === m.toLowerCase()) ? m.toLowerCase() : m;
  return `${name} is currently ${word}.`;
}

/** Moods the player has set in a story, keyed by character or NPC card id. */
export type MoodMap = Record<string, string>;

/** Reads a stored mood map, ignoring anything malformed. */
export function parseMoods(json: string | null | undefined): MoodMap {
  try {
    const v: unknown = JSON.parse(json || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter(([, m]) => typeof m === "string" && m.trim())) as MoodMap;
  } catch {
    return {};
  }
}

/** Someone whose mood can be set: the story's character or an NPC card attached to it. */
export interface MoodTarget {
  id: string;
  name: string;
  kind: "character" | "npc" | "persona";
}

/**
 * Everyone in the story who can have a mood. The Narrator isn't a character
 * in the scene, so in a Narrator story only the NPCs it plays are listed.
 */
export function moodTargets(character: Character | null, cards: NarrativeCard[]): MoodTarget[] {
  const out: MoodTarget[] = [];
  if (character && !isNarrator(character.id)) out.push({ id: character.id, name: character.name, kind: "character" });
  for (const c of cards) if (c.type === "npc" && c.activation !== "off" && c.title.trim()) out.push({ id: c.id, name: c.title.trim(), kind: "npc" });
  return out;
}

/**
 * The character the player talked to last, so the menu starts there. In a
 * story with its own character that is the character; in a Narrator story it
 * is the NPC named most recently in the chat.
 */
export function lastTalkedTo(targets: MoodTarget[], cards: NarrativeCard[], history: { content: string }[]): MoodTarget | null {
  const main = targets.find((t) => t.kind === "character");
  if (main) return main;
  const npcs = targets.filter((t) => t.kind === "npc");
  for (let i = history.length - 1; i >= 0; i--) {
    const text = history[i]!.content;
    const hit = npcs.find((t) => matchesKeywords(text, [t.name, ...(cards.find((c) => c.id === t.id)?.keywords ?? [])]));
    if (hit) return hit;
  }
  return npcs[0] ?? null;
}

function stripEnd(s: string): string {
  return s.replace(/[\s.!]+$/u, "");
}
