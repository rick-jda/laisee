import { matchesKeywords } from "./keywords";
import type { ChatTurn } from "./types";
import { LIMITS } from "./limits";
import { sheetForPass, sheetInstruction, type SheetLines } from "./sceneSheet";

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
  /** Which version (swipe) of that reply; none means every version. */
  swipe?: number;
  /** Id of an older entry this one makes out of date. */
  replaces?: string;
}

/** A short running recap of the story, condensed from older entries and sent every turn. */
export interface Recap {
  id: string;
  storyId: string;
  /** Covers entries up to this turn. */
  uptoTurn: number;
  text: string;
  /** The reply of the newest entry it covers, so each branch uses its own recap. */
  messageId?: string;
  swipe?: number;
}

export const RECAP_LIMIT = 1500;
/** Write or extend the recap once this many entries have scrolled out of view since it last covered. */
export const RECAP_AFTER = 10;
/** Entries just above the memory line always come back, so the model knows what led up to the visible chat. */
export const BRIDGE_ENTRIES = 3;
/** A catch-up pass reads at most this many unread replies, newest last. */
export const CATCH_UP_LIMIT = 6;

/** Key for a reply version the chronicle has read. */
export function readKey(messageId: string, swipe: number): string {
  return `${messageId}:${swipe}`;
}

/** The longest an entry may be on Standard; the active story size's figure (`LIMITS.chronicle`) is what applies. */
export const SUMMARY_LIMIT = 300;

/** A new entry as the background pass reports it. */
export type ExtractedEntry = Omit<ChronicleEntry, "id" | "storyId" | "turn" | "pinned" | "messageId" | "swipe" | "replaces"> & {
  /** Which exchange it happened in, counting from 0, oldest first. */
  at: number;
  /** Ref (as given in `known`) of the older entry it makes out of date. */
  updates?: string;
};

/** What the background pass reports about the exchanges it read. */
export interface Extraction {
  entries: ExtractedEntry[];
  scene: SceneChange | null;
  /** Titles of arcs whose next beat the pass thinks has happened: only a suggestion for the player. */
  beatsReached?: string[];
  /** New progress notes for tracked tropes, by title. */
  tropes?: { title: string; progress: string }[];
}

/** One player message and the reply to it. A reply that followed another reply has no player text. */
export interface Exchange {
  player: string;
  reply: string;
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
  /** The unread exchanges, oldest first. */
  exchanges: Exchange[];
  /** Entries already recorded (the newest few), so the pass neither repeats nor contradicts them. */
  known: { ref: string; summary: string }[];
  /** Narrative Arcs moving on (not held), each with the beat it's at and the next, so the pass can say when the next one happened. */
  arcs?: { title: string; now: string; next: string }[];
  /** Tracked tropes, each with what it's about and its progress so far, so the pass can update that. */
  tropes?: { title: string; about: string; progress: string }[];
  /**
   * The "Right now" sheet as it stands (see core/sceneSheet), with the player's
   * pinned lines, so the pass writes the next one. None leaves the sheet out.
   */
  sheet?: { lines: SheetLines; pins: SheetLines };
  /** Who the newest reply's hidden tag says is still in the scene, a hint for the sheet's "here" line. */
  present?: string[];
}

