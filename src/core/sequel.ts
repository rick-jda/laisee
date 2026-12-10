/**
 * Sequels: carrying a finished campaign's world into a new one.
 *
 * A sequel is a new story with its own campaign ID. The cards and characters
 * it shares with the original are not copied or changed: what happened to
 * them in the original goes into a new Campaign-Specific Details entry on
 * each one that names only the sequel's ID (see core/campaignDetails). The
 * original keeps playing exactly as before, and the sequel sees the world as
 * the original left it.
 *
 * This module holds the pure parts of the autofill: who and what gets an
 * entry, the prompt that writes one from the original's chronicle, recap and
 * closing messages, and tidying the model's answer; and the sequel's own
 * "Previously on…", relationships and open threads cards (see SEQUEL_PARTS).
 */
import { addCampaignTo, detailsFor, normalizeCampaignId, type CampaignDetail } from "./campaignDetails";
import { outdatedIds, type ChronicleEntry } from "./chronicle";
import { matchesKeywords } from "./keywords";
import { fillMacros } from "./macros";
import type { CardType } from "./cards/types";
import type { ChatTurn } from "./types";

/** One entry is at most this long, as when typed in the editor (limits: character.campaignDetails). */
export const SEQUEL_DETAIL_LIMIT = 1500;
/** At most this many of the original's chronicle entries go into one subject's prompt, newest kept. */
export const SEQUEL_ENTRY_CAP = 40;
/** The original's last messages, for where things stand at the end, cut to about this many characters. */
export const SEQUEL_ENDING_CHARS = 2400;
/** What the model answers when nothing in the original touched the subject. */
export const NOTHING_CHANGED = "NOTHING";

export type SequelRole = "main" | "side" | "player";

/** A character or card of the original that the sequel carries over. */
export interface SequelSubject {
  /** The character's or card's id. */
  id: string;
  kind: "character" | CardType;
  /** The character's name or the card's title. */
  name: string;
  /** Its own text (a character's description, a card's content), so the entry doesn't repeat it. */
  text: string;
  /** A card's keywords, so chronicle entries that mention it are found. */
  keywords?: string[];
  /** A character's role in the original. */
  role?: SequelRole;
  /** Its existing details for the original campaign, if any: what was already true there. */
  campaignDetails?: CampaignDetail[];
}

/** What the original story left behind. */
export interface SequelSource {
  title: string;
  /** The original's campaign ID. */
  campaignId: string;
  playerName: string;
  /** The story's main character, whom {{char}} means in a card's text. */
  mainName?: string;
  /** The running recap of the branch the sequel follows, or empty. */
  recap: string;
  /** Chronicle entries along that branch, oldest first. */
  entries: ChronicleEntry[];
  /** The branch's messages, oldest first; only the last few are used. */
  messages: { speaker: string; text: string }[];
}

/** Characters who carry the story, and the premise, always get an entry; the rest only when the original touched them. */
export function alwaysFilled(s: Pick<SequelSubject, "kind" | "role">): boolean {
  return s.kind === "premise" || (s.kind === "character" && (s.role === "main" || s.role === "player"));
}

/** Words that pick out the subject in the chronicle: its name, a character's first name, a card's keywords. */
function namesOf(s: SequelSubject): string[] {
  const name = s.name.trim();
  const first = name.split(/\s+/)[0] ?? "";
  // "The Guild" is found by "Guild" too; a lone article is never a name.
  const bare = name.replace(/^(the|a|an)\s+/i, "");
  return [...new Set([name, bare, s.kind === "character" && first.length > 2 && !/^(the|a|an)$/i.test(first) ? first : "", ...(s.keywords ?? [])].map((x) => x.trim()).filter(Boolean))];
}

/** The original's chronicle entries about the subject, still true, oldest first: tied to it, or naming it. */
export function entriesAbout(s: SequelSubject, entries: ChronicleEntry[]): ChronicleEntry[] {
  const outdated = outdatedIds(entries);
  const names = namesOf(s);
  return entries.filter((e) => !outdated.has(e.id) && (e.cardIds.includes(s.id) || matchesKeywords(e.summary, names) || matchesKeywords(e.keywords.join(", "), names)));
}

