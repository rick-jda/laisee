/**
 * The "Right now" sheet: a few short notes on the scene as it stands at this
 * moment (time, who's here, where the important things are, lasting states,
 * the goal, the tension), so a small model keeps track of the present even
 * when only the last few messages fit in its window. The chronicle records
 * what changed; the recap says what happened; the sheet says what's true now.
 *
 * The chronicle pass keeps it up to date as one more field of its answer, so
 * it costs no extra model call. Each sheet belongs to the reply version it was
 * written after (like chronicle entries), so rerolls, swipes and branches each
 * keep their own. Lines the player pins are kept per story and always win.
 */
import { LIMITS } from "./limits";

export const SHEET_FIELDS = ["time", "here", "things", "condition", "goal", "tension"] as const;
export type SheetField = (typeof SHEET_FIELDS)[number];
export type SheetLines = Partial<Record<SheetField, string>>;

export const SHEET_LABELS: Record<SheetField, string> = {
  time: "Time",
  here: "Here",
  things: "Things",
  condition: "Condition",
  goal: "Goal",
  tension: "Tension",
};

/** What each line holds, for the pass's prompt and the Scene pane's placeholders. */
export const SHEET_HINTS: Record<SheetField, string> = {
  time: "time of day, which day, weather",
  here: "who is in the scene, and where",
  things: "where the few objects that matter to the plot are, and who holds them",
  condition: "injuries, disguises, exhaustion and other lasting states",
  goal: "what the player's character is trying to do now",
  tension: "what's unresolved or pressing in the scene",
};

export interface SceneSheet {
  id: string;
  storyId: string;
  /** Position of the reply it was written after, counting every message from 1. */
  turn: number;
  /** The reply version it belongs to, so it only counts on branches that show that version. */
  messageId?: string;
  swipe?: number;
  lines: SheetLines;
  /** Lines this sheet changed from the one before, so the Scene pane can point them out. */
  changed: SheetField[];
}

/**
 * Lines the pass writes fresh every time instead of copying: small models
 * copy whatever they're shown, so a stale "Here" (the lamp room, long after
 * everyone left for the village) would otherwise ride along for turns.
 * Time isn't one: asked to write it fresh, llama3.2 moved the clock on every
 * turn (morning, afternoon, evening, morning…), so it's kept unless the story
 * shows time passing.
 */
export const FRESH_FIELDS: readonly SheetField[] = ["here"];

/** The longest one line may be: a share of the whole sheet's limit. */
export function sheetFieldLimit(): number {
  return Math.max(40, Math.floor(LIMITS.sheet * 0.4));
}

/** Answers that mean "nothing here": they clear a line. */
const CLEARS = new Set(["none", "nothing", "n/a", "na", "-", "—", "no one", "nobody", "nothing notable", "nothing special"]);
/** Answers that mean nothing at all (a copied placeholder): they leave a line as it was. */
const BLANKS = new Set(["", "…", "...", "unknown", "unchanged", "same", "same as before", "no change"]);

