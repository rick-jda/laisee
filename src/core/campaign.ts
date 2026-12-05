import { CARD_TYPE_INFO, CARD_TYPES, type CardType, type Character, type NarrativeCard } from "./cards/types";
import { LIMITS, type LimitKey } from "./limits";
import { stripReasoning } from "./thoughts";
import { estimateTokens } from "./tokens";
import type { ChatTurn } from "./types";
import { STARTER_GENRES } from "./genres";
import { joinNames } from "./storyCast";
import { PERSONA_TARGET, asUser, shortenAtSentence, type PersonaSource } from "./persona";

export { shortenAtSentence };

/**
 * Quick Campaign Creator: a chat with the model that turns the player's ideas
 * into a main character, narrative cards and an opening scene, then creates a
 * story from them in one step.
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
 * "character" is a main character (written main_character by the builder;
 * a campaign may have several, none of them leading), "npc" a side character
 * (side_character), "opening" the first message, and "persona" the player's
 * own character. All three kinds of character are saved as characters; a
 * card's role can be switched between Main and Side (see switchRole).
 */
export type CampaignKind = "character" | "persona" | "opening" | CardType;
export const CAMPAIGN_KINDS: CampaignKind[] = ["character", "persona", "genre", "premise", "opening", "location", "npc", "lore", "item", "rule", "custom"];

/** Only one of each of these per campaign; writing another replaces it. */
export const SINGLE: CampaignKind[] = ["persona", "genre", "premise", "opening"];

export interface CampaignCard {
  id: string;
  kind: CampaignKind;
  /** The card's title, or the character's name. */
  title: string;
  /** The card's text, the character's description, or the opening scene. */
  content: string;
  /** Main characters only. */
  personality: string;
  keywords: string[];
}

export interface CampaignMessage {
  role: "user" | "assistant";
  /** As written, card blocks included. */
  content: string;
}

export interface CampaignDraft {
  messages: CampaignMessage[];
  cards: CampaignCard[];
}