/** Whether the autofill writes an entry for the subject: it always does for the leads, else only when the original mentions it. */
export function needsSequelDetail(s: SequelSubject, src: SequelSource): boolean {
  if (alwaysFilled(s)) return true;
  if (entriesAbout(s, src.entries).length) return true;
  return matchesKeywords(src.recap, namesOf(s));
}

/** The end of the original: its last messages, within SEQUEL_ENDING_CHARS. */
export function endingOf(messages: SequelSource["messages"]): string {
  const out: string[] = [];
  let used = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    const line = `${m.speaker}: ${m.text.trim()}`;
    if (!m.text.trim()) continue;
    if (used + line.length > SEQUEL_ENDING_CHARS) {
      if (!out.length) out.unshift(`${m.speaker}: …${m.text.trim().slice(-(SEQUEL_ENDING_CHARS - m.speaker.length - 4))}`);
      break;
    }
    out.unshift(line);
    used += line.length;
  }
  return out.join("\n\n");
}

const WHAT: Record<string, string> = {
  character: "what became of them: their plotline in brief, how they changed, injuries, what they gained or lost, what they know, who they are to the others now, and their unfinished business",
  location: "what became of the place: damage, who holds it now, what changed there, and what is still unresolved there",
  lore: "how these facts of the world changed: factions risen or fallen, secrets revealed, laws or magic that work differently now",
  item: "what became of the item: who has it now, whether it was used, damaged, lost or changed, and what it is known to do",
  premise: "where the story's setup stands now: what was resolved, what is still open, and how the situation has changed",
  genre: "how the story's tone and genre have shifted, if at all",
  rule: "how this rule of the story was changed by what happened, if at all",
};

function roleWords(s: SequelSubject): string {
  if (s.kind !== "character") return `the ${s.kind === "custom" ? "card" : `${s.kind} card`} "${s.name}"`;
  if (s.role === "player") return `${s.name}, the character the player plays`;
  if (s.role === "main") return `${s.name}, a main character`;
  return `${s.name}, a side character`;
}

/**
 * The prompt that writes one subject's entry for the sequel: what is true of
 * it at the sequel's start because of what happened in the original.
 */
