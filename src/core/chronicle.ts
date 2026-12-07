import { matchesKeywords } from "./keywords";
import type { ChatTurn } from "./types";

export const CHRONICLE_KINDS = ["event", "change", "relationship", "move", "revelation"] as const;
export type ChronicleKind = (typeof CHRONICLE_KINDS)[number];

export interface ChronicleEntry {
  id: string;
  storyId: string;
  /** Position of the reply it came from in the story, counting every message from 1. */
  turn: number;
  summary: string;
  kind: ChronicleKind;
  cardIds: string[];
  keywords: string[];
  importance: 1 | 2 | 3;
  pinned: boolean;
  /** The reply it was written from, so it only counts on branches that hold that reply. */
  messageId?: string;
}

export const SUMMARY_LIMIT = 300;

/** What the background pass reports about one exchange. */
export interface Extraction {
  entries: Omit<ChronicleEntry, "id" | "storyId" | "turn" | "pinned">[];
  scene: SceneChange | null;
}

export interface SceneChange {
  /** The place's name as the story calls it. */
  to: string;
  /** "player" when the player's character chose to go; "story" when someone or something else moved them. */
  cause: "player" | "story";
  reason: string;
  /** A short description of the place, used if a new location card is made. */
  description: string;
  /** Id of the matching location card, if one exists. */
  locationId: string | null;
}

export interface ExtractionContext {
  playerName: string;
  characterName: string;
  currentLocation: string | null;
  /** Every card the story knows, so entries can point at them by title. */
  cards: { id: string; title: string; type: string; keywords?: string[] }[];
  playerMessage: string;
  reply: string;
}

