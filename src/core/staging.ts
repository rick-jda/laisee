/**
 * The staging layer: tête-à-tête mode's visual-state decision.
 *
 * A small, focused check that runs after every written turn: given the turn
 * that was just written, the character's real sprite inventory, and the
 * scene's current criteria — the heat level, a pace a beat named, the scene
 * plan when there is one — it decides, in one ordered pass, whether the
 * character changes Form and, second, whether they show a different
 * expression sprite. The stage renders what it decided; in this mode nothing
 * else writes visual state.
 *
 * The inventory is the constraint surface: the check may name only sprites
 * and Forms the character actually has, so the orchestration can never sync
 * to a state that doesn't exist. A verdict that names anything else, says
 * NONE, arrives malformed, or doesn't arrive at all keeps what stands — the
 * neutral fallback is the parse default, never an error path.
 *
 * The order is the data model's: Forms wrap the whole look set (withForm),
 * expressions are picked inside it — so the form decision comes first, and a
 * turn that switches Form answers sprite: NONE. The expression is re-judged
 * on the next turn, under the new Form's own inventory, which also keeps a
 * costume change from flickering an expression on the same beat.
 */

import type { Character } from "./cards/types";
import { bracketForm, namedForms } from "./forms";
import { isNarrator } from "./narrator";
import { faceNames } from "./sprites";
import type { ChatTurn } from "./types";

/** What a character's sprite library actually holds — the only names a verdict may use. */
export interface StagingInventory {
  /** Expression sprite names, exactly the list the old face-tag convention taught (faceNames). */
  expressions: string[];
  /** The Forms they have besides the default, by the name the story should use. */
  forms: string[];
  /** True when there is anything at all to stage; a character with neither is never checked. */
  any: boolean;
}

type StagingSubject = Pick<Character, "id" | "name" | "expressions" | "sprites" | "coreSprites" | "forms"> | null | undefined;

/** The inventory as the data holds it: real sprites and real Forms, nothing imagined. */
export function stagingInventory(c: StagingSubject): StagingInventory {
  if (!c || isNarrator(c.id)) return { expressions: [], forms: [], any: false };
  const expressions = faceNames(c);
  const forms = namedForms(c)
    .map((f) => ((f.displayName ?? "").trim() || f.name.trim()))
    .filter(Boolean);
  return { expressions, forms, any: expressions.length > 0 || forms.length > 0 };
}

/** What a check decided. A missing or NONE field means "keep what stands". */
export interface StagingVerdict {
  /** A Form name to switch to; resolved through bracketForm, which knows the card's own vocabulary. */
  form?: string;
  /** An expression sprite name to show; validated against the inventory, strictly. */
  sprite?: string;
}

/** The longest value read off a line: a name is a word or two, not a paragraph. */
const MAX_VALUE = 80;

/**
 * Reads a check's answer. The contract is two lines — "form: NAME" and
 * "sprite: NAME" — and NONE, a missing line, prose around them, an over-long
 * value, and (for sprites) a name that isn't in the inventory all mean the
 * same thing: keep what stands. Forms resolve leniently at apply time
 * through bracketForm, which knows names, display names and the
 * character's-own-name-means-default convention; expressions are validated
 * here against the real list, because an expression that doesn't exist has
 * no other way to resolve.
 */
export function parseStagingVerdict(raw: string, inv: StagingInventory): StagingVerdict {
  const out: StagingVerdict = {};
  for (const line of (raw ?? "").split("\n")) {
    const m = /^\s*(form|sprite)\s*:\s*(.+?)\s*$/i.exec(line);
    if (!m) continue;
    const value = m[2]!.trim().replace(/^["'`]+|["'`]+$/g, "");
    if (!value || value.length > MAX_VALUE || /^(none|no|n\/a|keep|same|-)$/i.test(value)) continue;
    if (m[1]!.toLowerCase() === "sprite") {
      if (inv.expressions.some((n) => n.toLowerCase() === value.toLowerCase())) out.sprite = value;
    } else {
      out.form = value;
    }
  }
  return out;
}

/** Resolves a verdict's form name to a form id, or null when it names nothing real. */
export function stagingFormId(c: Character | null | undefined, verdict: StagingVerdict): string | null {
  if (!c || !verdict.form) return null;
  return bracketForm(c, verdict.form);
}

/** Room a check's answer gets: two short lines, whatever the reply length is. */
export const STAGING_MAX_TOKENS = 40;

export interface StagingCheckInput {
  charName: string;
  inv: StagingInventory;
  /** The Form in effect now, by story name; "" is the default. */
  currentForm: string;
  /** The heat level's directive line — the intimacy criterion the switch is judged against. */
  heatLine: string;
  /** A pace a beat named for the current scene, when there is one. */
  pace?: string;
  /** The scene plan's arc, capped, when a plan exists — the pacing criterion. */
  plan?: string;
  /** The turn just written: the only evidence the check gets. */
  excerpt: string;
}

/**
 * The check's prompt: who decides, what exists, what the scene calls for,
 * the order (Form first — an expression switch on the same turn would be
 * judged against the inventory the switch just replaced), and the contract.
 * Built here so the shape is testable and the store stays a caller.
 */
export function stagingTurns(input: StagingCheckInput): ChatTurn[] {
  const { charName, inv, currentForm, heatLine, pace, plan, excerpt } = input;
  const formsLine = inv.forms.length ? inv.forms.join(", ") : "none — they have no Forms";
  const expressionsLine = inv.expressions.length ? inv.expressions.join(", ") : "none";
  const planLine = plan?.trim() ? `\nThe scene plan (the arc the scene is steering toward): "${plan.trim().slice(0, 600)}"` : "";
  const system = [
    "## Staging direction",
    `You are the staging director for the scene between ${charName} and the player. You write no story text. After a turn of the story you decide what ${charName}'s sprite shows next, and you answer with at most two lines, each exactly:`,
    "",
    "form: NAME",
    "sprite: NAME",
    "",
    'Write NONE as the name on a line whose answer is "keep what stands". A line you leave out means NONE.',
    "",
    `1. FORM first — does the turn call for ${charName} to change state or outfit? Their Forms: ${formsLine}. Currently standing: ${currentForm.trim() || "their default"}. Switch only when the turn genuinely changes what they wear or become. A turn that switches Form must answer sprite: NONE — the expression is re-judged next turn.`,
    `2. SPRITE second — does the moment call for a different expression sprite? Their expression sprites: ${expressionsLine}. NONE keeps the current one.`,
    "",
    `The scene's criteria — heat: ${heatLine.trim()}${pace?.trim() ? `; pace: ${pace.trim()}` : ""}${planLine}`,
    "Switch only when this turn genuinely warrants it. When in doubt, answer NONE: a wrong switch is worse than none.",
  ].join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: `The turn just written (the only evidence you get):\n"""\n${excerpt.slice(0, 2000)}\n"""\nAnswer with the two lines.` },
  ];
}