export function sequelDetailTurns(s: SequelSubject, src: SequelSource, sequelTitle: string): ChatTurn[] {
  const about = entriesAbout(s, src.entries).slice(-SEQUEL_ENTRY_CAP);
  const words = Math.round(SEQUEL_DETAIL_LIMIT / 7);
  const system = [
    `A roleplay story, "${src.title}", has ended, and a sequel, "${sequelTitle.trim() || "the sequel"}", continues it.`,
    `Write the sequel's campaign-specific details for ${roleWords(s)}: ${WHAT[s.kind] ?? "what changed about it and what happened to it"}.`,
    "They are added after its own description in the sequel only, so don't repeat the description: write only what the original story changed or added.",
    "Keep what still matters going forward; leave out small moments. Where the story contradicts the description, the story is true.",
    "Past tense for what happened, present tense for how things stand now. Use names, not pronouns. Plain prose, no headings or lists.",
    `At most ${words} words.`,
    s.kind === "character" && s.role !== "player"
      ? "Write about the character from the outside, as a description; no dialogue."
      : "No dialogue.",
    `If nothing in the story involved or changed it, reply with the single word ${NOTHING_CHANGED}.`,
    "Reply with the details only.",
  ].join("\n");
  // {{char}} in a character's own text is them; on a card it's the story's main character.
  const fill = (t: string) => fillMacros(t, { char: s.kind === "character" ? s.name : src.mainName || "the main character", user: src.playerName || "the player" });
  const own = detailsFor(s.campaignDetails, src.campaignId).map(fill);
  const ending = endingOf(src.messages);
  const user = [
    `${s.kind === "character" ? "Character" : "Card"}: ${s.name}`,
    `Player character: ${src.playerName || "the player"}`,
    "",
    "Its description:",
    fill(s.text).trim() || "(none)",
    ...(own.length ? ["", `Already true of it in "${src.title}":`, ...own] : []),
    "",
    "Story recap:",
    src.recap.trim() || "(none)",
    "",
    "What happened involving it, oldest first:",
    ...(about.length ? about.map((e) => `- ${e.summary}`) : ["(nothing recorded)"]),
    ...(ending ? ["", "How the story ended:", ending] : []),
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/** Tidies the model's answer: no fences, labels or headings, within the limit; NOTHING (or nothing) is empty. */
export function cleanSequelDetail(raw: string, name = ""): string {
  let out = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```[a-z]*\n?/gi, "")
    .replace(/^\s*#+\s.*$/gm, "")
    .replace(/^\s*(campaign[- ]specific\s+)?details\s*(for\s+[^:\n]+)?:\s*/i, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (name.trim()) out = out.replace(new RegExp(`^${escapeRe(name.trim())}\\s*:\\s*`, "i"), "").trim();
  if (!out || new RegExp(`^\\W*${NOTHING_CHANGED}\\W*$`, "i").test(out) || /^nothing (changed|happened)\W*$/i.test(out)) return "";
  if (out.length <= SEQUEL_DETAIL_LIMIT) return out;
  const cut = out.slice(0, SEQUEL_DETAIL_LIMIT);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));
  return end > SEQUEL_DETAIL_LIMIT / 2 ? cut.slice(0, end + 1) : `${cut.slice(0, SEQUEL_DETAIL_LIMIT - 1).trimEnd()}…`;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** One subject's written entry for the sequel, as the player reviews it. Empty text adds nothing. */
export interface SequelDetailDraft {
  subjectId: string;
  kind: SequelSubject["kind"];
  name: string;
  text: string;
  /** The model said nothing changed, or the original never mentioned it. */
  unchanged?: boolean;
  /** Writing it failed; the reason. */
  error?: string;
}

/** The subject's entries with the sequel's new one added (nothing changes when the text is empty). */
export function withSequelDetail(entries: CampaignDetail[] | undefined, sequelCampaignId: string, text: string, makeId: () => string): CampaignDetail[] {
  const id = normalizeCampaignId(sequelCampaignId);
  if (!id || !text.trim()) return entries ?? [];
  return addCampaignTo(entries, id, [], text.trim().slice(0, SEQUEL_DETAIL_LIMIT), makeId);
}

/** A sequel's title from the original's: "The Drowned Bell" becomes "The Drowned Bell II", "… II" becomes "… III". */
export function sequelTitle(title: string): string {
  const t = title.trim() || "Untitled";
  const numerals = ["II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  const m = t.match(/^(.*\S)\s+(II|III|IV|V|VI|VII|VIII|IX|X)$/);
  if (m) {
    const next = numerals[numerals.indexOf(m[2]!) + 1];
    if (next) return `${m[1]} ${next}`;
  }
  const n = t.match(/^(.*\S)\s+(\d+)$/);
  if (n) return `${n[1]} ${Number(n[2]) + 1}`;
  return `${t} II`;
}

/**
 * Everyone and everything the sequel carries over, in the order the player
 * reviews them: main characters, the player's character, side characters,
 * then the attached cards by type. The Narrator, side characters' cast
 * cards (which stand for characters already listed) and an earlier sequel's
 * own recap, relationships and open threads cards are left out.
 */
export function sequelSubjects(input: {
  mainId: string | null;
  playerId: string | null;
  cast: { characterId: string; role?: "main" }[];
  characters: { id: string; name: string; description: string; side?: string; campaignDetails?: CampaignDetail[] }[];
  /** The original's attached cards. */
  cards: { id: string; type: CardType; title: string; content: string; keywords: string[]; cast?: boolean; sequelPart?: string; campaignDetails?: CampaignDetail[] }[];
  isNarrator: (id: string) => boolean;
}): SequelSubject[] {
  const out: SequelSubject[] = [];
  const seen = new Set<string>();
  const person = (id: string | null, role: SequelRole) => {
    if (!id || seen.has(id) || input.isNarrator(id)) return;
    const c = input.characters.find((x) => x.id === id);
    if (!c) return;
    seen.add(id);
    out.push({ id, kind: "character", name: c.name, text: c.description.trim() || c.side?.trim() || "", role, ...(c.campaignDetails?.length ? { campaignDetails: c.campaignDetails } : {}) });
  };
  person(input.mainId, "main");
  for (const e of input.cast) if (e.role === "main") person(e.characterId, "main");
  person(input.playerId, "player");
  for (const e of input.cast) if (e.role !== "main") person(e.characterId, "side");
  const order: CardType[] = ["premise", "location", "lore", "item", "custom", "rule", "genre"];
  // A sequel's own recap, relationships and open threads are written afresh, not given details.
  const cards = input.cards.filter((c) => !c.cast && !c.sequelPart && c.type !== "npc" && !seen.has(c.id));
  for (const type of order)
    for (const c of cards.filter((x) => x.type === type)) {
      seen.add(c.id);
      out.push({ id: c.id, kind: c.type, name: c.title, text: c.content, keywords: c.keywords, ...(c.campaignDetails?.length ? { campaignDetails: c.campaignDetails } : {}) });
    }
  return out;
}

/*
 * Carried into the sequel as cards of its own: the story so far, where each
 * pair of characters stands, and the plot hooks left open. Each is written
 * from the original's chronicle, recap and ending, reviewed beside the
 * per-card entries, and saved as a new always-sent card attached to the
 * sequel only, so the original never sees it.
 */

export const SEQUEL_PARTS = ["recap", "relationships", "threads"] as const;
export type SequelPart = (typeof SEQUEL_PARTS)[number];

export const SEQUEL_PART_INFO: Record<SequelPart, { label: string; hint: string; limit: number; title: (original: string) => string }> = {
  recap: {
    label: "Previously on…",
    hint: "The story so far, told in a few paragraphs. Sent with every reply and shown at the top of the sequel for you to read.",
    limit: 1500,
    title: (o) => `Previously on ${o.trim() || "the story"}`,
  },
  relationships: {
    label: "Relationships",
    hint: "One line per pair of characters: where they stand with each other at the end of the original. Sent with every reply.",
    limit: 1500,
    title: (o) => `Relationships after ${o.trim() || "the story"}`,
  },
  threads: {
    label: "Open threads",
    hint: "Plot hooks, promises and mysteries the original left open, for the story to pick up. Sent with every reply.",
    limit: 1200,
    title: (o) => `Open threads from ${o.trim() || "the story"}`,
  },
};

/** At most this many chronicle entries go into a part's prompt, newest kept. */
export const SEQUEL_PART_ENTRY_CAP = 80;

/** The people whose relationships the ledger covers: the main characters, the player's character and the side characters. */
export function ledgerPeople(subjects: SequelSubject[]): string[] {
  return [...new Set(subjects.filter((s) => s.kind === "character").map((s) => s.name.trim()).filter(Boolean))];
}

const PART_ASK: Record<SequelPart, (words: number) => string[]> = {
  recap: (words) => [
    'Write the "Previously on…" recap that opens the sequel: the story so far, so a reader who forgot it (and the model writing the sequel) knows what happened.',
    "Tell the main events in order, the turning points and how it ended. Name who did what. Leave out small moments.",
    "Past tense, plain prose in two to four short paragraphs, no headings or lists. No dialogue.",
    `At most ${words} words.`,
  ],
  relationships: (words) => [
    "Write the relationship ledger for the sequel: where each pair of characters stands with each other at the end of the story.",
    'One line per pair whose relationship the story shaped, in the form "- Name and Name: how things stand", for example "- Wren and Ash: Wren trusts Ash and owes Ash a debt for the rescue at the docks."',
    "Cover trust, debts, promises, grudges, romance, rivalry and secrets kept from each other. Use names, never \"you\". Only pairs from the list of characters; skip pairs the story never brought together.",
    `At most ${words} words in all.`,
  ],
  threads: (words) => [
    "List the open threads the story leaves for the sequel: unresolved plot hooks, promises not yet kept, debts owed, mysteries not yet solved, enemies still at large.",
    'One line each, starting with "- ", most pressing first. Say what is open and who it concerns, in the present tense. Leave out anything the story resolved.',
    `At most ${words} words in all.`,
  ],
};

/**
 * The prompt that writes one of the sequel's own cards from the original:
 * its recap, chronicle (still-true entries, oldest first) and ending. When
 * the original was itself a sequel, the cards it was given are passed as
 * `carried` so the saga's earlier history isn't lost.
 */
export function sequelPartTurns(part: SequelPart, src: SequelSource, sequelTitle: string, people: string[], carried = ""): ChatTurn[] {
  const info = SEQUEL_PART_INFO[part];
  const outdated = outdatedIds(src.entries);
  const entries = src.entries.filter((e) => !outdated.has(e.id)).slice(-SEQUEL_PART_ENTRY_CAP);
  const system = [
    `You write the bridge between a finished roleplay story, "${src.title}", and its sequel, "${sequelTitle.trim() || "the sequel"}".`,
    ...PART_ASK[part](Math.round(info.limit / 7)),
    "Where the story's events and the recap disagree, the latest events are true.",
    part === "recap" ? "Reply with the recap only." : `If there is nothing of the kind, reply with the single word ${NOTHING_CHANGED}. Otherwise reply with the lines only.`,
  ].join("\n");
  const ending = endingOf(src.messages);
  const fill = (t: string) => fillMacros(t, { char: src.mainName || "the main character", user: src.playerName || "the player" });
  const user = [
    `Player character: ${src.playerName || "the player"}`,
    ...(people.length ? [`Characters: ${people.join(", ")}`] : []),
    ...(carried.trim() ? ["", `From before "${src.title}" (it was itself a sequel):`, fill(carried.trim())] : []),
    "",
    "Story recap:",
    src.recap.trim() || "(none)",
    "",
    "What happened, oldest first:",
    ...(entries.length ? entries.map((e) => `- ${e.summary}`) : ["(nothing recorded)"]),
    ...(ending ? ["", "How the story ended:", ending] : []),
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/** Tidies a part the model wrote: no fences or headings; list lines start with "- "; within its limit; NOTHING is empty. */
export function cleanSequelPart(raw: string, part: SequelPart): string {
  const limit = SEQUEL_PART_INFO[part].limit;
  let out = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```[a-z]*\n?/gi, "")
    .replace(/^\s*#+\s.*$/gm, "")
    .replace(/^\s*(previously on[^:\n]*|recap|relationships?( ledger)?|open threads)\s*:\s*$/gim, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!out || new RegExp(`^\\W*${NOTHING_CHANGED}\\W*$`, "i").test(out)) return "";
  if (part !== "recap") {
    out = out
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => `- ${l.replace(/^([-*•]|\d+[.)])\s*/, "")}`)
      .join("\n");
    if (out.length <= limit) return out;
    // Whole lines only.
    const lines: string[] = [];
    for (const l of out.split("\n")) {
      if ([...lines, l].join("\n").length > limit) break;
      lines.push(l);
    }
    return lines.length ? lines.join("\n") : `${out.slice(0, limit - 1).trimEnd()}…`;
  }
  if (out.length <= limit) return out;
  const cut = out.slice(0, limit);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));
  return end > limit / 2 ? cut.slice(0, end + 1) : `${cut.slice(0, limit - 1).trimEnd()}…`;
}

/** The sequel's own card for a part: always sent, never fired by keywords, marked so the sequel can show its recap. */
export function sequelPartCard(part: SequelPart, text: string, originalTitle: string): { type: CardType; title: string; content: string; activation: "always"; keywords: string[]; priority: number; sequelPart: SequelPart } {
  return { type: "custom", title: SEQUEL_PART_INFO[part].title(originalTitle), content: text.trim().slice(0, SEQUEL_PART_INFO[part].limit), activation: "always", keywords: [], priority: 0, sequelPart: part };
}