/** One line as the model or the player wrote it, tidied: one line, no label, no trailing full stop, within its limit. */
export function cleanLine(raw: string, field?: SheetField): string {
  let s = raw.replace(/\s+/g, " ").trim();
  if (field) s = s.replace(new RegExp(`^${SHEET_LABELS[field]}\\s*:\\s*`, "i"), "");
  s = s.replace(/^["'“”]+|["'“”]+$/g, "").replace(/\.+$/, "").trim();
  const max = sheetFieldLimit();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** The whole sheet's length as it's sent, labels left out. */
export function sheetLength(lines: SheetLines): number {
  return SHEET_FIELDS.reduce((n, f) => n + (lines[f]?.length ?? 0), 0);
}

/**
 * Keeps a sheet within the active story size's limit (`LIMITS.sheet`): the
 * longest line is shortened until the whole fits, so no line is lost.
 */
export function fitSheet(lines: SheetLines): SheetLines {
  const out: SheetLines = { ...lines };
  for (let guard = 0; guard < 50 && sheetLength(out) > LIMITS.sheet; guard++) {
    const longest = SHEET_FIELDS.reduce<SheetField | null>((a, f) => ((out[f]?.length ?? 0) > (a ? (out[a]?.length ?? 0) : 0) ? f : a), null);
    if (!longest) break;
    const s = out[longest]!;
    const over = sheetLength(out) - LIMITS.sheet;
    const keep = Math.max(12, s.length - over - 1);
    if (keep >= s.length) break;
    out[longest] = `${s.slice(0, keep).trimEnd()}…`;
  }
  return out;
}

/**
 * Reads the `now` object from the pass's answer. It comes first in the answer,
 * so even when the rest is cut off or broken (small models sometimes run on
 * into a list of nulls), the sheet can still be rescued on its own. Null when
 * there's no usable sheet in the answer.
 */
export function parseSheet(text: string): SheetLines | null {
  const at = text.search(/"now"\s*:\s*\{/);
  if (at < 0) return null;
  const raw = objectAt(text, text.indexOf("{", at));
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const lines: SheetLines = {};
  let any = false;
  for (const f of SHEET_FIELDS) {
    const v = o[f] ?? o[SHEET_LABELS[f]];
    if (typeof v !== "string") continue;
    lines[f] = v;
    any = true;
  }
  return any ? lines : null;
}

/**
 * The sheet after a pass: each line the answer changed, and the rest kept as
 * they were. "none" clears a line; a blank or a copied placeholder keeps it.
 * Returns the new lines and which of them changed.
 */
export function nextSheet(previous: SheetLines, answer: SheetLines): { lines: SheetLines; changed: SheetField[] } {
  const lines: SheetLines = {};
  const changed: SheetField[] = [];
  for (const f of SHEET_FIELDS) {
    const before = previous[f]?.trim() ?? "";
    const raw = answer[f];
    let now = before;
    if (typeof raw === "string") {
      const v = cleanLine(raw, f);
      const key = v.toLowerCase();
      if (CLEARS.has(key)) now = "";
      else if (!BLANKS.has(key)) now = v;
    }
    if (now) lines[f] = now;
    if (now !== before) changed.push(f);
  }
  const fitted = fitSheet(lines);
  return { lines: fitted, changed };
}

/** The sheet the story uses: the lines on show, with the player's pinned lines over them. */
export function effectiveSheet(lines: SheetLines | null | undefined, pins: SheetLines | null | undefined): SheetLines {
  const out: SheetLines = {};
  for (const f of SHEET_FIELDS) {
    const v = pins?.[f]?.trim() || lines?.[f]?.trim();
    if (v) out[f] = v;
  }
  return out;
}

export function isEmptySheet(lines: SheetLines | null | undefined): boolean {
  return !lines || SHEET_FIELDS.every((f) => !lines[f]?.trim());
}

/** The sheet as labelled lines ("Time: dusk, day 2"), for the pass's prompt and exports. */
export function sheetLines(lines: SheetLines): string[] {
  return SHEET_FIELDS.filter((f) => lines[f]?.trim()).map((f) => `${SHEET_LABELS[f]}: ${lines[f]!.trim()}`);
}

/**
 * The note sent with every reply, last in the prompt, where small models pay
 * the most attention. It's framed as background so the model doesn't copy it
 * into the story. Empty when the sheet is.
 */
export function sheetNote(lines: SheetLines): string {
  const parts = SHEET_FIELDS.filter((f) => lines[f]?.trim()).map((f) => `${SHEET_LABELS[f]}: ${lines[f]!.trim()}.`);
  if (!parts.length) return "";
  return `Right now (background to keep to; don't repeat it in the story): ${parts.join(" ")}`;
}

/** The pass's instructions for the `now` field. */
export function sheetInstruction(): string[] {
  const max = sheetFieldLimit();
  return [
    `- now: the scene as it stands at the end of these exchanges, as short notes (not full sentences), each under ${max} characters:`,
    ...SHEET_FIELDS.map((f) => `  ${f}: ${SHEET_HINTS[f]}.`),
    "  Always write here fresh, from the end of the latest exchange: where everyone is now and who is with them. Never copy it from earlier; if the scene moved, it changes.",
    "  Change time only when the story shows time passing (night falls, they sleep, hours go by); one exchange is usually minutes.",
    '  For the other lines, start from the current sheet below and change only what these exchanges changed; copy the rest as it is. Write "none" to clear a line that no longer applies (a wound healed, the goal reached).',
    "  Only what the story has shown: don't guess the time or invent objects.",
  ];
}

/** The current sheet for the pass's prompt, with pinned lines marked so the model keeps them. */
export function sheetForPass(lines: SheetLines, pins: SheetLines): string[] {
  const shown = effectiveSheet(lines, pins);
  // Here isn't offered to copy (see FRESH_FIELDS), unless the player pinned it.
  const copy = SHEET_FIELDS.filter((f) => shown[f] && (!FRESH_FIELDS.includes(f) || pins[f]?.trim()));
  if (!copy.length) return ["Current sheet: empty, fill in what the story has shown."];
  return ["Current sheet:", ...copy.map((f) => `${f}: ${shown[f]}${pins[f]?.trim() ? " (fixed by the player; keep it)" : ""}`)];
}

/**
 * The sheet after the scene moved to a location: "Here" names the new place,
 * so a line about the old one isn't sent another turn. Null when "Here"
 * already names the place (the pass got there first) or there's no place.
 */
export function sheetAfterMove(lines: SheetLines, place: string): SheetLines | null {
  const key = place.trim().toLowerCase().replace(/^(the|a|an)\s+/, "");
  if (!key) return null;
  if ((lines.here ?? "").toLowerCase().includes(key)) return null;
  return fitSheet({ ...lines, here: cleanLine(`at ${place.trim()}`, "here") });
}

/** Pinned lines as saved in a story's setting; anything unreadable is no pins. */
export function parseSheetPins(raw: string | null | undefined): SheetLines {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const out: SheetLines = {};
    for (const f of SHEET_FIELDS) if (typeof o[f] === "string" && (o[f] as string).trim()) out[f] = (o[f] as string).trim();
    return out;
  } catch {
    return {};
  }
}

/** The setting that holds a story's pinned lines. */
export function sheetPinsKey(storyId: string): string {
  return `sceneSheetPins:${storyId}`;
}

/** The newest sheet among those that count on a branch (see core/branches chronicleAlong): the latest turn, then the latest written. */
export function latestSheet<S extends { turn: number }>(sheets: S[]): S | null {
  let best: S | null = null;
  for (const s of sheets) if (!best || s.turn >= best.turn) best = s;
  return best;
}

/** The first complete JSON object starting at `start`, or null. */
function objectAt(text: string, start: number): unknown {
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}