/** The prompt for the background pass that writes chronicle entries and spots scene moves. */
export function extractionTurns(ctx: ExtractionContext): ChatTurn[] {
  const locations = ctx.cards.filter((c) => c.type === "location").map((c) => c.title);
  const others = ctx.cards.filter((c) => c.type !== "location").map((c) => c.title);
  const system = [
    "You keep the chronicle for a roleplay story. Read the latest exchange and record only what changed:",
    "events that happened, changes of state (injuries, deaths, ownership, who knows what), relationship shifts, scene moves and revelations.",
    "Ignore small talk and anything that did not change the story. Most exchanges produce zero to two entries.",
    "",
    "Don't record gestures, facial expressions, descriptions of places, or what someone merely said they might do.",
    "",
    "Reply with JSON only. Example:",
    '{"entries":[{"summary":"Mira admitted she sold the map to the guild.","kind":"revelation","importance":2,"keywords":["map","guild"],"involves":["Mira","The Harbor Guild"]}],"scene":null}',
    "",
    "Fields:",
    '- summary: one sentence, past tense, under 300 characters.',
    '- kind: one of "event", "change", "relationship", "move", "revelation".',
    '- keywords: names and objects involved. involves: titles from the known cards, if any.',
    '- scene: null if everyone stayed where they were. If the scene moved to a different place, an object:',
    '  {"to":"place name","cause":"player","reason":"short reason","description":"one sentence describing the place"}',
    '  cause is "player" when the player\'s character chose to go, or "story" when another character or an event moved them.',
    "Importance: 1 minor, 2 notable, 3 changes the story's direction.",
  ].join("\n");
  const user = [
    `Player character: ${ctx.playerName}`,
    `Main character: ${ctx.characterName}`,
    `Current location: ${ctx.currentLocation ?? "unknown"}`,
    `Known locations: ${locations.join(", ") || "none"}`,
    `Other known cards: ${others.join(", ") || "none"}`,
    "",
    `${ctx.playerName}: ${ctx.playerMessage}`,
    "",
    `${ctx.characterName}: ${ctx.reply}`,
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/**
 * Reads the model's answer. Small local models often wrap JSON in prose or
 * code fences, or get a field wrong; anything unusable is dropped rather than
 * failing the whole pass. Returns null when there's no JSON at all.
 */
export function parseExtraction(text: string, ctx: Pick<ExtractionContext, "cards" | "currentLocation">): Extraction | null {
  // If the whole answer won't parse, keep the entries list when that part is intact.
  const json = firstJson(text, "{") ?? salvageEntries(text);
  if (!json || typeof json !== "object") return null;
  const raw = json as { entries?: unknown; scene?: unknown };
  const byTitle = new Map(ctx.cards.map((c) => [c.title.trim().toLowerCase(), c]));

  const entries: Extraction["entries"] = [];
  for (const e of Array.isArray(raw.entries) ? raw.entries : []) {
    if (!e || typeof e !== "object") continue;
    const o = e as Record<string, unknown>;
    const summary = typeof o.summary === "string" ? o.summary.trim() : "";
    if (!summary) continue;
    // Small models sometimes copy a list of options ("event|change"); take the first valid one.
    const kind = (String(o.kind ?? "").split(/[|,/ ]+/).find((k) => CHRONICLE_KINDS.includes(k as ChronicleKind)) ?? "event") as ChronicleKind;
    const imp = Number(o.importance);
    const importance = (imp >= 3 ? 3 : imp >= 2 ? 2 : 1) as 1 | 2 | 3;
    const keywords = strings(o.keywords).slice(0, 8);
    const cardIds = strings(o.involves)
      .map((t) => byTitle.get(t.toLowerCase())?.id)
      .filter((id): id is string => Boolean(id));
    entries.push({ summary: clip(summary, SUMMARY_LIMIT), kind, importance, keywords, cardIds: [...new Set(cardIds)] });
  }

  let scene: SceneChange | null = null;
  if (raw.scene && typeof raw.scene === "object") {
    const s = raw.scene as Record<string, unknown>;
    const to = typeof s.to === "string" ? s.to.trim() : "";
    const match = to ? findLocation(to, ctx.cards) : undefined;
    const sameAsNow = ctx.currentLocation && (samePlace(to, ctx.currentLocation) || match?.title === ctx.currentLocation);
    if (to && !sameAsNow) {
      scene = {
        to,
        cause: s.cause === "player" ? "player" : "story",
        reason: typeof s.reason === "string" ? clip(s.reason.trim(), 160) : "",
        description: typeof s.description === "string" ? clip(s.description.trim(), 600) : "",
        locationId: match?.type === "location" ? match.id : null,
      };
    }
  }
  return { entries, scene };
}

/** Lowercased, without a leading article: "The Lamp Room" and "lamp room" are the same place. */
function placeKey(name: string): string {
  return name.trim().toLowerCase().replace(/^(the|a|an)\s+/, "").replace(/[.!]+$/, "");
}

function samePlace(a: string, b: string): boolean {
  return placeKey(a) === placeKey(b);
}

/**
 * Finds the location card a model means. Small models rarely repeat a title
 * exactly ("the village" for "Saltmarrow village"), so this also accepts the
 * card's keywords and a name that contains, or is contained in, the title.
 */
export function findLocation<C extends { title: string; type: string; keywords?: string[] }>(name: string, cards: C[]): C | undefined {
  const key = placeKey(name);
  if (!key) return undefined;
  const locations = cards.filter((c) => c.type === "location");
  return (
    locations.find((c) => placeKey(c.title) === key) ??
    locations.find((c) => (c.keywords ?? []).some((k) => placeKey(k) === key)) ??
    locations.find((c) => {
      const t = placeKey(c.title);
      return (key.length >= 4 && t.includes(key)) || (t.length >= 4 && key.includes(t));
    })
  );
}

export interface RecallOptions {
  scanText: string;
  currentLocationId: string | null;
  firedCardIds: string[];
  /** Entries from this turn on are still in the visible chat and need no reminder. */
  firstVisibleTurn: number;
  maxTokens: number;
  count: (text: string) => number;
}

/**
 * Picks chronicle entries worth reminding the model of: pinned ones, the most
 * important ones, and those tied to what's being talked about or where the
 * scene is. Returned oldest first, within the token cap.
 */
export function recallEntries(entries: ChronicleEntry[], o: RecallOptions): ChronicleEntry[] {
  const fired = new Set(o.firedCardIds);
  const relevant = entries.filter(
    (e) =>
      e.turn < o.firstVisibleTurn &&
      (e.pinned ||
        e.importance === 3 ||
        matchesKeywords(o.scanText, e.keywords) ||
        e.cardIds.some((id) => id === o.currentLocationId || fired.has(id))),
  );
  // Fill the cap with the most useful first: pinned, then important, then newest.
  const ranked = [...relevant].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.importance - a.importance || b.turn - a.turn,
  );
  const chosen: ChronicleEntry[] = [];
  let used = 0;
  for (const e of ranked) {
    const t = o.count(formatEntry(e));
    if (used + t > o.maxTokens) continue;
    used += t;
    chosen.push(e);
  }
  return chosen.sort((a, b) => a.turn - b.turn);
}

export function formatEntry(e: ChronicleEntry): string {
  return `- Turn ${e.turn}: ${e.summary}`;
}

/** Parses the first balanced JSON object or array starting with `open`, skipping brackets inside strings. */
function firstJson(text: string, open: "{" | "[", from = 0): unknown {
  const close = open === "{" ? "}" : "]";
  const start = text.indexOf(open, from);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Rescues `"entries": [...]` from an answer whose other parts are broken. */
function salvageEntries(text: string): { entries: unknown; scene: null } | null {
  const at = text.search(/"entries"\s*:\s*\[/);
  if (at < 0) return null;
  const entries = firstJson(text, "[", at);
  return Array.isArray(entries) ? { entries, scene: null } : null;
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((s) => s.trim()).filter(Boolean) : [];
}

function clip(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}