export const KIND_INFO: Record<CampaignKind, { label: string; limit: LimitKey; hint: string }> = {
  character: {
    label: "Main character",
    limit: "character.description",
    hint: "Sent in full with every reply. A story can have several, none of them in charge; with none, the Narrator tells the story.",
  },
  persona: {
    label: "Your persona",
    limit: "persona",
    hint: `The character you play: who they are, how they look, what they want. Sent with every reply, so keep it short (about ${PERSONA_TARGET} characters).`,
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

export type CampaignRole = "main" | "side";

/** A character card's role: main for "character", side for "npc"; null for any other card. */
export function roleOf(c: Pick<CampaignCard, "kind">): CampaignRole | null {
  return c.kind === "character" ? "main" : c.kind === "npc" ? "side" : null;
}

/**
 * The same character in the other role. A side character's text holds the
 * personality too, since side characters have no field of their own for it.
 */
export function switchRole(c: CampaignCard, role: CampaignRole): CampaignCard {
  if (roleOf(c) === role || !roleOf(c)) return c;
  if (role === "side") {
    const content = c.personality.trim() ? `${c.content.trim()}\nPersonality: ${c.personality.trim()}` : c.content;
    return { ...c, kind: "npc", content, personality: "", keywords: c.keywords.length ? c.keywords : [c.title.trim()].filter(Boolean) };
  }
  return { ...c, kind: "character", keywords: [] };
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
  "main character": "character",
  protagonist: "character",
  persona: "persona",
  "user persona": "persona",
  "player persona": "persona",
  "player character": "persona",
  "your character": "persona",
  player: "persona",
  user: "persona",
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
  npc: "npc",
  "side character": "npc",
  "supporting character": "npc",
  lore: "lore",
  world: "lore",
  item: "item",
  object: "item",
  rule: "rule",
  custom: "custom",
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
  return LOOSE_CHARACTER.includes(t) ? "character" : (KIND_ALIASES[t] ?? null);
}

/** A card as read from the builder's reply, before it joins the campaign. */
export type WrittenCard = Omit<CampaignCard, "id"> & {
  /** Typed just "character": the main character, or a side character if another main character exists. */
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
export function splitCampaignReply(raw: string): { text: string; cards: WrittenCard[]; writing: boolean } {
  const cards: WrittenCard[] = [];
  const take = (whole: string, body: string) => {
    const card = parseCardBlock(body);
    if (!card) return whole;
    cards.push(card);
    return "";
  };
  let text = stripReasoning(raw).replace(BLOCK_RE, (_, body: string) => {
    const card = parseCardBlock(body);
    if (card) cards.push(card);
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
  return { text, cards, writing };
}

/** Reads the inside of one card block. Returns null when it has no usable type or text. */
export function parseCardBlock(body: string): WrittenCard | null {
  const fields: Record<string, string> = {};
  const content: string[] = [];
  let inContent = false;
  for (const line of body.replace(/^\s*```[a-z]*\s*$/gim, "").split("\n")) {
    if (!inContent) {
      const m = /^\s*[*_]*(type|kind|title|name|keywords|personality|content|text|description)[*_]*\s*:[*_]*\s*(.*)$/i.exec(line);
      if (m) {
        const key = m[1]!.toLowerCase();
        if (key === "content" || key === "text" || key === "description") {
          inContent = true;
          if (m[2]!.trim()) content.push(m[2]!);
        } else fields[key === "name" ? "title" : key === "kind" ? "type" : key] = m[2]!.trim();
        continue;
      }
      if (!line.trim()) continue;
      // Text before any content label is taken as the content.
      inContent = true;
    }
    content.push(line);
  }
  const kind = kindOf(fields.type ?? "");
  const text = content.join("\n").trim();
  if (!kind || !text) return null;
  const title = (fields.title ?? "").replace(/^["']|["']$/g, "").trim() || (kind === "opening" ? "Opening scene" : KIND_INFO[kind].label);
  return {
    kind,
    title,
    content: text,
    personality: kind === "character" ? (fields.personality ?? "") : "",
    keywords: (fields.keywords ?? "")
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean),
    ...(kind === "character" && LOOSE_CHARACTER.includes(normalType(fields.type ?? "")) ? { loose: true } : {}),
  };
}

/** Whether two cards are the same card: same type and title, or the one premise, genre, persona or opening. */
export const sameCard = (a: Pick<CampaignCard, "kind" | "title">, b: Pick<CampaignCard, "kind" | "title">) =>
  a.kind === b.kind && (SINGLE.includes(a.kind) || a.title.trim().toLowerCase() === b.title.trim().toLowerCase());

/**
 * Where a written card lands. A card typed just "character" when the campaign
 * already has a main character, and isn't one of them, is a side character.
 * A card written again under the other role (a main character rewritten as a
 * side one, or the other way) replaces the old one, so a name is never in
 * both lists.
 */
export function placeCard(existing: Pick<CampaignCard, "kind" | "title">[], card: WrittenCard): Omit<CampaignCard, "id"> {
  const { loose, ...rest } = card;
  const mains = existing.filter((c) => c.kind === "character");
  if (!loose || !mains.length || mains.some((m) => m.title.trim().toLowerCase() === card.title.trim().toLowerCase())) return rest;
  const content = rest.personality.trim() ? `${rest.content}\nPersonality: ${rest.personality.trim()}` : rest.content;
  return { ...rest, kind: "npc", content, personality: "", keywords: rest.keywords.length ? rest.keywords : [rest.title] };
}

/**
 * Adds newly written cards to the campaign. A card with the same type and title
 * (or a second main character, premise or opening) replaces the old one in place.
 */
export function mergeCards(existing: CampaignCard[], incoming: WrittenCard[], makeId: () => string): CampaignCard[] {
  const out = [...existing];
  for (const written of incoming) {
    const card = placeCard(out, written);
    let i = out.findIndex((c) => sameCard(c, card));
    // The same character under the other role moves to the new one.
    if (i < 0 && roleOf(card)) i = out.findIndex((c) => roleOf(c) && c.title.trim().toLowerCase() === card.title.trim().toLowerCase());
    if (i >= 0) out[i] = { ...card, id: out[i]!.id };
    else out.push({ ...card, id: makeId() });
  }
  return out;
}

export function builderSystemPrompt(cards: CampaignCard[]): string {
  const kinds = [
    `- main_character: a main character, sent in full with every reply. Optional: without one, a Narrator tells the story and plays everyone. A story can have several main characters, and none of them leads: they share the story as equals. The title is their name; add a "personality:" line; the content says who they are, how they look, what they want (up to ${LIMITS["character.description"]} characters). The player decides at the end whether to talk to the main characters (the model plays them) or to play as the first one (they become the player's own character).`,
    `- persona: the player's own character, the one they play. Optional: without one, the player plays their default persona. The title is their name; the content says who they are, how they look, their background and what they want, in third person, in about ${PERSONA_TARGET} characters at most. Leave out personality, speech and inner thoughts, because the player decides what their character says, thinks and does, and the persona is sent with every reply. Write {{user}} for them in other cards. It is saved to the player's personas, so they can reuse it.`,
    `- genre: the story's genre: its tropes, prose style and pacing, as short guidance for the storyteller, not plot. One per campaign, sent with every reply, so keep it brief (up to ${LIMITS.genre}). Base it on one of ${STARTER_GENRES.map((g) => g.title).join(", ")}, or a blend, shaped to this campaign; the title is the genre's name, such as "Cozy mystery".`,
    `- premise: the story's setup and tone: who, where, and what's at stake. One per campaign (up to ${LIMITS.premise}). The genre has its own card, so don't repeat it here.`,
    `- opening: the opening scene, the story's first message. Written as the storyteller would write it, addressed to the player's character as "you", ending at a moment where the player can act (up to ${LIMITS["character.firstMessage"]}).`,
    `- location: a place the story can be in. The first location is where the story starts (up to ${LIMITS.location}).`,
    `- side_character: someone the story can bring in, sent only when their name comes up, so keep them short: who they are, how they look, how they act, what they want (up to ${LIMITS.npc}). Anyone who isn't a main_character or the player's persona is a side_character. To move a character between main and side, write them again under the other type with the same title.`,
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
    `- Once a main_character exists, explain the two ways to start, once (with several main characters, "Play as" means the first one, and the others stay main characters): "Start talking to <name>" (the model plays them, the usual way) or "Play as <name>" (they become the player's own character, and a Narrator tells the story). If the player leans toward playing as them, warn them plainly that a full main character card is less efficient as their own character, and why: everything sent about the player's character is sent with every single reply, so a long description takes up room in the model's context window (its limited working memory) that would otherwise hold the story so far, and the more detail the model has about the player's character, the more it tends to speak and act for them. Tell them LAISEE handles this by having the model summarize the card into a short persona of about ${PLAY_AS_LIMIT} characters (looks, background and what they want, rather than personality and speech), which they can edit later under Narrative cards. If they'd rather play someone new, offer to write a short persona card instead.`,
    "- After each card, suggest what the campaign still needs: a genre, a premise, a starting location, an opening scene, perhaps a main character or two, a side character, or a persona for the player to play. When it has those, tell the player they can start: with the Create campaign button, or, once there is a main_character, with 'Start talking to <name>' or 'Play as <name>'.",
  ];
  if (cards.length) {
    lines.push("", "Cards written so far (the player may have edited or deleted some since; these versions are current, and a card missing from this list was deleted, so don't write it again unless the player asks):");
    for (const c of cards) {
      const extra = c.kind === "character" && c.personality ? `\npersonality: ${c.personality}` : "";
      lines.push(`[${c.kind === "character" ? "main_character" : c.kind === "npc" ? "side_character" : c.kind}] ${c.title}${extra}\n${c.content}`);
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
export function builderTurns(draft: CampaignDraft, contextSize: number, maxTokens: number): ChatTurn[] {
  const system = builderSystemPrompt(draft.cards);
  let budget = contextSize - maxTokens - estimateTokens(system) - 64;
  const history: ChatTurn[] = [];
  for (let i = draft.messages.length - 1; i >= 0; i--) {
    const m = draft.messages[i]!;
    const cost = estimateTokens(m.content) + 4;
    if (cost > budget && history.length) break;
    budget -= cost;
    history.unshift({ role: m.role, content: m.content });
  }
  // Some chat templates insist the conversation opens with the player.
  while (history[0]?.role === "assistant") history.shift();
  return [{ role: "system", content: system }, ...history];
}

const KEYWORD_TYPES: CardType[] = ["lore", "npc", "item", "custom"];

/** Most of a main character's description kept when the player plays as them. */
export const PLAY_AS_LIMIT = PERSONA_TARGET;

export interface CampaignPlan {
  title: string;
  /** The first main character, who opens with the opening scene. */
  character: Omit<Character, "id"> | null;
  /** The other main characters, in order. */
  mains: Omit<Character, "id">[];
  cards: Omit<NarrativeCard, "id">[];
  opening: string;
  /** Index in `cards` of the location the story starts in. */
  startIndex: number | null;
  /** The player's own character, from a persona card. */
  persona: { name: string; description: string } | null;
}

/** Turns the campaign's cards into what gets saved: a character (if any), narrative cards and the opening. */
export function campaignPlan(cards: CampaignCard[]): CampaignPlan {
  const allMains = cards.filter((c) => c.kind === "character" && c.title.trim());
  const main = allMains[0];
  const premise = cards.find((c) => c.kind === "premise");
  const opening = cards.find((c) => c.kind === "opening")?.content.trim() ?? "";
  const persona = cards.find((c) => c.kind === "persona" && c.title.trim() && c.content.trim());
  const narrative = cards.filter(
    (c): c is CampaignCard & { kind: CardType } => c.kind !== "character" && c.kind !== "opening" && c.kind !== "persona" && !!c.title.trim(),
  );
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
    persona: persona ? { name: persona.title.trim(), description: asUser(persona.content.trim()) } : null,
  };
}

/** A main character card as the character it's saved as. */
function asCharacter(c: CampaignCard, firstMessage: string): Omit<Character, "id"> {
  return {
    name: c.title.trim(),
    description: c.content.trim(),
    personality: c.personality.trim(),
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

export interface PlayAsPlan {
  title: string;
  /** The main character, as the player's own persona. */
  persona: { name: string; description: string };
  /** True when the description was longer than PLAY_AS_LIMIT and was cut at a sentence. */
  shortened: boolean;
  /** The main character in full, for the model to summarize into the persona. */
  source: PersonaSource;
  cards: Omit<NarrativeCard, "id">[];
  opening: string;
  startIndex: number | null;
}

/**
 * "Play as": the main character becomes the player's persona, keeping only the
 * name and a short description (everything about the player's character is sent
 * with every reply, and detail invites the model to speak for them). The Narrator
 * tells the story, and the cards' {{char}} now means the player.
 */
export function playAsPlan(cards: CampaignCard[]): PlayAsPlan | null {
  const plan = campaignPlan(cards);
  if (!plan.character) return null;
  const description = asUser(plan.character.description);
  const short = shortenAtSentence(description, PLAY_AS_LIMIT);
  const premise = cards.some((c) => c.kind === "premise");
  return {
    title: premise ? plan.title : `Playing as ${plan.character.name}`,
    persona: { name: plan.character.name, description: short },
    shortened: short !== description.trim(),
    source: { name: plan.character.name, description: plan.character.description, personality: plan.character.personality },
    cards: plan.cards.map((c) => ({ ...c, content: asUser(c.content) })),
    opening: asUser(plan.opening),
    startIndex: plan.startIndex,
  };
}

/** What the campaign still lacks, as short notes for the side pane. */
export function missingParts(cards: CampaignCard[]): string[] {
  const has = (k: CampaignKind) => cards.some((c) => c.kind === k);
  const out: string[] = [];
  if (!has("genre")) out.push("No genre yet: the story's tropes, style and pacing.");
  if (!has("premise")) out.push("No premise yet: the story's setup and tone.");
  if (!has("location")) out.push("No location yet: where the story starts.");
  if (!has("opening")) out.push("No opening scene: you'll write the first message yourself.");
  if (!has("character")) out.push("No main character: the Narrator will tell the story.");
  return out;
}
