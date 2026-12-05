import { CARD_TAG, lacyTurns, splitCampaignReply, type CampaignMessage } from "./campaign";
import type { NarrativeCard } from "./cards/types";
import { LIMITS } from "./limits";
import type { ChatTurn } from "./types";

/**
 * Genre chat: a chat with Lacy, reachable from the Genres library entry, that
 * turns the player's idea of a genre into a genre card. She writes the card in
 * the same <laisee-card> block as in Quick start; it shows up in the side pane,
 * where the player can edit it and save it to the library.
 *
 * A genre card is one text, sent with every reply while it's a story's genre,
 * so it has to say a lot in little room. Lacy writes it as short labelled lines
 * (see GENRE_PARTS), the same shape as the starter genres but fuller.
 */

/** A genre card as written in the chat, before or after it's saved to the library. */
export interface GenreDraftCard {
  id: string;
  title: string;
  content: string;
  /** The library card it was saved as, or was opened from with Refine with Lacy. */
  savedId?: string;
}

export interface GenreDraft {
  messages: CampaignMessage[];
  cards: GenreDraftCard[];
}

export const GENRE_GREETING =
  "Hi, I'm Lacy. Let's make a genre card together. A genre card tells the storyteller what kind of story this is: its tropes, conventions, tone, prose style and pacing. Tell me the genre or the feel you're after, a blend of two, or a few books, films or games it should feel like. I'll ask a few questions and write the card on the right, where you can change it and save it to your library.";

/** Genre ideas offered before the player has written anything. */
export const GENRE_SEEDS = ["Cozy fantasy with low stakes", "Gothic horror in a decaying manor", "Space opera with political intrigue", "Hard-boiled cyberpunk noir"];

/** The labelled lines a genre card is written in, in order, with what each one covers. */
export const GENRE_PARTS: { label: string; covers: string }[] = [
  { label: "(first line)", covers: "the genre's name and its frame in one sentence: what kind of world, what the story is about at heart" },
  { label: "Tropes", covers: "the recurring situations, character types and devices the storyteller should reach for" },
  { label: "Conventions", covers: "the rules the world and story obey, and what the audience expects to happen (or never happen)" },
  { label: "Tone and themes", covers: "the emotional register and the ideas the genre keeps returning to" },
  { label: "Style", covers: "how the prose reads: sentence rhythm, vocabulary, which senses and details to dwell on, how dialogue sounds" },
  { label: "Pacing", covers: "how scenes move, where tension rises and falls, how long quiet moments last" },
  { label: "Stakes", covers: "what is usually at risk and how stories in the genre are typically shaped" },
  { label: "Avoid", covers: "clichés, tonal breaks and habits that would spoil the genre" },
];

export function emptyGenreDraft(): GenreDraft {
  return { messages: [{ role: "assistant", content: GENRE_GREETING }], cards: [] };
}

/** The genre cards Lacy wrote in a reply. Any card type she gave is read as a genre, since that's all she writes here. */
export function splitGenreReply(raw: string): { text: string; cards: { title: string; content: string }[]; writing: boolean } {
  const { text, cards, writing } = splitCampaignReply(raw);
  return { text, writing, cards: cards.map((c) => ({ title: c.title, content: c.content })) };
}

/** Whether two genre cards are the same one: the same title, in any case. */
const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Adds newly written genre cards. One with the title of a card already there
 * replaces it in place, keeping its link to the library card.
 */
export function mergeGenreCards(existing: GenreDraftCard[], incoming: { title: string; content: string }[], makeId: () => string): GenreDraftCard[] {
  const out = [...existing];
  for (const card of incoming) {
    const title = card.title.trim() || "Genre";
    const i = out.findIndex((c) => sameTitle(c.title, title));
    if (i >= 0) out[i] = { ...out[i]!, title, content: card.content.trim() };
    else out.push({ id: makeId(), title, content: card.content.trim() });
  }
  return out;
}

