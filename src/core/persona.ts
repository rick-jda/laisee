import type { ChatTurn } from "./types";

/**
 * How long a persona made from a character card should be. Everything about the
 * player's character is sent with every reply, so a short one leaves room in the
 * context window for the story, and gives the model less to speak for them with.
 */
export const PERSONA_TARGET = 600;

/** A character (main character or NPC) to turn into the player's persona. */
export interface PersonaSource {
  name: string;
  description: string;
  personality?: string;
}

/** {{char}} meant the card's character; once the player plays them, that's {{user}}. */
export const asUser = (text: string) => text.replace(/\{\{\s*char\s*\}\}/gi, "{{user}}");

/** Shortens text to at most max characters, at the end of a sentence where there is one. */
export function shortenAtSentence(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "), cut.lastIndexOf(".\n"));
  return end > max / 3 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : max).trimEnd()}…`;
}

/** The card's text as it would go into a persona with no summary. */
function plainText(src: PersonaSource): string {
  return asUser(src.description.trim());
}

/**
 * Whether the card needs the model to shorten it. A card whose description
 * already fits, and has no separate personality, is used as it is.
 */
export function needsSummary(src: PersonaSource, target = PERSONA_TARGET): boolean {
  return plainText(src).length > target || Boolean(src.personality?.trim());
}

/** The prompt that asks the model to shorten a character card into a persona. */
export function personaTurns(src: PersonaSource, target = PERSONA_TARGET): ChatTurn[] {
  const system = [
    "You turn a roleplay character card into a short persona: the description of the character the player will play.",
    "It is sent to the storyteller model with every reply, so keep only what the storyteller needs to portray the world around them:",
    "who they are, how they look, their background, and what they want.",
    "Leave out speech patterns, example dialogue, inner thoughts and how they react to things, because the player decides what their character says, thinks and does.",
    `Write it in third person, present tense, as plain prose of at most ${target} characters, with no heading, no list and no preamble.`,
    "Call the character by name. {{char}} in the card means this character. Only use facts from the card.",
  ].join(" ");
  const parts = [
    `Name: ${src.name}`,
    `Description:\n${src.description.trim()}`,
    src.personality?.trim() ? `Personality:\n${src.personality.trim()}` : "",
  ].filter(Boolean);
  return [
    { role: "system", content: system },
    { role: "user", content: parts.join("\n\n") },
  ];
}

export interface PersonaSummary {
  description: string;
  /** "model": the model summarized it. "cut": cut at a sentence (no model, or it failed). "none": it already fit. */
  how: "model" | "cut" | "none";
  /** True when text was dropped by cutting, rather than summarized. */
  cut: boolean;
}

/**
 * Tidies a model-written summary of a card: strips fences, a heading or a
 * "Name:" lead-in, and cuts at a sentence if it ran well over (saying so).
 * Shared by the persona and NPC summarizers.
 */
export function tidySummary(text: string, name: string, target: number): { text: string; cut: boolean } {
  let t = text
    .trim()
    .replace(/^```\w*\n?|```$/g, "")
    .trim();
  t = t.replace(/^(#+\s*)?(persona|description|summary|npc)\s*:?\s*\n/i, "").trim();
  const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (escaped) t = t.replace(new RegExp(`^(#+\\s*)?[*_]*${escaped}[*_]*\\s*:[*_]*[ \\t]*\\n?`, "i"), "").trim();
  // A small overrun is fine; a long one gets cut, and the caller says so.
  const short = shortenAtSentence(t, Math.round(target * 1.25));
  return { text: short, cut: short !== t };
}

/**
 * Tidies the model's persona summary (see tidySummary) and turns {{char}} into
 * {{user}}, since the player now plays the character.
 */
export function cleanPersona(text: string, name: string, target = PERSONA_TARGET): PersonaSummary {
  const tidy = tidySummary(asUser(text), name, target);
  return { description: tidy.text, how: "model", cut: tidy.cut };
}

/** The persona text with no model: the description as it is, cut at a sentence if it's too long. */
export function cutPersona(src: PersonaSource, target = PERSONA_TARGET): PersonaSummary {
  const full = plainText(src);
  const short = shortenAtSentence(full, target);
  const dropped = short !== full || Boolean(src.personality?.trim());
  return { description: short, how: dropped ? "cut" : "none", cut: dropped };
}
