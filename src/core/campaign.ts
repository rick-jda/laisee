import { CARD_TYPE_INFO, CARD_TYPES, type CardType, type Character, type NarrativeCard } from "./cards/types";
import { LIMITS, type LimitKey } from "./limits";
import { stripReasoning } from "./thoughts";
import { estimateTokens, MESSAGE_OVERHEAD } from "./tokens";
import type { ChatTurn } from "./types";
import { STARTER_GENRES } from "./genres";
import { joinNames } from "./storyCast";
import { shortenAtSentence } from "./persona";
import { SIDE_TARGET } from "./side";
import { campaignIdFrom, normalizeCampaignId, uniqueCampaignId, type CampaignDetail } from "./campaignDetails";
import { SEQUEL_PART_INFO, type SequelPart } from "./sequel";

export { shortenAtSentence };

/**
 * Quick Campaign Creator: a chat with the model that turns the player's ideas
 * into characters, narrative cards and an opening scene, then creates a story
 * from them in one step.
 *
 * When the player confirms a card, the model writes it in LAISEE's own tag:
 *
 *   <laisee-card>
 *   type: location
 *   title: The Drowned Bell
 *   keywords: Drowned Bell, tavern
 *   content:
 *   A low harbour tavern…
 *   </laisee-card>
 *
 * The app takes the block out of the chat and shows the card in the side pane,
 * where the player can edit it. Writing a card again with the same type and
 * title replaces it.
 *
 * Drafts saved before the rename to LAISEE use <lmrp-card>; those are still read.
 */

export const CARD_TAG = "laisee-card";
/** The tag from before the rename, still found in older drafts. */
export const LEGACY_CARD_TAG = "lmrp-card";
const ANY_CARD_TAG = `(?:${CARD_TAG}|${LEGACY_CARD_TAG})`;

/**
 * "character" is anyone in the story: one kind of card, like the Library's
 * Characters, with a role for this campaign (main, side, or played by the
 * player) that can be switched at any time. "opening" is the first message.
 * Drafts from before the merge may hold "npc" and "persona" cards; see
 * normalizeCampaignCard.
 */
export type CampaignKind = "character" | "persona" | "opening" | CardType;
export const CAMPAIGN_KINDS: CampaignKind[] = ["character", "genre", "premise", "opening", "location", "lore", "item", "rule", "custom"];

/** Only one of each of these per campaign; writing another replaces it. */
export const SINGLE: CampaignKind[] = ["genre", "premise", "opening"];

/**
 * A character's role in the campaign's story: a main character (sent in full
 * with every reply), a side character (sent as their side version when their
 * name comes up), or the one the player plays (sent as their side version with
 * every reply).
 */
export type CharacterRole = "main" | "side" | "player";
export const CHARACTER_ROLES: CharacterRole[] = ["main", "side", "player"];
export const ROLE_LABELS: Record<CharacterRole, string> = { main: "Main character", side: "Side character", player: "Played by you" };
/** The card type the builder writes for each role. */
export const ROLE_TYPES: Record<CharacterRole, string> = { main: "main_character", side: "side_character", player: "player_character" };

export interface CampaignCard {
  id: string;
  kind: CampaignKind;
  /** The card's title, or the character's name. */
  title: string;
  /** The card's text, the character's full description, or the opening scene. */
  content: string;
  /** Characters only. */
  personality: string;
  keywords: string[];
  /** Characters only: their role in this story; missing is main. */
  role?: CharacterRole;
  /** Characters only: their Side Character Mode text, sent when they're a side character or the player's. */
  side?: string;
  /**
   * Characters only: the id of a character already in the player's library,
   * brought into this campaign. Their card is used as it is; what's different
   * in this campaign goes in their Campaign-Specific Details instead.
   */
  libraryId?: string;
  /** Characters only: new Campaign-Specific Details for this campaign alone (see core/campaignDetails). */
  details?: string;
  /** Library characters only: ids of their existing Campaign-Specific Details entries that this campaign's ID joins. */
  reuse?: string[];
  /**
   * A sequel's own "Previously on…", relationships or open threads card
   * (kind "custom"), made for the sequel alone (see core/sequel SEQUEL_PARTS).
   */
  sequelPart?: SequelPart;
}

/**
 * Planning a sequel in Lacy's chat: the story it continues and what it
 * carried over. In a sequel draft, cards with a libraryId are the original's
 * own characters and cards (a narrative card's libraryId is its card id):
 * their text is never changed, and their `details` are the sequel's
 * Campaign-Specific Details for them.
 */
export interface SequelChat {
  originalId: string;
  originalTitle: string;
  /** The sequel's title. */
  title: string;
  /** Ids of the original's characters and cards the draft started with, so the ones the player drops are left out of the sequel. */
  carried: string[];
}

export interface CampaignMessage {
  role: "user" | "assistant";
  /** As written, card blocks included. */
  content: string;
}

export interface CampaignDraft {
  messages: CampaignMessage[];
  cards: CampaignCard[];
  /** The campaign ID the player typed; empty or missing, one is made from the title (see draftCampaignId). */
  campaignId?: string;
  /** Set while the chat plans a sequel instead of a new campaign. */
  sequel?: SequelChat;
}