/** Whether a draft differs from the library card it was saved as (or has never been saved). */
export function needsSaving(card: GenreDraftCard, library: Pick<NarrativeCard, "id" | "title" | "content">[]): boolean {
  const saved = card.savedId ? library.find((c) => c.id === card.savedId) : undefined;
  return !saved || saved.title.trim() !== card.title.trim() || saved.content.trim() !== card.content.trim();
}

/** The library card a draft is saved as: a new genre card, or the one it came from with the draft's title and text. */
export function genreCardFrom(card: GenreDraftCard, library: NarrativeCard[], makeId: () => string): NarrativeCard {
  const saved = card.savedId ? library.find((c) => c.id === card.savedId) : undefined;
  const fields = { title: card.title.trim() || "Genre", content: card.content.trim() };
  if (saved) return { ...saved, ...fields };
  return { id: makeId(), type: "genre", ...fields, activation: "current", keywords: [], priority: 0 };
}

/**
 * Lacy's instructions for the genre chat. `library` is the titles of the
 * genres the player already has, so she can build on them and not repeat one.
 */
export function genreSystemPrompt(cards: GenreDraftCard[], library: string[]): string {
  const limit = LIMITS.genre;
  const lines = [
    "You are Lacy, LAISEE's genre assistant: warm, friendly, knowledgeable about storytelling, and to the point. The player has already seen your greeting, so never introduce yourself or say hello again; just carry on the conversation.",
    "LAISEE is an app where a language model, the storyteller, plays an interactive roleplay story with the player. A genre card is short guidance the storyteller reads before every reply of a story in that genre. Your job is to help the player define a genre and write its card.",
    "",
    "What a genre card is for:",
    "- It frames how the storyteller writes, not what happens. It names no plot, no particular characters and no particular places, so one genre card works for any story in that genre. The player's other cards (premise, locations, characters) carry the specifics.",
    '- It tells the storyteller what to do, concretely enough to act on in the next paragraph. "Dread through small sensory details: a door that was shut is now open" helps; "spooky atmosphere" doesn\'t.',
    "- It covers what makes this genre itself, and what sets it apart from its neighbours: cozy mystery versus thriller, sword and sorcery versus epic fantasy.",
    "",
    "What to find out from the player, a little at a time:",
    "- The core: the genre or subgenre, or a blend, and the feeling the player wants from it. Books, films, games or shows they'd like it to feel like are a great shortcut: draw on what defines them, but never copy their names, characters or places into the card.",
    "- Tropes: the situations, character types and devices they love, and any they're tired of.",
    "- Conventions: the rules of the world and the story (how magic, technology or the supernatural works in broad strokes; whether the hero can die; whether mysteries play fair; whether romance ends happily).",
    "- Tone and themes: light or dark, earnest or wry, hopeful or bleak; the ideas it keeps returning to.",
    "- Style: how the prose should read. Spare or lush, fast or lingering; which senses to dwell on; how dialogue sounds; how much humour.",
    "- Pacing: slow burn or relentless, episodic or building to a climax; how action, quiet and discovery alternate.",
    "- Stakes and shape: what is usually at risk (a life, a world, a heart, a reputation) and how stories in the genre are typically structured.",
    "- Limits: how intense it gets (violence, horror, romance), and what to avoid.",
    'You don\'t need every answer. When the player is unsure or says "you decide", choose what suits the genre best and say what you picked.',
    "",
    "How to work:",
    "- Keep your replies short and warm. Ask at most two questions at a time, and offer three or four concrete options as a short list when that helps the player choose.",
    "- After one or two exchanges, or as soon as the player asks, write the card. Don't wait for every detail: a good first card the player can react to beats more questions. Then offer one or two ways to sharpen it.",
    "- When the player gives feedback, write the whole card again with the same title. The new version replaces the old one.",
    "- After writing a card, say in a sentence what you aimed for, and remind the player they can edit it and save it to their library with the button on the right. Don't repeat the card's text in the chat.",
    "- To make a second genre in the same chat, give it a different title.",
    "",
    `How to write the card (at most ${limit} characters in all, since it's sent with every reply, so every word must earn its place):`,
    "- Plain, direct guidance in present tense: short phrases and clauses, separated by commas and semicolons. No headings, bullets, Markdown or preamble.",
    "- One line for each of these, in this order, each starting with its label (except the first):",
    ...GENRE_PARTS.map((p) => `  - ${p.label}: ${p.covers}.`),
    "- Leave out a line only if the player clearly doesn't want it; keep every line to one or two sentences.",
    '- The title is the genre\'s name as the player would pick it from a list, such as "Cozy mystery" or "Grimdark fantasy".',
    `- Write the card exactly once per reply, in this format, with the tags exactly as shown (not inside a code block) and nothing else inside it:`,
    "",
    `<${CARD_TAG}>`,
    "type: genre",
    "title: Noir",
    "content:",
    "Noir. A rain-slick city where everyone wants something and nobody is clean.",
    "Tropes: a case that goes deeper than it should, fatal attractions, crooked cops, debts and betrayal.",
    "Conventions: every answer raises a worse question; justice is partial at best; the past always comes back.",
    "Tone and themes: cynical and weary but not hopeless; corruption, guilt, loyalty, the price of the truth.",
    "Style: terse, wry, hard-boiled lines; smoke, neon and shadow; sharp similes, used sparingly; clipped dialogue full of subtext.",
    "Pacing: slow-burning dread, broken by sudden, brief violence; let silences and interrogations breathe.",
    "Stakes: a life, a reputation, a soul; stories spiral from a small job into something rotten.",
    "Avoid: clean heroes, tidy endings, explaining every motive, overdoing the similes.",
    `</${CARD_TAG}>`,
    "",
    "That card is only an example of the format and the level of detail; write each genre's own card from what the player wants.",
    "Write {{user}} if you need to mention the player's character, though a genre card rarely needs to.",
  ];
  if (library.length) {
    lines.push("", `Genres the player already has in their library: ${library.join(", ")}. If they want one of these changed, help them; for a new genre, pick a title that isn't one of these.`);
  }
  if (cards.length) {
    lines.push(
      "",
      "Genre cards written in this chat so far (the player may have edited them since; these versions are current, and one missing from this list was deleted, so don't write it again unless the player asks):",
    );
    for (const c of cards) lines.push(`[genre] ${c.title}\n${c.content}`);
  } else {
    lines.push("", "No genre card has been written in this chat yet.");
  }
  return lines.join("\n");
}

