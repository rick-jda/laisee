import type { CardLink, Character, CoreSprites, Expression, NarrativeCard, Persona, SpriteFrame } from "./cards/types";
import { coreField } from "./coreSprites";
import { shortenAtSentence, tidySummary } from "./persona";
import type { ChatTurn } from "./types";

/**
 * Linked NPCs: a character card or persona attached to a story as a side
 * character. The NPC card holds a trimmed version of the source's text (made
 * by the same summarizer as Turn into persona, told to keep what a storyteller
 * needs to play them), is sent when its name comes up like any NPC, and shows
 * the source's portrait and expressions.
 *
 * It stays linked: when the source's name or text changes, the NPC's text is
 * made again. One linked card per source is shared by every story it's in.
 * "Make a separate copy" swaps it for an ordinary NPC card with the same text
 * and portraits, which the player can then change for that story alone.
 */

/** How long a linked NPC's text should be, in characters. NPC cards may be 1,500; this leaves room to edit. */
export const NPC_TARGET = 1000;

/** A character card or persona to attach as an NPC. */
export interface NpcSource {
  kind: CardLink["kind"];
  id: string;
  name: string;
  description: string;
  personality?: string;
  avatar?: string;
  expressions?: Expression[];
  sprite?: string;
  sprites?: Expression[];
  spriteFrame?: SpriteFrame;
  coreSprites?: CoreSprites;
  /** The character's Side Character Mode text, used as the NPC's text when set (see core/side). */
  side?: string;
}

export function npcSourceFromCharacter(c: Character): NpcSource {
  return { kind: "character", id: c.id, name: c.name, description: c.description, personality: c.personality, avatar: c.avatar, expressions: c.expressions, sprite: c.sprite, sprites: c.sprites, spriteFrame: c.spriteFrame, ...coreField(c.coreSprites), ...(c.side?.trim() ? { side: c.side } : {}) };
}

export function npcSourceFromPersona(p: Persona): NpcSource {
  return { kind: "persona", id: p.id, name: p.name, description: p.description, avatar: p.avatar, expressions: p.expressions, sprite: p.sprite, sprites: p.sprites, spriteFrame: p.spriteFrame, ...coreField(p.coreSprites) };
}

/** The source of a linked card, looked up in the library; null when it was deleted or the card isn't linked. */
export function linkedSource(card: Pick<NarrativeCard, "link">, characters: Character[], personas: Persona[]): NpcSource | null {
  const link = card.link;
  if (!link) return null;
  if (link.kind === "character") {
    const c = characters.find((x) => x.id === link.id);
    return c ? npcSourceFromCharacter(c) : null;
  }
  const p = personas.find((x) => x.id === link.id);
  return p ? npcSourceFromPersona(p) : null;
}

/**
 * The source's own words for itself become the NPC's name. In a character card
 * {{char}} is the character; in a persona {{user}} is. Either way, in the new
 * story that's this NPC, so it's written out by name.
 */
export function ownName(src: NpcSource, text: string): string {
  const self = src.kind === "character" ? /\{\{\s*char\s*\}\}/gi : /\{\{\s*user\s*\}\}/gi;
  return text.replace(self, src.name.trim() || "they");
}

/** The source's text as it would go into an NPC with no summary. */
function plainText(src: NpcSource): string {
  return ownName(src, [src.description.trim(), src.personality?.trim() ? `Personality: ${src.personality.trim()}` : ""].filter(Boolean).join("\n\n"));
}

/** Fingerprint of what the NPC's text is made from, so an edit to the source is noticed. */
export function sourceBasis(src: Pick<NpcSource, "name" | "description" | "personality" | "side">): string {
  const parts = [src.name.trim(), src.description.trim(), src.personality?.trim() ?? ""];
  // A side version is what the NPC is made from when there is one; without one the fingerprint is as before.
  if (src.side?.trim()) parts.push(src.side.trim());
  const text = parts.join("\u0000");
  // FNV-1a, 32 bit: enough to tell versions of one card apart.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(16).padStart(8, "0")}:${text.length}`;
}

/** Whether the linked card's text was made from an older version of its source. */
export function isStale(card: Pick<NarrativeCard, "link">, src: NpcSource): boolean {
  return !!card.link && card.link.basis !== sourceBasis(src);
}

/** Whether the source needs the model to shorten it. One that already fits is used as it is. */
export function npcNeedsSummary(src: NpcSource, target = NPC_TARGET): boolean {
  return plainText(src).length > target;
}