/**
 * The campaign ID the new story will get: the one the player typed, else one
 * made from the title the story will have, made unique against the IDs
 * stories already use.
 */
export function draftCampaignId(draft: Pick<CampaignDraft, "cards" | "campaignId" | "sequel">, taken: string[]): string {
  const typed = normalizeCampaignId(draft.campaignId ?? "");
  return typed || uniqueCampaignId(campaignIdFrom(draft.sequel ? draft.sequel.title || `${draft.sequel.originalTitle} II` : campaignPlan(draft.cards).title), taken);
}

/** Existing Campaign-Specific Details of a library character, by character id. */
export type EntriesOf = (libraryId: string) => CampaignDetail[];

/** A character from the player's library as a card in the campaign: main when there's no main yet, else side. */
export function libraryCampaignCard(c: Pick<Character, "id" | "name" | "description" | "personality" | "side">, cards: CampaignCard[], id: string): CampaignCard {
  const role: CharacterRole = cards.some((x) => roleOf(x) === "main") ? "side" : "main";
  return {
    id,
    kind: "character",
    title: c.name.trim(),
    content: c.description.trim(),
    personality: c.personality.trim(),
    keywords: role === "side" ? [c.name.trim()] : [],
    role,
    ...(c.side?.trim() ? { side: c.side.trim() } : {}),
    libraryId: c.id,
  };
}

/**
 * What Lacy wrote about a character's Campaign-Specific Details:
 *
 *   <laisee-card>
 *   type: campaign_details
 *   title: Old Hobb
 *   reuse: 1
 *   content:
 *   In this campaign Hobb is the smugglers' secret king.
 *   </laisee-card>
 *
 * reuse numbers the character's existing entries as listed to her; content
 * is a new entry for this campaign alone. "content: none" clears both.
 */
export interface WrittenDetails {
  title: string;
  text: string;
  reuse: number[];
  clear?: boolean;
}

const DETAILS_TYPES = ["campaign details", "campaign specific details", "campaign detail", "details"];