/** The prompt for the background pass that writes chronicle entries and spots scene moves. */
export function extractionTurns(ctx: ExtractionContext): ChatTurn[] {
  const locations = ctx.cards.filter((c) => c.type === "location").map((c) => c.title);
  const others = ctx.cards.filter((c) => c.type !== "location").map((c) => c.title);
  const several = ctx.exchanges.length > 1;
  const system = [
    `You keep the chronicle for a roleplay story. Read the latest ${several ? "exchanges" : "exchange"} and record only what changed:`,
    "events that happened, changes of state (injuries, deaths, ownership, who knows what), relationship shifts, scene moves and revelations.",
    `Ignore small talk and anything that did not change the story. Most exchanges produce zero to two entries.`,
    "",
    "Don't record gestures, facial expressions, descriptions of places, or what someone merely said they might do.",
    "Don't repeat anything already in the chronicle. If something there is no longer true (someone healed, an item changed hands, a secret came out),",
    'write a new entry with what is true now and set "updates" to the old entry\'s id.',
    "",
    "Reply with JSON only. Example:",
    // The sheet goes first: if the rest of the answer runs on or breaks, it can still be read on its own.
    `{${ctx.sheet ? '"now":{"time":"…","here":"…","things":"…","condition":"…","goal":"…","tension":"…"},' : ""}"entries":[{"summary":"Mira admitted she sold the map to the guild.","kind":"revelation","importance":2,"keywords":["map","guild"],"involves":["Mira","The Harbor Guild"]${several ? ',"at":1' : ""}}],"scene":null}`,
    "",
    "Fields:",
    ...(ctx.sheet ? sheetInstruction() : []),
    `- summary: one sentence, past tense, under ${LIMITS.chronicle} characters. Use names, not "he" or "she".`,
    '- kind: one of "event", "change", "relationship", "move", "revelation".',
    "- keywords: names and objects involved. involves: titles from the known cards, if any.",
    ...(several ? ["- at: the number of the exchange it happened in."] : []),
    '- updates: optional, the id (like "E2") of a chronicle entry this one makes out of date.',
    `- scene: null if everyone stayed where they were. If the scene ${several ? "ended up in" : "moved to"} a different place, an object:`,
    '  {"to":"place name","cause":"player","reason":"short reason","description":"one sentence describing the place"}',
    '  cause is "player" when the player\'s character chose to go, or "story" when another character or an event moved them.',
    "Importance: 1 minor, 2 notable, 3 changes the story's direction.",
    ...(ctx.arcs?.length
      ? ['- beats_reached: titles of story arcs (listed below) whose "next beat" clearly happened in these exchanges; [] if none. Be strict: hints and build-up don\'t count.']
      : []),
    ...(ctx.tropes?.length
      ? ["- tropes: for tracked tropes (listed below) that moved, {\"title\":\"…\",\"progress\":\"one short sentence on where it stands now\"}; [] if none moved."]
      : []),
  ].join("\n");
  const exchange = (x: Exchange) => [...(x.player.trim() ? [`${ctx.playerName}: ${x.player}`, ""] : []), `${ctx.characterName}: ${x.reply}`];
  const user = [
    `Player character: ${ctx.playerName}`,
    `Main character: ${ctx.characterName}`,
    `Current location: ${ctx.currentLocation ?? "unknown"}`,
    `Known locations: ${locations.join(", ") || "none"}`,
    `Other known cards: ${others.join(", ") || "none"}`,
    "",
    ...(ctx.arcs?.length ? ["Story arcs:", ...ctx.arcs.map((a) => `- ${a.title}. Now: ${a.now} Next beat: ${a.next}`), ""] : []),
    ...(ctx.tropes?.length ? ["Tracked tropes:", ...ctx.tropes.map((t) => `- ${t.title}: ${t.about} So far: ${t.progress || "not started"}`), ""] : []),
    ...(ctx.sheet ? [...sheetForPass(ctx.sheet.lines, ctx.sheet.pins), ...(ctx.present?.length ? [`Still in the scene at the end, by the story's own note: ${ctx.present.join(", ")}`] : []), ""] : []),
    ...(ctx.known.length ? ["Already in the chronicle:", ...ctx.known.map((k) => `[${k.ref}] ${k.summary}`), ""] : []),
    ...(several ? ctx.exchanges.flatMap((x, i) => [`Exchange ${i + 1}:`, ...exchange(x), ""]) : [...exchange(ctx.exchanges[0] ?? { player: "", reply: "" }), ""]),
  ]
    .join("\n")
    .trimEnd();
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
export function parseExtraction(
  text: string,
  ctx: Pick<ExtractionContext, "cards" | "currentLocation"> & Partial<Pick<ExtractionContext, "exchanges" | "known" | "arcs" | "tropes">>,
): Extraction | null {
  // If the whole answer won't parse, keep the entries list when that part is intact.
  const json = firstJson(text, "{") ?? salvageEntries(text);
  if (!json || typeof json !== "object") return null;
  const raw = json as { entries?: unknown; scene?: unknown };
  const byTitle = new Map(ctx.cards.map((c) => [c.title.trim().toLowerCase(), c]));

  const count = Math.max(1, ctx.exchanges?.length ?? 1);
  const refs = new Set((ctx.known ?? []).map((k) => k.ref.toUpperCase()));
  // What's already recorded, and what this answer has added so far, so repeats are dropped.
  const seen = (ctx.known ?? []).map((k) => k.summary);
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
    const at = Number(o.at);
    const updates = typeof o.updates === "string" ? o.updates.trim().replace(/^\[|\]$/g, "").toUpperCase() : "";
    const replacing = refs.has(updates);
    // A repeat is dropped, unless it's meant as the newer version of the entry it repeats.
    if (!replacing && seen.some((x) => isRepeat(summary, x))) continue;
    seen.push(summary);
    entries.push({
      summary: clip(summary, LIMITS.chronicle),
      kind,
      importance,
      keywords,
      cardIds: [...new Set(cardIds)],
      at: Number.isInteger(at) && at >= 1 && at <= count ? at - 1 : count - 1,
      ...(replacing ? { updates } : {}),
    });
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
  const titled = (list: { title: string }[] | undefined, name: unknown) => {
    const key = typeof name === "string" ? placeKey(name) : "";
    return key ? list?.find((x) => placeKey(x.title) === key)?.title : undefined;
  };
  const beatsReached = [...new Set((Array.isArray((raw as Record<string, unknown>).beats_reached) ? ((raw as Record<string, unknown>).beats_reached as unknown[]) : []).map((t) => titled(ctx.arcs, t)).filter((t): t is string => !!t))];
  const tropes: { title: string; progress: string }[] = [];
  for (const t of Array.isArray((raw as Record<string, unknown>).tropes) ? ((raw as Record<string, unknown>).tropes as unknown[]) : []) {
    if (!t || typeof t !== "object") continue;
    const o = t as Record<string, unknown>;
    const title = titled(ctx.tropes, o.title);
    const progress = typeof o.progress === "string" ? o.progress.trim() : "";
    if (title && progress && !tropes.some((x) => x.title === title)) tropes.push({ title, progress });
  }
  return { entries, scene, ...(beatsReached.length ? { beatsReached } : {}), ...(tropes.length ? { tropes } : {}) };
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
  /** Entries up to this turn are covered by the recap and come back only when pinned or relevant now. */
  recapUpto?: number;
}

/** Ids of entries a newer entry in the list makes out of date. */
export function outdatedIds(entries: ChronicleEntry[]): Set<string> {
  return new Set(entries.map((e) => e.replaces).filter((id): id is string => Boolean(id)));
}

/**
 * Picks chronicle entries worth reminding the model of, best first: pinned
 * ones, those tied to what's being talked about or where the scene is, the
 * few just above the memory line (what led up to the visible chat), then the
 * most important ones the recap doesn't already cover. Out-of-date entries
 * are left out. Returned oldest first, within the token cap.
 */
export function recallEntries(entries: ChronicleEntry[], o: RecallOptions): ChronicleEntry[] {
  const fired = new Set(o.firedCardIds);
  const outdated = outdatedIds(entries);
  const recapUpto = o.recapUpto ?? 0;
  const hidden = entries.filter((e) => e.turn < o.firstVisibleTurn && !outdated.has(e.id));
  const bridge = new Set([...hidden].sort((a, b) => b.turn - a.turn).slice(0, BRIDGE_ENTRIES).map((e) => e.id));
  const tier = (e: ChronicleEntry): number => {
    if (e.pinned) return 0;
    if (matchesKeywords(o.scanText, e.keywords) || e.cardIds.some((id) => id === o.currentLocationId || fired.has(id))) return 1;
    if (bridge.has(e.id)) return 2;
    if (e.importance === 3 && e.turn > recapUpto) return 3;
    return -1;
  };
  const ranked = hidden
    .map((e) => ({ e, t: tier(e) }))
    .filter((x) => x.t >= 0)
    .sort((a, b) => a.t - b.t || b.e.importance - a.e.importance || b.e.turn - a.e.turn)
    .map((x) => x.e);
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

/** The newest recap on the branch on show (see branches.chronicleAlong for which ones count). */
export function latestRecap(recaps: Recap[]): Recap | null {
  return recaps.reduce<Recap | null>((best, r) => (!best || r.uptoTurn >= best.uptoTurn ? r : best), null);
}

/**
 * Entries the recap should take in next: out of view, newer than what it
 * covers, still true. Null until there are enough to be worth a call.
 */
export function entriesForRecap(entries: ChronicleEntry[], recap: Recap | null, firstVisibleTurn: number, force = false): ChronicleEntry[] | null {
  const outdated = outdatedIds(entries);
  const fresh = entries.filter((e) => e.turn > (recap?.uptoTurn ?? 0) && e.turn < firstVisibleTurn && !outdated.has(e.id));
  if (!fresh.length || (!force && fresh.length < RECAP_AFTER)) return null;
  return fresh;
}

/** The prompt that folds newer entries into the running recap. */
export function recapTurns(previous: string, entries: ChronicleEntry[], names: { playerName: string; characterName: string }): ChatTurn[] {
  const system = [
    "You keep a short running recap of a roleplay story, for a writer who will continue it.",
    "Rewrite the recap so it also takes in the newer events. Keep what still matters: who everyone is to each other,",
    "what changed (injuries, possessions, secrets known, places lost or found), promises and unfinished business, and where things stand now.",
    "Drop details that no longer matter. Where a newer event contradicts the old recap, the newer event is true.",
    `Plain prose, past tense, names instead of pronouns, no headings or lists. At most ${Math.round(RECAP_LIMIT / 6)} words.`,
    "Reply with the recap only.",
  ].join("\n");
  const user = [
    `Player character: ${names.playerName}`,
    `Main character: ${names.characterName}`,
    "",
    "Recap so far:",
    previous.trim() || "(none yet)",
    "",
    "Newer events, oldest first:",
    ...entries.map((e) => `- ${e.summary}`),
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/** Tidies the model's recap: no code fences, headings or labels, and within the limit. */
export function cleanRecap(text: string): string {
  const out = text
    .replace(/```[a-z]*\n?/gi, "")
    .replace(/^\s*(#+\s*)?(updated\s+)?recap\s*:?\s*$/gim, "")
    .replace(/^\s*(updated\s+)?recap\s*:\s*/i, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (out.length <= RECAP_LIMIT) return out;
  // Cut at the last full sentence that fits.
  const cut = out.slice(0, RECAP_LIMIT);
  // Latin and CJK sentence enders both; a recap cut mid-sentence reads as garbage.
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"), cut.lastIndexOf("。"), cut.lastIndexOf("！"), cut.lastIndexOf("？"));
  return end > RECAP_LIMIT / 2 ? cut.slice(0, end + 1) : clip(out, RECAP_LIMIT);
}

/**
 * True when two summaries say the same thing: most of their words match
 * (small models restate an event with the odd word changed).
 */
export function isRepeat(a: string, b: string): boolean {
  const words = (s: string) => new Set(s.toLowerCase().match(/[a-z']{3,}|\d+/g) ?? []);
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  // A correction that flips an event ("she never left") is not a repeat of the
  // original ("she left"): word overlap carries no signal about negation, so
  // compare the negation counts first and keep contradictions as new entries.
  if (negationCount(a) !== negationCount(b)) return false;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared) >= 0.7;
}

const NEGATION_WORDS = new Set(["not", "never", "no", "nor", "nothing", "nobody", "none", "nowhere", "without", "cannot", "cant", "wont"]);

/**
 * Counts negation markers; apostrophes keep contractions ("didn't") whole.
 * Models often write a curly apostrophe ("didn’t"), so those count too.
 */
function negationCount(s: string): number {
  const tokens = s.toLowerCase().replace(/[\u2018\u2019\u02bc]/g, "'").match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
  return tokens.filter((w) => NEGATION_WORDS.has(w) || w.endsWith("n't")).length;
}

/**
 * A recap the model answered with something that isn't one — "Sure! Here is a
 * summary…" or a fragment — would otherwise advance the recap past entries it
 * never covered and retire them from recall. Reject on the two signals that
 * survive small-model garbage: none of the covered entries' content words
 * appear in the answer, or a substantial previous recap collapsed to a fraction
 * of itself. False rejections are safe: the old recap stays and the entries
 * are offered again on a later pass.
 */
export function recapLooksSane(previousText: string | null, covered: ChronicleEntry[], candidate: string): boolean {
  if (!candidate.trim()) return false;
  const said = new Set(candidate.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  const coveredWords = new Set<string>();
  for (const e of covered) for (const w of e.summary.toLowerCase().match(/[a-z]{4,}/g) ?? []) coveredWords.add(w);
  if (coveredWords.size >= 3 && ![...coveredWords].some((w) => said.has(w))) return false;
  if (previousText && previousText.length >= 300 && candidate.length < previousText.length * 0.35) return false;
  return true;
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