/** The prompt that asks the model to shorten a character card or persona into an NPC card. */
export function npcTurns(src: NpcSource, target = NPC_TARGET): ChatTurn[] {
  const self = src.kind === "character" ? "{{char}}" : "{{user}}";
  const system = [
    `You turn a roleplay ${src.kind === "character" ? "character card" : "player persona"} into a short NPC card: a side character the storyteller plays in a new story.`,
    "It is sent to the storyteller when the character comes up, so keep what the storyteller needs to portray them well:",
    "who they are, how they look, their personality, how they talk, and what they want.",
    "Leave out the old story's scenario, greetings, example dialogue and anything about the old story's player.",
    `Write it in third person, present tense, as plain prose of at most ${target} characters, with no heading, no list and no preamble.`,
    `Call the character by name. ${self} in the card means this character. Only use facts from the card.`,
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

export interface NpcSummary {
  content: string;
  /** "model": the model summarized it. "cut": cut at a sentence (no model, or it failed). "none": it already fit. "side": the character's own side version. */
  how: "model" | "cut" | "none" | "side";
}

/** The NPC text from the character's own side version, or null when they have none. */
export function sideNpc(src: NpcSource): NpcSummary | null {
  const side = src.side?.trim();
  return side ? { content: ownName(src, side), how: "side" } : null;
}

/** Tidies the model's NPC summary, writing the character's own placeholder out as their name. */
export function cleanNpc(text: string, src: NpcSource, target = NPC_TARGET): NpcSummary {
  return { content: tidySummary(ownName(src, text), src.name, target).text, how: "model" };
}

/** The NPC text with no model: the source's text, cut at a sentence if it's too long. */
export function cutNpc(src: NpcSource, target = NPC_TARGET): NpcSummary {
  const full = plainText(src);
  const short = shortenAtSentence(full, target);
  return { content: short, how: short === full ? "none" : "cut" };
}

/** Keywords that bring an NPC in: the full name, and the first name when there's more than one word. */
export function npcKeywords(name: string): string[] {
  const full = name.trim();
  const first = full.split(/\s+/)[0] ?? "";
  return full ? (first && first !== full ? [full, first] : [full]) : [];
}

/**
 * The linked NPC card for a source, new or brought up to date. An existing
 * card keeps the player's choices (when it's sent, keywords, priority); a name
 * change swaps the old name in its keywords for the new one.
 */
export function linkedNpcCard(src: NpcSource, summary: NpcSummary, id: string, existing?: NarrativeCard): NarrativeCard {
  const link: CardLink = { kind: src.kind, id: src.id, basis: sourceBasis(src) };
  if (existing) {
    const renamed = existing.title.trim() !== src.name.trim();
    const keywords = renamed
      ? [...new Set([...existing.keywords.filter((k) => !npcKeywords(existing.title).some((o) => o.toLowerCase() === k.toLowerCase())), ...npcKeywords(src.name)])]
      : existing.keywords;
    return { ...existing, title: src.name.trim(), content: summary.content, keywords, link };
  }
  return { id, type: "npc", title: src.name.trim(), content: summary.content, activation: "keyword", keywords: npcKeywords(src.name), priority: 0, link };
}

/**
 * A separate copy of a linked NPC: the same text, keywords and settings, and
 * the source's portrait and expressions copied in, with no link, so it can be
 * changed without touching the source (or the source without touching it).
 */
export function separateCopy(card: NarrativeCard, src: NpcSource | null, id: string): NarrativeCard {
  const { link: _link, ...rest } = card;
  const avatar = src?.avatar || card.avatar;
  const expressions = src?.expressions?.length ? src.expressions : card.expressions;
  const sprite = src?.sprite || card.sprite;
  const sprites = src?.sprites?.length ? src.sprites : card.sprites;
  // The main sprite's framing goes with the main sprite.
  const spriteFrame = src?.sprite ? src.spriteFrame : card.spriteFrame;
  // So do the core poses that stand beside it (NPC cards have none of their own).
  const coreSprites = src?.sprite ? src.coreSprites : undefined;
  return {
    ...rest,
    id,
    ...(avatar ? { avatar } : {}),
    ...(expressions?.length ? { expressions } : {}),
    ...(sprite ? { sprite } : {}),
    ...(sprites?.length ? { sprites } : {}),
    ...(spriteFrame ? { spriteFrame } : {}),
    ...coreField(coreSprites),
  };
}

/** The portrait and expressions an NPC card shows: its source's when linked, else its own. */
export function npcLooks(
  card: NarrativeCard,
  characters: Character[],
  personas: Persona[],
): { id: string; avatar: string; expressions: Expression[]; sprite: string; sprites: Expression[]; spriteFrame?: SpriteFrame; coreSprites?: CoreSprites } {
  const src = linkedSource(card, characters, personas);
  const from = src ?? card;
  return {
    id: card.id,
    avatar: from.avatar ?? "",
    expressions: from.expressions ?? [],
    sprite: from.sprite ?? "",
    sprites: from.sprites ?? [],
    ...(from.spriteFrame ? { spriteFrame: from.spriteFrame } : {}),
    ...coreField(src?.coreSprites),
  };
}

/** Reads a stored link, ignoring anything malformed. */
export function parseLink(json: string | null | undefined): CardLink | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Partial<CardLink> | null;
    if (!v || (v.kind !== "character" && v.kind !== "persona") || typeof v.id !== "string" || !v.id) return null;
    return { kind: v.kind, id: v.id, basis: typeof v.basis === "string" ? v.basis : "" };
  } catch {
    return null;
  }
}