/** Reads a campaign_details block, or null when the block is some other card. */
export function parseDetailsBlock(body: string): WrittenDetails | null {
  const fields: Record<string, string> = {};
  const content: string[] = [];
  let inContent = false;
  for (const line of body.replace(/^\s*```[a-z]*\s*$/gim, "").split("\n")) {
    if (!inContent) {
      const m = /^\s*[*_]*(type|kind|title|name|character|reuse|use|content|text|details)[*_]*\s*:[*_]*\s*(.*)$/i.exec(line);
      if (m) {
        const key = m[1]!.toLowerCase();
        if (key === "content" || key === "text" || key === "details") {
          inContent = true;
          if (m[2]!.trim()) content.push(m[2]!);
        } else fields[key === "kind" ? "type" : key === "name" || key === "character" ? "title" : key === "use" ? "reuse" : key] = m[2]!.trim();
        continue;
      }
      if (!line.trim()) continue;
      inContent = true;
    }
    content.push(line);
  }
  if (!DETAILS_TYPES.includes(normalType(fields.type ?? ""))) return null;
  const title = (fields.title ?? "").replace(/^["']|["']$/g, "").trim();
  if (!title) return null;
  const text = content.join("\n").trim();
  const reuse = [...new Set((fields.reuse ?? "").match(/\d+/g)?.map(Number) ?? [])];
  if (/^(none|nothing|no|-)\.?$/i.test(text) && !reuse.length) return { title, text: "", reuse: [], clear: true };
  if (!text && !reuse.length) return null;
  return { title, text, reuse };
}

/**
 * Puts written Campaign-Specific Details on the character with that name.
 * Reuse numbers count the library character's existing entries from 1, as
 * the builder's prompt lists them. Details for no known character are left out.
 */
export function mergeDetails(cards: CampaignCard[], written: WrittenDetails[], entriesOf: EntriesOf): CampaignCard[] {
  return cards.map((c) => {
    // Characters, and a sequel's carried cards.
    if (c.kind !== "character" && !c.libraryId) return c;
    let out = c;
    for (const w of written) {
      if (w.title.trim().toLowerCase() !== c.title.trim().toLowerCase()) continue;
      if (w.clear) {
        const { details: _d, reuse: _r, ...rest } = out;
        out = rest;
        continue;
      }
      const entries = c.libraryId ? entriesOf(c.libraryId) : [];
      const picked = w.reuse.map((n) => entries[n - 1]?.id).filter((x): x is string => !!x);
      const reuse = [...new Set([...(out.reuse ?? []), ...picked])];
      out = { ...out, ...(w.text ? { details: w.text } : {}), ...(reuse.length ? { reuse } : {}) };
    }
    return out;
  });
}

export const KIND_INFO: Record<CampaignKind, { label: string; limit: LimitKey; hint: string }> = {
  character: {
    label: "Character",
    limit: "character.description",
    hint: "Who they are, how they look, what they want. A main character is sent in full with every reply; with none, the Narrator tells the story.",
  },
  persona: {
    label: "Played by you",
    limit: "character.description",
    hint: "",
  },
  opening: { label: "Opening scene", limit: "character.firstMessage", hint: "The story's first message, written by the storyteller." },
  ...(Object.fromEntries(
    CARD_TYPES.map((t) => [t, { label: CARD_TYPE_INFO[t].label, limit: t, hint: CARD_TYPE_INFO[t].hint }]),
  ) as Record<CardType, { label: string; limit: LimitKey; hint: string }>),
  npc: {
    label: "Side character",
    limit: "npc",
    hint: "Someone the story can bring in. Saved as a character, and sent as this short text when their name comes up.",
  },
};

/** A character card's role; null for any other card. */
export function roleOf(c: Pick<CampaignCard, "kind" | "role">): CharacterRole | null {
  return c.kind === "character" ? (c.role ?? "main") : null;
}

/** A card's label: a character's role, or the card type. */
export function cardLabel(c: Pick<CampaignCard, "kind" | "role">): string {
  const role = roleOf(c);
  return role ? ROLE_LABELS[role] : KIND_INFO[c.kind].label;
}

/** The same character in another role. A side character is brought in by their name unless they have keywords. */
export function switchRole(c: CampaignCard, role: CharacterRole): CampaignCard {
  if (!roleOf(c) || roleOf(c) === role) return c;
  return { ...c, role, keywords: role === "side" && !c.keywords.length && c.title.trim() ? [c.title.trim()] : c.keywords };
}

/**
 * A card from a draft saved before characters were merged: an NPC card is a
 * side character and a persona the one the player plays, with their short
 * text as both description and side version.
 */
export function normalizeCampaignCard(c: CampaignCard): CampaignCard {
  if (c.kind === "npc") return { ...c, kind: "character", role: "side", side: c.side ?? c.content };
  if (c.kind === "persona") return { ...c, kind: "character", role: "player", side: c.side ?? c.content };
  return c;
}

export const GREETING =
  "Hi, I'm Lacy. Let's build a campaign together. Tell me what kind of story you'd like to play: a genre, a place, a character, or just a mood. I'll ask a few questions, suggest ideas, and write the cards with you. Each card shows up on the right, where you can change it. When it's ready, start the campaign from the buttons on the right.";

/** Story seeds offered before the player has written anything. */
export const SEEDS = [
  "A cozy mystery in a seaside village",
  "A salvage crew finds a derelict starship",
  "A haunted boarding school in the 1920s",
  "A heist in a city of floating markets",
];

const KIND_ALIASES: Record<string, CampaignKind> = {
  opening: "opening",
  "opening scene": "opening",
  "first message": "opening",
  greeting: "opening",
  intro: "opening",
  genre: "genre",
  premise: "premise",
  setting: "premise",
  location: "location",
  place: "location",
  lore: "lore",
  world: "lore",
  item: "item",
  object: "item",
  rule: "rule",
  custom: "custom",
};

/** Type names for a character in a given role. */
const ROLE_ALIASES: Record<string, CharacterRole> = {
  "main character": "main",
  main: "main",
  protagonist: "main",
  "side character": "side",
  side: "side",
  "supporting character": "side",
  npc: "side",
  "player character": "player",
  persona: "player",
  "user persona": "player",
  "player persona": "player",
  "your character": "player",
  player: "player",
  user: "player",
};

/** Type names that could mean any character, not only the main one. */
const LOOSE_CHARACTER = ["character", "companion"];

const normalType = (raw: string) =>
  raw
    .trim()
    .toLowerCase()
    .replace(/[*`"]/g, "")
    .replace(/^_+|_+$/g, "")
    .replace(/[_\s-]+/g, " ")
    .replace(/\s+card$/, "");

export function kindOf(raw: string): CampaignKind | null {
  const t = normalType(raw);
  return LOOSE_CHARACTER.includes(t) || ROLE_ALIASES[t] ? "character" : (KIND_ALIASES[t] ?? null);
}

/** The role a character's type names, or null for "character" alone. */
function roleFromType(raw: string): CharacterRole | null {
  return ROLE_ALIASES[normalType(raw)] ?? null;
}

/** A card as read from the builder's reply, before it joins the campaign. */
export type WrittenCard = Omit<CampaignCard, "id"> & {
  /** Typed just "character": a main character, or a side one if a main character exists. */
  loose?: boolean;
};

const BLOCK_RE = new RegExp(`<${ANY_CARD_TAG}>([\\s\\S]*?)</${ANY_CARD_TAG}>`, "gi");
/** Some models write the card as a Markdown code block labelled laisee-card instead of in tags. */
const FENCE_RE = new RegExp(`\`\`\`[ \\t]*${ANY_CARD_TAG}[^\\n]*\\n([\\s\\S]*?)\`\`\``, "gi");
const OPEN_FENCE_RE = new RegExp(`^\`\`\`[ \\t]*${ANY_CARD_TAG}`, "i");
/** Matches any start of the card tag ("l", "lai", … "laisee-card"), for a tag cut off mid-stream. */
const HALF_CARD_TAG = [...CARD_TAG].reduceRight((acc, ch) => `(?:${ch === "-" ? "\\-" : ch}${acc})?`, "");

/**
 * Splits a builder reply into the text the chat shows and the cards it wrote.
 * While a card is still streaming in, `writing` is true and the half-written
 * block is hidden.
 */
export function splitCampaignReply(raw: string): { text: string; cards: WrittenCard[]; details: WrittenDetails[]; writing: boolean } {
  const cards: WrittenCard[] = [];
  const details: WrittenDetails[] = [];
  /** Reads a block as campaign details or a card; false when it's neither. */
  const read = (body: string) => {
    const d = parseDetailsBlock(body);
    if (d) {
      details.push(d);
      return true;
    }
    const card = parseCardBlock(body);
    if (card) cards.push(card);
    return !!card;
  };
  const take = (whole: string, body: string) => (read(body) ? "" : whole);
  let text = stripReasoning(raw).replace(BLOCK_RE, (_, body: string) => {
    read(body);
    return "";
  });
  // A labelled block that doesn't read as a card stays in the chat, shown as a block.
  text = text.replace(FENCE_RE, take);
  let writing = false;
  let cut = text.search(new RegExp(`<${ANY_CARD_TAG}>`, "i"));
  // An odd number of fences means the last one is still open; a card is streaming in if it's labelled laisee-card.
  const lastFence = text.lastIndexOf("```");
  if ((text.match(/```/g) ?? []).length % 2 === 1 && OPEN_FENCE_RE.test(text.slice(lastFence))) {
    cut = cut >= 0 ? Math.min(cut, lastFence) : lastFence;
  }
  if (cut >= 0) {
    text = text.slice(0, cut);
    writing = true;
  }
  // Half an opening fence at the end while it streams in: "```laisee-ca".
  if ((text.match(/```/g) ?? []).length % 2 === 1) {
    text = text.replace(new RegExp(`\`\`\`[ \\t]*${HALF_CARD_TAG}$`, "i"), "");
  }
  // Half a tag at the end while it streams in: "<laisee-ca".
  text = text.replace(new RegExp(`<${HALF_CARD_TAG}$`, "i"), "");
  // Models sometimes fence the block; drop the empty fences it leaves behind.
  text = text.replace(/```[a-z]*\s*```/gi, "").replace(/\n{3,}/g, "\n\n").trim();
  return { text, cards, details, writing };
}

/** Reads the inside of one card block. Returns null when it has no usable type or text. */
export function parseCardBlock(body: string): WrittenCard | null {
  const fields: Record<string, string> = {};
  const content: string[] = [];
  let inContent = false;
  for (const line of body.replace(/^\s*```[a-z]*\s*$/gim, "").split("\n")) {
    if (!inContent) {
      const m = /^\s*[*_]*(type|kind|title|name|keywords|personality|side|side version|content|text|description)[*_]*\s*:[*_]*\s*(.*)$/i.exec(line);
      if (m) {
        const key = m[1]!.toLowerCase();
        if (key === "content" || key === "text" || key === "description") {
          inContent = true;
          if (m[2]!.trim()) content.push(m[2]!);
        } else fields[key === "name" ? "title" : key === "kind" ? "type" : key === "side version" ? "side" : key] = m[2]!.trim();
        continue;
      }
      if (!line.trim()) continue;
      // Text before any content label is taken as the content.
      inContent = true;
    }
    content.push(line);
  }
  const text = content.join("\n").trim();
  const part = partOf(fields.type ?? "");
  if (part && text) return { kind: "custom", title: SEQUEL_PART_INFO[part].label, content: text, personality: "", keywords: [], sequelPart: part };
  const kind = kindOf(fields.type ?? "");
  if (!kind || !text) return null;
  const title = (fields.title ?? "").replace(/^["']|["']$/g, "").trim() || (kind === "opening" ? "Opening scene" : KIND_INFO[kind].label);
  const role = kind === "character" ? roleFromType(fields.type ?? "") : null;
  return {
    kind,
    title,
    content: text,
    personality: kind === "character" ? (fields.personality ?? "") : "",
    keywords: (fields.keywords ?? "")
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean),
    ...(role ? { role } : {}),
    ...(kind === "character" && fields.side?.trim() ? { side: fields.side.trim() } : {}),
    ...(kind === "character" && !role ? { loose: true } : {}),
  };
}

/** Type names for a sequel's own cards. */
const PART_ALIASES: Record<string, SequelPart> = {
  "previously on": "recap",
  previously: "recap",
  recap: "recap",
  "story so far": "recap",
  relationships: "relationships",
  relationship: "relationships",
  "relationship ledger": "relationships",
  "open threads": "threads",
  threads: "threads",
  "open thread": "threads",
};

/** The sequel card a block's type names, if any. */
export function partOf(raw: string): SequelPart | null {
  return PART_ALIASES[normalType(raw).replace(/[.…]+$/, "")] ?? null;
}

/** The type Lacy writes for each of a sequel's own cards. */
export const PART_TYPES: Record<SequelPart, string> = { recap: "previously_on", relationships: "relationships", threads: "open_threads" };

/**
 * Whether two cards are the same card: same type and title (a character
 * whatever their role), the one premise, genre or opening, or the same one
 * of a sequel's own cards.
 */
export const sameCard = (a: Pick<CampaignCard, "kind" | "title" | "sequelPart">, b: Pick<CampaignCard, "kind" | "title" | "sequelPart">) =>
  a.sequelPart || b.sequelPart
    ? a.sequelPart === b.sequelPart
    : a.kind === b.kind && (SINGLE.includes(a.kind) || a.title.trim().toLowerCase() === b.title.trim().toLowerCase());

/**
 * Where a written card lands. A card typed just "character" keeps the role of
 * the character it rewrites; a new one is a main character when there's none
 * yet, else a side character.
 */
export function placeCard(existing: Pick<CampaignCard, "kind" | "title" | "role">[], card: WrittenCard): Omit<CampaignCard, "id"> {
  const { loose, ...rest } = card;
  if (!loose) return rest;
  const same = existing.find((c) => c.kind === "character" && c.title.trim().toLowerCase() === card.title.trim().toLowerCase());
  const role = same ? (roleOf(same) ?? "main") : existing.some((c) => roleOf(c) === "main") ? "side" : "main";
  return { ...rest, role, keywords: role === "side" && !rest.keywords.length ? [rest.title] : rest.keywords };
}

/**
 * Adds newly written cards to the campaign. A card with the same type and title
 * (or a second main character, premise or opening) replaces the old one in place.
 */
export function mergeCards(existing: CampaignCard[], incoming: WrittenCard[], makeId: () => string): CampaignCard[] {
  const out = [...existing];
  for (const written of incoming) {
    const card = placeCard(out, written);
    const i = out.findIndex((c) => sameCard(c, card));
    // A rewrite without a side version keeps the one already there.
    const side = card.side ?? (i >= 0 ? out[i]!.side : undefined);
    const old = i >= 0 ? out[i]! : undefined;
    // A character from the library keeps their card as it is: only their role can change here.
    if (old?.libraryId) out[i] = switchRole(old, roleOf(card) ?? roleOf(old) ?? "main");
    else if (old) out[i] = { ...card, ...(side ? { side } : {}), ...keepDetails(old), id: old.id };
    else out.push({ ...card, id: makeId() });
    // Only one character is played by the player; whoever played before becomes a side character.
    if (roleOf(card) === "player") {
      for (const [j, c] of out.entries()) if (roleOf(c) === "player" && c.title.trim().toLowerCase() !== card.title.trim().toLowerCase()) out[j] = switchRole(c, "side");
    }
  }
  return out;
}

/** The campaign details already on a card, kept when Lacy rewrites the character. */
function keepDetails(c: CampaignCard): Pick<CampaignCard, "details" | "reuse"> {
  return { ...(c.details ? { details: c.details } : {}), ...(c.reuse?.length ? { reuse: c.reuse } : {}) };
}

export interface BuilderContext {
  /** The ID the new campaign will have (see draftCampaignId). */
  campaignId?: string;
  /** Existing Campaign-Specific Details of library characters (and, in a sequel, of the carried cards). */
  entriesOf?: EntriesOf;
  /** Set when the chat plans a sequel. */
  sequel?: Pick<SequelChat, "originalTitle" | "title">;
}

export function builderSystemPrompt(cards: CampaignCard[], ctx: BuilderContext = {}): string {
  const kinds = [
    `- character: anyone in the story. Every character is the same kind of card, and the type you write gives their role in this story: main_character, side_character or player_character. Every character has a title (their name), a "personality:" line, a "side:" line and the content. The content is their full description: who they are, how they look, what they want (up to ${LIMITS["character.description"]} characters). The side line is their short version in one paragraph (at most ${SIDE_TARGET} characters, keeping only what matters most), sent instead of the full description when they're a side character or the player's; write it for every character, short and simple, never a copy of the content.`,
    "  - main_character: sent in full with every reply. Optional: without one, a Narrator tells the story and plays everyone. A story can have several main characters, and none of them leads: they share the story as equals.",
    "  - side_character: someone the story can bring in, sent as their side line only when their name comes up. Give them keywords: their name and what people call them.",
    "  - player_character: the one the player plays, sent with every reply as their side line. Optional, and at most one: without one, the player plays their default character. Leave speech and inner thoughts out of their side line, because the player decides what their character says, thinks and does. Write {{user}} for them in other cards.",
    "  To change someone's role, write them again with the same title under the other type. The player can also switch any character's role on the right, for example to play one of the main characters themselves.",
    `- genre: the story's genre: its tropes, prose style and pacing, as short guidance for the storyteller, not plot. One per campaign, sent with every reply, so keep it brief (up to ${LIMITS.genre}). Base it on one of ${STARTER_GENRES.map((g) => g.title).join(", ")}, or a blend, shaped to this campaign; the title is the genre's name, such as "Cozy mystery".`,
    `- premise: the story's setup and tone: who, where, and what's at stake. One per campaign (up to ${LIMITS.premise}). The genre has its own card, so don't repeat it here.`,
    `- opening: the opening scene, the story's first message. Written as the storyteller would write it, addressed to the player's character as "you", ending at a moment where the player can act (up to ${LIMITS["character.firstMessage"]}).`,
    `- location: a place the story can be in. The first location is where the story starts (up to ${LIMITS.location}).`,
    `- lore: world facts, history, factions or magic (up to ${LIMITS.lore}).`,
    `- item: an object that matters to the plot (up to ${LIMITS.item}).`,
    `- rule: how the story should be written, such as point of view or things to avoid (up to ${LIMITS.rule}).`,
  ];
  const lines = [
    "You are Lacy, LAISEE's campaign assistant: warm, friendly and to the point. The player has already seen your greeting, so never introduce yourself or say hello again; just carry on the conversation. You help the player set up a new roleplay campaign in LAISEE, an app where a language model plays an interactive story with them. Together you write the cards the story is made of. The storyteller model reads these cards before every reply, so they must be clear, concrete and consistent with each other.",
    "",
    "Card types:",
    ...kinds,
    "",
    "How to work:",
    "- Keep your replies short and warm. Ask at most two questions at a time.",
    "- Build the campaign one card at a time, and write each card as soon as it's settled. Never hold cards back to write them all at the end.",
    "- When the player is unsure, offer three or four concrete ideas (names, places, twists) as a short list to pick from.",
    "- Rewrite the player's ideas into prompt-ready cards: plain statements of fact in present tense, no headings, no preamble. Keep the player's ideas and fill the gaps with details that fit.",
    "- When the player asks for a card, gives you enough to write one, or agrees to one you suggested, write it right away. Don't repeat it back or ask them to confirm again; they can edit or delete any card on the right.",
    "- When you're the one proposing an idea the player hasn't asked for, describe it in a sentence or two and let them say yes or change it before you write the card.",
    "- Write each card exactly once, in this format, with the tags exactly as shown (not inside a code block) and nothing else inside it:",
    "",
    `<${CARD_TAG}>`,
    "type: location",
    "title: The Drowned Bell",
    "keywords: Drowned Bell, tavern",
    "content:",
    "A low harbour tavern with a ship's bell over the door that rings by itself before storms.",
    `</${CARD_TAG}>`,
    "",
    "- keywords are words that bring the card into the story when they come up. Use the card's name and one or two other words people would use for it.",
    "- To change a card, write it again with the same type and title. The new version replaces the old one.",
    "- Inside cards, write {{user}} for the player's character. Inside a character's own card, {{char}} means that character; elsewhere, call the characters by name.",
    "- Write a character like this:",
    "",
    `<${CARD_TAG}>`,
    "type: side_character",
    "title: Old Hobb",
    "keywords: Hobb, ferryman",
    "personality: Patient, sly, kind to children.",
    "side: Old Hobb, the harbour ferryman, sees everything and says little; he trades secrets for tobacco.",
    "content:",
    "Old Hobb has rowed the harbour ferry for forty years…",
    `</${CARD_TAG}>`,
    "",
    "Campaign-Specific Details:",
    `- This campaign's ID is "${ctx.campaignId || "made from its title when it starts"}". A character card can carry Campaign-Specific Details: rules and descriptions that apply only in the campaigns they name, so the same character can have a different history or incarnation in each campaign. They're sent right after the character's own text, and win where the two differ.`,
    "- Every time you write a new character, and every time the player brings in a character from their library, ask the player explicitly whether there are any campaign-specific details they want for that character in this campaign (a different past, a secret, a relationship, a rule for how they behave here). Ask about each character once; if the player says no, move on.",
    "- When the player gives you details, write them for that character in this format, with the character's exact name as title:",
    "",
    `<${CARD_TAG}>`,
    "type: campaign_details",
    "title: Old Hobb",
    "content:",
    "In this campaign Hobb is secretly the smugglers' king, and he knows {{user}}'s father.",
    `</${CARD_TAG}>`,
    "",
    "- A character from the player's library may already have Campaign-Specific Details for other campaigns, listed below with numbers. Tell the player what they are and ask whether any should also apply here. To add this campaign's ID to an existing entry, write a campaign_details block with \"reuse:\" and the entry's number (for example \"reuse: 1\"), with no content. You can reuse an entry and write new content in the same block. Writing campaign_details again for the same character replaces the new content; \"content: none\" with no reuse removes what you wrote for them.",
    "- Characters from the player's library are used as they are: never rewrite their own card. Anything different about them in this campaign goes in their campaign details. To change their role, write them again with the other type and their name; their text stays as it is in the library.",
    "",
    "",
    ctx.sequel
      ? "- After each change, ask what else they'd like to adjust for the sequel. When they're happy, tell them they can create the sequel with the button on the right."
      : "- After each card, suggest what the campaign still needs: a genre, a premise, a starting location, an opening scene, perhaps a main character or two, a side character, or a player_character for the player to play. When it has those, tell the player they can start the story with the button on the right.",
  ];
  if (ctx.sequel) lines.splice(1, 0, "", ...sequelLines(ctx.sequel));
  if (cards.length) {
    lines.push("", "Cards written so far (the player may have edited or deleted some since; these versions are current, and a card missing from this list was deleted, so don't write it again unless the player asks):");
    for (const c of cards) {
      const role = roleOf(c);
      const extra = role ? `${c.personality ? `\npersonality: ${c.personality}` : ""}${c.side?.trim() ? `\nside: ${c.side.trim()}` : ""}` : "";
      const from = c.libraryId ? (ctx.sequel ? `, carried from "${ctx.sequel.originalTitle}"` : ", from the player's library") : "";
      const type = c.sequelPart ? PART_TYPES[c.sequelPart] : role ? ROLE_TYPES[role] : c.kind;
      lines.push(`[${type}${from}] ${c.title}${extra}\n${c.content || "(empty)"}${role || c.libraryId ? detailsSummary(c, ctx.entriesOf, !!ctx.sequel) : ""}`);
    }
  } else {
    lines.push("", "No cards have been written yet.");
  }
  return lines.join("\n");
}

/**
 * The turns sent for the builder's next reply. The cards are in the system
 * prompt, so older chat can drop off when the context runs short.
 */
export function builderTurns(draft: CampaignDraft, contextSize: number, maxTokens: number, ctx: BuilderContext = {}): ChatTurn[] {
  const sequel = ctx.sequel ?? (draft.sequel ? { originalTitle: draft.sequel.originalTitle, title: draft.sequel.title } : undefined);
  return lacyTurns(builderSystemPrompt(draft.cards, { ...ctx, ...(sequel ? { sequel } : {}) }), draft.messages, contextSize, maxTokens);
}

/** What Lacy is told when the chat plans a sequel. */
function sequelLines(sq: Pick<SequelChat, "originalTitle" | "title">): string[] {
  const o = sq.originalTitle.trim() || "the original story";
  const t = sq.title.trim() || "the sequel";
  return [
    `This time the campaign is a sequel: "${t}" continues "${o}", a story the player has already played. The app has already shown the player, as your opening messages, what carries over from "${o}": its characters and cards (marked "carried from" below) with the sequel details written for each from how "${o}" ended, and the sequel's own Previously on…, Relationships and Open threads cards. It then asked the player what they'd like to adjust. Talk it over with them and write the changes.`,
    "",
    "Sequel rules:",
    `- A carried character's or card's own text never changes, in "${o}" or in the sequel. What's different about them in the sequel goes in a campaign_details block with their exact name or title; it replaces the sequel details listed below, so write the whole new version. "content: none" removes them, so they carry over as they are.`,
    '- To change one of the sequel\'s own cards, write it again in full with the type previously_on, relationships or open_threads (no title needed). Relationships are one line per pair of characters, "- Name and Name: how things stand"; open threads are one line each starting with "- ", most pressing first. For example:',
    "",
    `<${CARD_TAG}>`,
    "type: open_threads",
    "content:",
    "- The bell's curse is broken, but the drowned sailors were never laid to rest.",
    `</${CARD_TAG}>`,
    "",
    "- If the player wants time to pass between the stories, say how long, and update the sequel details, the relationships and the open threads to fit.",
    "- New characters, places, items and lore are written as usual; they join the sequel only. To drop a carried character or card from the sequel, the player deletes it on the right; to swap the carried genre or premise for a new one, they delete the carried one first and you write the new card.",
    "- Offer to write an opening scene that bridges from how the original ended into the sequel. Without one, the player writes the sequel's first message.",
    "- Take one topic at a time, and keep your summaries short: the player can read every card on the right.",
  ];
}

/** A character's (or carried card's) campaign details as the builder sees them: existing entries numbered, and what applies here. */
function detailsSummary(c: CampaignCard, entriesOf: EntriesOf | undefined, sequel = false): string {
  const entries = c.libraryId && entriesOf ? entriesOf(c.libraryId) : [];
  const lines: string[] = [];
  if (entries.length) {
    lines.push("Existing Campaign-Specific Details:");
    for (const [i, e] of entries.entries()) lines.push(`  ${i + 1}. (campaigns: ${e.campaigns.join(", ") || "none"})${c.reuse?.includes(e.id) ? " [also applies to this campaign]" : ""} ${e.text.trim()}`);
  }
  const what = sequel ? "Sequel details (campaign-specific details for the sequel)" : "Campaign-specific details for this campaign";
  if (c.details?.trim()) lines.push(`${what}: ${c.details.trim()}`);
  else if (!c.reuse?.length) lines.push(sequel ? "No sequel details: carried over as it is." : "No campaign-specific details for this campaign yet.");
  return `\n${lines.join("\n")}`;
}

/**
 * A chat with Lacy as turns: the system prompt, then as much of the latest
 * chat as fits. Whatever she has written lives in the system prompt, so older
 * chat can drop off when the context runs short.
 */
export function lacyTurns(system: string, messages: CampaignMessage[], contextSize: number, maxTokens: number): ChatTurn[] {
  const draft = { messages };
  let budget = contextSize - maxTokens - estimateTokens(system) - 64;
  const history: ChatTurn[] = [];
  for (let i = draft.messages.length - 1; i >= 0; i--) {
    const m = draft.messages[i]!;
    const cost = estimateTokens(m.content) + MESSAGE_OVERHEAD;
    if (cost > budget && history.length) break;
    budget -= cost;
    // Two turns in a row from the same side (such as an app-written line after a reply) are joined: some chat templates insist they alternate.
    if (history[0]?.role === m.role) history[0] = { role: m.role, content: `${m.content}\n\n${history[0].content}` };
    else history.unshift({ role: m.role, content: m.content });
  }
  // Some chat templates insist the conversation opens with the player.
  while (history[0]?.role === "assistant") history.shift();
  return [{ role: "system", content: system }, ...history];
}

const KEYWORD_TYPES: CardType[] = ["lore", "npc", "item", "custom"];

/**
 * A character the campaign saves: a new one, or one from the player's library
 * (libraryId), with the Campaign-Specific Details this campaign adds.
 */
export type PlannedCharacter = Omit<Character, "id"> & {
  libraryId?: string;
  /** New Campaign-Specific Details for this campaign alone. */
  details?: string;
  /** Existing entries this campaign's ID joins. */
  reuse?: string[];
};

export interface CampaignPlan {
  title: string;
  /** The first main character, who opens with the opening scene. */
  character: PlannedCharacter | null;
  /** The other main characters, in order. */
  mains: PlannedCharacter[];
  cards: Omit<NarrativeCard, "id">[];
  opening: string;
  /** Index in `cards` of the location the story starts in. */
  startIndex: number | null;
  /** Side characters, each with the words that bring them in besides their name. */
  sides: { character: PlannedCharacter; keywords: string[] }[];
  /** The character the player plays. */
  player: PlannedCharacter | null;
}

/** Turns the campaign's cards into what gets saved: a character (if any), narrative cards and the opening. */
export function campaignPlan(cards: CampaignCard[]): CampaignPlan {
  const people = cards.map(normalizeCampaignCard).filter((c) => c.kind === "character" && c.title.trim());
  const allMains = people.filter((c) => roleOf(c) === "main");
  const main = allMains[0];
  const player = people.find((c) => roleOf(c) === "player");
  const premise = cards.find((c) => c.kind === "premise");
  const opening = cards.find((c) => c.kind === "opening")?.content.trim() ?? "";
  const narrative = cards
    .map(normalizeCampaignCard)
    .filter((c): c is CampaignCard & { kind: CardType } => c.kind !== "character" && c.kind !== "opening" && c.kind !== "persona" && !!c.title.trim());
  let firstLocation = true;
  const out = narrative.map((c) => {
    const isStart = c.kind === "location" && firstLocation;
    if (c.kind === "location") firstLocation = false;
    const keywords = c.keywords.length ? c.keywords : KEYWORD_TYPES.includes(c.kind) || c.kind === "location" ? [c.title.trim()] : [];
    return {
      type: c.kind,
      title: c.title.trim(),
      content: c.content.trim(),
      activation: CARD_TYPE_INFO[c.kind].defaultActivation,
      keywords,
      // A character story starts in its highest-priority location.
      priority: isStart ? 10 : 0,
    };
  });
  const startIndex = out.findIndex((c) => c.type === "location");
  return {
    title: premise?.title.trim() || (main ? `Story with ${joinNames(allMains.map((m) => m.title))}` : "New campaign"),
    character: main ? asCharacter(main, opening) : null,
    mains: allMains.slice(1).map((m) => asCharacter(m, "")),
    cards: out,
    opening,
    startIndex: startIndex >= 0 ? startIndex : null,
    sides: people
      .filter((c) => roleOf(c) === "side")
      .map((c) => ({ character: asCharacter(c, ""), keywords: c.keywords.filter((k) => k.trim().toLowerCase() !== c.title.trim().toLowerCase()) })),
    player: player ? asCharacter(player, "") : null,
  };
}

/** A main character card as the character it's saved as. */
function asCharacter(c: CampaignCard, firstMessage: string): PlannedCharacter {
  return {
    ...(c.libraryId ? { libraryId: c.libraryId } : {}),
    ...(c.details?.trim() ? { details: c.details.trim() } : {}),
    ...(c.reuse?.length ? { reuse: c.reuse } : {}),
    name: c.title.trim(),
    description: c.content.trim(),
    personality: c.personality.trim(),
    ...(c.side?.trim() ? { side: c.side.trim() } : {}),
    scenario: "",
    firstMessage,
    alternateGreetings: [],
    exampleDialogue: "",
    systemPrompt: "",
    postHistoryInstructions: "",
    creatorNotes: "Made with the Quick Campaign Creator.",
    creator: "",
    characterVersion: "1.0",
    tags: ["campaign"],
    avatar: "",
    sourceData: {},
  };
}

/** What the campaign still lacks, as short notes for the side pane. */
export function missingParts(cards: CampaignCard[]): string[] {
  const has = (k: CampaignKind) => cards.some((c) => c.kind === k && (k !== "character" || roleOf(c) === "main"));
  const out: string[] = [];
  if (!has("genre")) out.push("No genre yet: the story's tropes, style and pacing.");
  if (!has("premise")) out.push("No premise yet: the story's setup and tone.");
  if (!has("location")) out.push("No location yet: where the story starts.");
  if (!has("opening")) out.push("No opening scene: you'll write the first message yourself.");
  if (!has("character")) out.push("No main character: the Narrator will tell the story.");
  return out;
}