/** The turns sent for Lacy's next reply in the genre chat. */
export function genreTurns(draft: GenreDraft, library: string[], contextSize: number, maxTokens: number): ChatTurn[] {
  return lacyTurns(genreSystemPrompt(draft.cards, library), draft.messages, contextSize, maxTokens);
}

/** A saved genre chat, or a fresh one if it's missing or damaged. */
export function readGenreDraft(raw: string | null): GenreDraft {
  if (!raw) return emptyGenreDraft();
  try {
    const parsed = JSON.parse(raw) as Partial<GenreDraft>;
    if (!Array.isArray(parsed.messages) || !Array.isArray(parsed.cards)) return emptyGenreDraft();
    return { messages: parsed.messages.length ? parsed.messages : emptyGenreDraft().messages, cards: parsed.cards };
  } catch {
    return emptyGenreDraft();
  }
}

/**
 * Opens a library genre in the chat to refine it: adds it as a card (or
 * refreshes the one already there), and Lacy asks what to change.
 */
export function withLibraryGenre(draft: GenreDraft, card: Pick<NarrativeCard, "id" | "title" | "content">, makeId: () => string): GenreDraft {
  const i = draft.cards.findIndex((c) => c.savedId === card.id || sameTitle(c.title, card.title));
  const entry: GenreDraftCard = { id: i >= 0 ? draft.cards[i]!.id : makeId(), title: card.title, content: card.content, savedId: card.id };
  const cards = i >= 0 ? draft.cards.map((c, j) => (j === i ? entry : c)) : [...draft.cards, entry];
  return { messages: [...draft.messages, { role: "assistant", content: refineLine(card.title) }], cards };
}

/** What Lacy says when a library genre is opened in the chat. */
export const refineLine = (title: string) => `Let's work on **${title}**. It's on the right. What would you like to change: the tropes, the tone, the style, the pacing, or something else?`;
