import type { Character, NarrativeCard, Persona } from "./cards/types";
import { npcKeywords, ownName } from "./npcLink";
import { PERSONA_TARGET, asUser, shortenAtSentence } from "./persona";
import { cutSide, sideSource, sideText } from "./side";
import { formById, withForm } from "./forms";
import { coreField } from "./coreSprites";

/**
 * Who is in a story. Every character is one Characters type; the story says
 * which role each one plays:
 *
 * - the main character (stories.character_id), sent in full every reply;
 * - the character the player plays (stories.player_id), sent every reply as
 *   their Side Character Mode text, so it stays short;
 * - side characters (story_cast), sent as their Side Character Mode text when
 *   their name comes up, on every reply, or not at all for now;
 * - more main characters (story_cast, role "main"), sent in full every reply
 *   like the first. None of them leads: with several, the built-in storyteller
 *   prompt voices them all (see promptBuilder).
 *
 * Side characters reach the rest of the app as NPC cards made on the fly
 * (castCard): linked to the character, with the character's id as the card's,
 * so pictures, Forms, moods and the prompt treat them as they treated linked
 * NPC cards before.
 */

export type CastActivation = "always" | "keyword" | "off";
export const CAST_ACTIVATIONS: CastActivation[] = ["keyword", "always", "off"];

export const CAST_ACTIVATION_LABELS: Record<CastActivation, string> = {
  keyword: "When named",
  always: "Every reply",
  off: "Off for now",
};

/** A side character in a story, or a main character after the first. */
export interface CastEntry {
  characterId: string;
  /** "main" for a main character after the story's first one; missing is a side character. */
  role?: "main";
  activation: CastActivation;
  /** More words that bring them in, besides their name. */
  keywords: string[];
  /** Higher goes first when keyword-triggered cards compete for space. */
  priority: number;
}

/** The text a side character is sent with: their side version, else their description cut at a sentence. */
export function sideCardText(c: Character): string {
  const own = sideText(c);
  const src = { kind: "character" as const, id: c.id, name: c.name, description: c.description };
  return own ? ownName(src, own) : cutSide(sideSource(c));
}

/** A side character as the NPC card the prompt, the stage and the Scene pane work with. */
export function castCard(entry: CastEntry, c: Character): NarrativeCard {
  const keywords = [...new Set([...npcKeywords(c.name), ...entry.keywords.map((k) => k.trim()).filter(Boolean)])];
  return {
    id: c.id,
    type: "npc",
    title: c.name.trim(),
    content: sideCardText(c),
    activation: entry.role === "main" ? "always" : entry.activation,
    keywords,
    priority: entry.priority,
    link: { kind: "character", id: c.id, basis: "" },
    cast: true,
    ...(entry.role === "main" ? { castMain: true } : {}),
  };
}

/** The story's side characters as NPC cards, for characters that still exist. */
export function castCards(cast: CastEntry[], characters: Character[]): NarrativeCard[] {
  return cast.flatMap((e) => {
    const c = characters.find((x) => x.id === e.characterId);
    return c ? [castCard(e, c)] : [];
  });
}

/**
 * The text the player's character is sent with on every reply: their side
 * version, else their description cut at a sentence to persona length.
 * {{char}} in the card is the one the player plays now, so it becomes {{user}}.
 */
export function playerText(c: Character): string {
  const own = c.side?.trim();
  return asUser(own || shortenAtSentence(c.description, PERSONA_TARGET));
}

/** A character as the player's character, in the shape the prompt, chat and stage use for it. */
export function asPlayer(c: Character): Persona {
  return {
    id: c.id,
    name: c.name,
    description: playerText(c),
    avatar: c.avatar,
    ...(c.expressions ? { expressions: c.expressions } : {}),
    ...(c.sprite ? { sprite: c.sprite } : {}),
    ...(c.sprites ? { sprites: c.sprites } : {}),
    ...(c.spriteFrame ? { spriteFrame: c.spriteFrame } : {}),
    ...coreField(c.coreSprites),
    ...(c.shots ? { shots: c.shots } : {}),
  };
}

/**
 * The player's character in a Form: the Form's pictures over the card's, and
 * the Form's own Side Character Mode text in place of the card's, when it has
 * one. The default form (or a character with no Forms) is asPlayer(c).
 */
export function playerInForm(c: Character, formId: string | undefined): Persona {
  const f = formById(c, formId);
  if (!f) return asPlayer(c);
  const side = f.side?.trim();
  return { ...asPlayer(withForm(c, formId)), ...(side ? { description: asUser(side) } : {}) };
}

/** Reads a stored cast activation, falling back to "keyword". */
export function parseCastActivation(v: unknown): CastActivation {
  return v === "always" || v === "off" ? v : "keyword";
}

/** A character with only a name and a description (also their side version), as a persona or NPC card becomes one. */
export function simpleCharacter(id: string, name: string, description: string): Character {
  return {
    id,
    name: name.trim(),
    description: description.trim(),
    side: description.trim(),
    personality: "",
    scenario: "",
    firstMessage: "",
    alternateGreetings: [],
    exampleDialogue: "",
    systemPrompt: "",
    postHistoryInstructions: "",
    creatorNotes: "",
    creator: "",
    characterVersion: "",
    tags: [],
    avatar: "",
    sourceData: {},
  };
}

/** The story's main characters after the first, in the order they were added. */
export function moreMains(cast: CastEntry[], characters: Character[]): Character[] {
  return cast.flatMap((e) => {
    const c = e.role === "main" ? characters.find((x) => x.id === e.characterId) : undefined;
    return c ? [c] : [];
  });
}

/** Names joined for shared text: "Ana", "Ana and Ben", "Ana, Ben and Cid". */
export function joinNames(names: string[]): string {
  const list = names.map((n) => n.trim()).filter(Boolean);
  return list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}
