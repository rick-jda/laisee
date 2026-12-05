import type { Character, CharacterForm } from "./cards/types";
import { formById, formDisplayName, formPronouns } from "./forms";
import { NPC_TARGET, ownName, sourceBasis } from "./npcLink";
import { shortenAtSentence, tidySummary } from "./persona";
import type { ChatTurn } from "./types";

/**
 * Side Character Mode: a short version of a character, written on their own
 * card, sent when they're a side character in a story rather than the main
 * one. The model writes it from the full card (the same brief as a linked NPC
 * card), and the player can then edit it. Each Form can have its own.
 *
 * The side version remembers which version of the card it was written from,
 * so the editor can say when the full description has changed since. It is
 * never rewritten on its own, because the player may have edited it by hand.
 */

/** Longest a side version should be, in characters: the same as a linked NPC card. */
export const SIDE_TARGET = NPC_TARGET;
/** Shortest target, so a short card still gets a usable side version. */
export const SIDE_MIN_TARGET = 250;
/** A side version aims for this share of the card's own length. */
export const SIDE_SHARE = 0.4;

/**
 * How long this card's side version should be: about 40% of what it's
 * written from, between SIDE_MIN_TARGET and SIDE_TARGET. A fixed target made
 * the model pad short cards out to it, so the side version came out longer
 * than the description.
 */
export function sideTarget(src: SideSource): number {
  const length = [src.description, src.personality, src.appearance ?? ""].reduce((n, t) => n + t.trim().length, 0);
  return Math.max(SIDE_MIN_TARGET, Math.min(SIDE_TARGET, Math.round((length * SIDE_SHARE) / 10) * 10));
}

/** Shown under the Side Character Mode field. */
export const SIDE_HINT =
  "Write it with the button first, then edit it if needed: the model keeps it shorter and simpler than a cut-down copy of the description.";

/** What a side version is written from: the card, or the card in one of its Forms. */
export interface SideSource {
  name: string;
  description: string;
  personality: string;
  /** Only for a Form. */
  formName?: string;
  shownAs?: string;
  pronouns?: string;
  appearance?: string;
}

/** The card, or the card dressed in a Form, as a side version is written from it. */
export function sideSource(c: Character, formId?: string): SideSource {
  const f = formById(c, formId);
  const base: SideSource = { name: c.name, description: c.description, personality: c.personality };
  if (!f) return base;
  const shown = formDisplayName(c, f.id);
  return {
    ...base,
    personality: f.personality?.trim() ? f.personality : c.personality,
    formName: f.name.trim(),
    ...(shown.trim() && shown.trim() !== c.name.trim() ? { shownAs: shown.trim() } : {}),
    ...(formPronouns(c, f.id) ? { pronouns: formPronouns(c, f.id) } : {}),
    ...(f.appearance?.trim() ? { appearance: f.appearance.trim() } : {}),
  };
}

/** Fingerprint of what a side version is written from. */
export function sideBasisOf(src: SideSource): string {
  const extra = [src.formName, src.shownAs, src.pronouns, src.appearance].map((x) => x ?? "").join("\u0001");
  return sourceBasis({ name: src.name, description: src.description, personality: `${src.personality}\u0002${extra}` });
}

/** The side text that's in use for the card or one of its Forms; a Form with none uses the card's. */
export function sideText(c: Pick<Character, "side" | "forms">, formId?: string): string {
  const f = formById(c, formId);
  return (f?.side?.trim() || c.side?.trim()) ?? "";
}

/** Whether the side version (the card's, or a Form's own) was written from an older version of the card. */
export function sideIsStale(c: Character, formId?: string): boolean {
  const holder: Pick<Character, "side" | "sideBasis"> | CharacterForm | null = formId ? formById(c, formId) : c;
  if (!holder?.side?.trim() || !holder.sideBasis) return false;
  return holder.sideBasis !== sideBasisOf(sideSource(c, formId));
}

/** The prompt that asks the model for a side version of the card (or of one of its Forms). */
export function sideTurns(src: SideSource, target = sideTarget(src)): ChatTurn[] {
  const system = [
    "You write the side-character version of a roleplay character card: a short card the storyteller uses when this character is a side character in a story, not the main one.",
    "It is sent when the character comes up, so keep what the storyteller needs to portray them well:",
    "who they are, how they look, their personality, how they talk, and what they want.",
    "Leave out the scenario, greetings, example dialogue and anything about the player.",
    src.formName ? `Describe the character as they are in their "${src.formName}" form.` : "",
    `It must be much shorter than the card: at most ${target} characters, a few sentences. Keep only what matters most, and never add detail or pad it to reach a length.`,
    "Write it in third person, present tense, as plain prose, with no heading, no list and no preamble.",
    "Call the character by name. {{char}} in the card means this character. Only use facts from the card.",
  ]
    .filter(Boolean)
    .join(" ");
  const parts = [
    `Name: ${src.name}`,
    `Description:\n${src.description.trim()}`,
    src.personality.trim() ? `Personality:\n${src.personality.trim()}` : "",
    src.formName ? `Form: ${src.formName}` : "",
    src.shownAs ? `Known in this form as: ${src.shownAs}` : "",
    src.pronouns ? `Pronouns in this form: ${src.pronouns}` : "",
    src.appearance ? `Appearance in this form:\n${src.appearance}` : "",
  ].filter(Boolean);
  return [
    { role: "system", content: system },
    { role: "user", content: parts.join("\n\n") },
  ];
}

const named = (src: SideSource, text: string) => ownName({ kind: "character", id: "", name: src.name, description: "" }, text);

/** Tidies the model's side version: no fences or heading, {{char}} written out, cut at a sentence if it ran well over. */
export function cleanSide(text: string, src: SideSource, target = sideTarget(src)): string {
  return tidySummary(named(src, text), src.name, target).text;
}

/** A side version with no model: the description (and personality) cut at a sentence. */
export function cutSide(src: SideSource, target = sideTarget(src)): string {
  const full = named(src, [src.description.trim(), src.personality.trim() ? `Personality: ${src.personality.trim()}` : ""].filter(Boolean).join("\n\n"));
  return shortenAtSentence(full, target);
}
