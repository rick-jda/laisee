import type { Character, CharacterForm, CoreSprites, Expression, SpriteFrame } from "./cards/types";
import { coreField, formCore, parseCoreSprites } from "./coreSprites";
import { parseFrame, withMainFrame } from "./framing";
import { expressionKeyword, NO_IMAGE } from "./expressions";
import { cleanShots } from "./dynamicShots";

/**
 * Forms: one character card, several distinct looks or selves. A woman
 * disguised as a man, a werewolf, a knight in full armour. Each Form can have
 * its own name and pronouns while in it, personality, appearance, portraits
 * and sprites. Anything a Form leaves empty is the default card's.
 *
 * The Form in effect is told to the model with each reply ("Current form: …"),
 * with its secret if it has one: who knows the real identity, so everyone else
 * treats the Form as who it appears to be.
 *
 * The player picks a Form in the chat header, or leaves it on Auto. On Auto the
 * model may switch it with a hidden tag,
 *
 *   <laisee-form>Elinor: Disguise</laisee-form>
 *
 * which the app strips from the chat. Each reply saves the Forms in effect
 * when it was written, so older portraits keep the look they had.
 *
 * The character the player plays has Forms too. Theirs is the player's to
 * set in the switcher (no Auto: the model never switches it), and it shapes
 * what the prompt says about them (the Form's Side Character Mode text, its
 * "Current form" lines) and their portraits and sprites. Each message the
 * player sends saves the Form they were in.
 *
 * The player can also switch a Form in their own message by writing its name
 * in [brackets]: "I turn into a [werewolf]", "I put on the Phantom [Magician]
 * outfit". The name is compared the way mood keywords are (no case, spaces or
 * punctuation). The character's own name in brackets ("[John] takes off the
 * outfit") puts that one character back in their default form. A bracket switches whoever has a Form by that name, the
 * player first when more than one does, and "[Elinor: Disguise]" names who.
 *
 * A character with no Forms gets none of this: no line in the prompt, no
 * switcher, nothing in the editor but the button to add one.
 */

export const FORM_TAG = "laisee-form";
/** The default form's id: the card as it is. */
export const DEFAULT_FORM = "default";
/** Stands for the player's persona in a Form's "who knows" list. */
export const USER_KNOWS = "{{user}}";
/** Most Forms one character can have, besides the default. */
export const MAX_FORMS = 12;

/** A Form's picks per story, by character or NPC card id: a form id, or missing for Auto. */
export type FormPicks = Record<string, string>;
/** The forms in effect, by character or NPC card id. */
export type FormMap = Record<string, string>;

/** The Forms someone can switch between: the story's character, or an NPC card that follows a character card. */
export interface FormTarget {
  /** The character's id, or the NPC card's id. */
  id: string;
  /** The name the story knows them by. */
  name: string;
  character: Character;
  /**
   * The character the player plays. Their Form is the player's to set: the
   * model is never offered the tag for it, and a tag naming them is ignored.
   */
  player?: boolean;
}

/** True when the character has at least one Form besides the default. */
export function hasForms(c: Pick<Character, "forms"> | null | undefined): boolean {
  return !!c?.forms?.some((f) => f.name.trim());
}

/** The Forms with a name, in order. */
export function namedForms(c: Pick<Character, "forms"> | null | undefined): CharacterForm[] {
  return (c?.forms ?? []).filter((f) => f.name.trim());
}

/** A Form by id, or null for the default (or one that no longer exists). */
export function formById(c: Pick<Character, "forms"> | null | undefined, id: string | undefined): CharacterForm | null {
  if (!id || id === DEFAULT_FORM) return null;
  return namedForms(c).find((f) => f.id === id) ?? null;
}

/** The name shown for a form in menus: "Default" or the Form's own name. */
export function formLabel(c: Pick<Character, "forms"> | null | undefined, id: string | undefined): string {
  return formById(c, id)?.name.trim() || "Default";
}

/** What the character is called while in a form: the Form's display name, else the card's name. */
export function formDisplayName(c: Pick<Character, "name" | "forms">, id: string | undefined): string {
  return formById(c, id)?.displayName?.trim() || c.name.trim();
}

/** The pronouns for a form: the Form's own, else the card's, else "". */
export function formPronouns(c: Pick<Character, "forms" | "pronouns">, id: string | undefined): string {
  return formById(c, id)?.pronouns?.trim() || c.pronouns?.trim() || "";
}

/**
 * Pictures for a Form: its own first, then the default card's under keywords
 * the Form doesn't have. A Form's picture keeps the default's "also matches"
 * words when it has none of its own. A "No image" entry stays "No image", so a
 * Form can turn off one of the default's pictures without drawing a new one.
 */
export function mergeLooks(own: Expression[] | undefined, base: Expression[] | undefined): Expression[] {
  const mine = own ?? [];
  const keys = new Set(mine.map((e) => expressionKeyword(e.name)).filter(Boolean));
  const baseByKey = new Map((base ?? []).map((e) => [expressionKeyword(e.name), e] as const));
  const merged = mine.map((e) => {
    const also = e.also?.length ? e.also : baseByKey.get(expressionKeyword(e.name))?.also;
    return also?.length ? { ...e, also } : e;
  });
  return [...merged, ...(base ?? []).filter((e) => !keys.has(expressionKeyword(e.name)))];
}

/** True for a real picture: not empty and not "No image". */
const isPicture = (image: string | undefined): image is string => !!image && image !== NO_IMAGE;

/**
 * A Form's mood pictures (expressions or sprites), given its own main picture.
 * A Form with a main picture of its own stands on its own: a mood it has no
 * picture for shows that main picture, not the default card's picture for the
 * same mood (a Nun's "angry" falls back to the Nun, not the Farmgirl's angry).
 * A mood it set to "No image" counts as having no picture, so it shows the main
 * picture too, as a mood with no picture does on the default form. Its own
 * pictures still keep the default's "also matches" words. A Form with no main
 * picture of its own (empty, or "No image") borrows the default's, as
 * mergeLooks does, and there "No image" on a mood still hides the default's.
 */
export function formLooks(own: Expression[] | undefined, ownMain: string | undefined, base: Expression[] | undefined): Expression[] {
  const merged = mergeLooks(own, base);
  return isPicture(ownMain) ? merged.slice(0, (own ?? []).length).filter((e) => isPicture(e.image)) : merged;
}

/** True when a Form's moods fall back to its own main picture rather than the default card's moods. */
export const standsAlone = (ownMain: string | undefined) => isPicture(ownMain);

/**
 * The character as it is in a form: the Form's personality and pictures where
 * it has them, the card's everywhere else. The default form is the card itself.
 */
export function withForm<C extends Character>(c: C, id: string | undefined): C {
  const f = formById(c, id);
  if (!f) return c;
  return {
    ...c,
    personality: f.personality?.trim() ? f.personality : c.personality,
    avatar: f.avatar || c.avatar,
    expressions: formLooks(f.expressions, f.avatar, c.expressions),
    sprite: f.sprite || c.sprite || "",
    sprites: formLooks(f.sprites, f.sprite, f.sprite ? withMainFrame(c.sprites, c.spriteFrame) : c.sprites),
    spriteFrame: f.sprite ? f.spriteFrame : c.spriteFrame,
    // Set even when empty, so a Form standing alone doesn't keep the card's poses.
    coreSprites: coreField(formCore(f.coreSprites, f.sprite, c.coreSprites)).coreSprites,
  };
}

/** Pictures in the NPC shape (see npcLooks), dressed in a form. */
export function looksInForm<L extends { avatar: string; expressions: Expression[]; sprite: string; sprites: Expression[]; spriteFrame?: SpriteFrame; coreSprites?: CoreSprites }>(
  looks: L,
  c: Character | null,
  id: string | undefined,
): L {
  const f = c ? formById(c, id) : null;
  if (!f) return looks;
  return {
    ...looks,
    avatar: f.avatar || looks.avatar,
    expressions: formLooks(f.expressions, f.avatar, looks.expressions),
    sprite: f.sprite || looks.sprite,
    sprites: formLooks(f.sprites, f.sprite, f.sprite ? withMainFrame(looks.sprites, looks.spriteFrame) : looks.sprites),
    spriteFrame: f.sprite ? f.spriteFrame : looks.spriteFrame,
    coreSprites: formCore(f.coreSprites, f.sprite, looks.coreSprites),
  };
}

/** Reads the stored forms column: `{ pronouns, forms }`, ignoring anything malformed (and the old return words). */
export function parseForms(json: string | null | undefined): { pronouns?: string; forms?: CharacterForm[] } {
  try {
    const v: unknown = JSON.parse(json || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const o = v as { pronouns?: unknown; forms?: unknown };
    const pronouns = typeof o.pronouns === "string" && o.pronouns.trim() ? o.pronouns : undefined;
    const forms = Array.isArray(o.forms) ? o.forms.map(cleanForm).filter((f): f is CharacterForm => !!f) : [];
    return { ...(pronouns ? { pronouns } : {}), ...(forms.length ? { forms } : {}) };
  } catch {
    return {};
  }
}

/** The forms column for a character: only what's set. */
export function formsJson(c: Pick<Character, "forms" | "pronouns">): string {
  const forms = c.forms ?? [];
  const pronouns = c.pronouns?.trim() ?? "";
  if (!forms.length && !pronouns) return "{}";
  return JSON.stringify({ ...(pronouns ? { pronouns } : {}), ...(forms.length ? { forms } : {}) });
}

/**
 * True when a [bracketed] word is the character's own name: the whole name or
 * one word of it ("[John]" for "John Smith"), compared like mood keywords.
 * name is what the story calls them, when that differs from the card.
 */
export function isOwnName(c: Character, word: string, name = c.name): boolean {
  const k = expressionKeyword(word);
  if (!k) return false;
  return [c.name, name].some((n) => expressionKeyword(n) === k || n.split(/\s+/).some((w) => expressionKeyword(w) === k));
}

/**
 * The form a [bracketed] word means for a character: a Form by name or display
 * name, or the default form for the character's own name ("[John]").
 */
export function bracketForm(c: Character, word: string, name = c.name): string | null {
  const k = expressionKeyword(word);
  if (!k) return null;
  const forms = namedForms(c);
  const hit = forms.find((f) => expressionKeyword(f.name) === k) ?? forms.find((f) => f.displayName && expressionKeyword(f.displayName) === k);
  if (hit) return hit.id;
  return isOwnName(c, word, name) ? DEFAULT_FORM : null;
}

// "[Werewolf]", "[ phantom magician ]", "[Elinor: Disguise]": one line, no nested brackets.
const BRACKET_RE = /\[([^[\]\n]{1,80})\]/g;

/** Who a [bracket] is for, and the form it means, or null when nobody has a form by that word. */
function bracketTarget(body: string, targets: FormTarget[], now: FormMap): { target: FormTarget; form: string } | null {
  const colon = body.indexOf(":");
  if (colon > 0) {
    const who = body.slice(0, colon);
    const t = targets.find((x) => namesMatch(x.name, who) || namedForms(x.character).some((f) => f.displayName && namesMatch(f.displayName, who)));
    const form = t ? bracketForm(t.character, body.slice(colon + 1), t.name) : null;
    if (t && form) return { target: t, form };
  }
  const hits = targets.map((t) => ({ target: t, form: bracketForm(t.character, body, t.name) })).filter((h): h is { target: FormTarget; form: string } => !!h.form);
  if (hits.length <= 1) return hits[0] ?? null;
  // A Form's name: the player when they have it (it's their message), else nobody (too unclear).
  const forms = hits.filter((h) => h.form !== DEFAULT_FORM);
  if (forms.length) return forms.find((h) => h.target.player) ?? (forms.length === 1 ? forms[0]! : null);
  // A name more than one character shares: whoever isn't in their default form, the player first.
  const changed = hits.filter((h) => (now[h.target.id] ?? DEFAULT_FORM) !== DEFAULT_FORM);
  return changed.find((h) => h.target.player) ?? (changed.length === 1 ? changed[0]! : (hits.find((h) => h.target.player) ?? null));
}

/**
 * The Form switches the player wrote in [brackets] in their message, by
 * target id, read in order (so "[werewolf] … [John]" ends in the default).
 * now is the forms in effect before the message. A character's own name in
 * brackets puts them back in their default form. Brackets that name no Form
 * or character are ordinary text and switch nothing.
 */
export function bracketSwitches(text: string, targets: FormTarget[], now: FormMap): FormMap {
  const out: FormMap = {};
  const running: FormMap = { ...now };
  for (const m of text.matchAll(BRACKET_RE)) {
    const hit = bracketTarget(m[1]!, targets, running);
    if (!hit) continue;
    out[hit.target.id] = hit.form;
    running[hit.target.id] = hit.form;
  }
  return out;
}

/**
 * The message as the model reads it: a [bracket] that switched a Form loses its
 * brackets ("I turn into a [werewolf]" → "I turn into a werewolf"), and with a
 * name ("[Elinor: Disguise]") keeps only the form's word. Other brackets stay.
 */
export function unbracketForms(text: string, targets: FormTarget[]): string {
  if (!targets.length || !text.includes("[")) return text;
  return text.replace(BRACKET_RE, (whole, body: string) => {
    const hit = bracketTarget(body, targets, {});
    if (!hit) return whole;
    const colon = body.indexOf(":");
    return (colon > 0 && bracketForm(hit.target.character, body.slice(colon + 1), hit.target.name) ? body.slice(colon + 1) : body).trim();
  });
}

function cleanForm(v: unknown): CharacterForm | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "string" || !o.id || o.id === DEFAULT_FORM || typeof o.name !== "string") return null;
  const str = (k: string) => (typeof o[k] === "string" && (o[k] as string) ? { [k]: o[k] as string } : {});
  const pics = (k: string) => {
    const list = Array.isArray(o[k])
      ? (o[k] as unknown[]).filter((e): e is Expression => !!e && typeof e === "object" && typeof (e as Expression).name === "string" && typeof (e as Expression).image === "string")
      : [];
    return list.length ? { [k]: list } : {};
  };
  const knownBy = Array.isArray(o.knownBy) ? o.knownBy.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  return {
    id: o.id,
    name: o.name,
    ...str("displayName"),
    ...str("pronouns"),
    ...str("personality"),
    ...str("appearance"),
    ...str("avatar"),
    ...pics("expressions"),
    ...str("sprite"),
    ...pics("sprites"),
    ...(parseFrame(o.spriteFrame) ? { spriteFrame: parseFrame(o.spriteFrame)! } : {}),
    ...coreField(parseCoreSprites(o.coreSprites)),
    ...(o.secret === true ? { secret: true } : {}),
    ...(knownBy.length ? { knownBy } : {}),
    ...str("knownNote"),
    ...str("side"),
    ...str("sideBasis"),
    ...(cleanShots(o.shots).length ? { shots: cleanShots(o.shots) } : {}),
  };
}

// The tag, anywhere in a reply: "<laisee-form>Elinor: Disguise</laisee-form>".
const TAG_RE = new RegExp(`<${FORM_TAG}>\\s*([^<>\\n]{0,120}?)\\s*</${FORM_TAG}>[ \\t]*\\n?`, "gi");
// Closing tag forgotten but the line ended: "<laisee-form>Disguise\n".
const OPEN_LINE_RE = new RegExp(`<${FORM_TAG}>\\s*([^<>\\n]{1,120}?)\\s*\\n`, "gi");
// Still streaming in at the end: an opening tag, or the start of one.
const TAIL_RE = new RegExp(`<${FORM_TAG}>[^\\n]*$|<${prefixPattern(FORM_TAG)}$`, "i");

/** A form switch the model asked for: who (may be empty) and the form's name. */
export interface FormSwitch {
  who: string;
  form: string;
}

/** Takes the form tags out of a reply. Returns the text and every switch named, in order. */
export function stripForms(raw: string): { text: string; switches: FormSwitch[] } {
  const switches: FormSwitch[] = [];
  const read = (_: string, body: string) => {
    const b = body.trim();
    const colon = b.indexOf(":");
    if (b) switches.push(colon > 0 ? { who: b.slice(0, colon).trim(), form: b.slice(colon + 1).trim() } : { who: "", form: b });
    return "";
  };
  let text = raw.replace(TAG_RE, read).replace(OPEN_LINE_RE, read);
  if (text.includes("<")) text = text.replace(TAIL_RE, "");
  return { text, switches };
}

/** "abc" → "(?:a(?:b(?:c)?)?)?" so a half-written tag can be matched. */
function prefixPattern(word: string): string {
  return [...word].reduceRight((acc, ch) => `(?:${ch.replace(/[-]/g, "\\-")}${acc})?`, "");
}

/** The form a name means for a character: a Form's name or display name, or the default ("default", "normal", the card's name). */
export function resolveForm(c: Character, name: string): string | null {
  const n = name.trim().toLowerCase().replace(/[.!]+$/, "");
  if (!n) return null;
  const forms = namedForms(c);
  const hit =
    forms.find((f) => f.name.trim().toLowerCase() === n) ??
    forms.find((f) => f.displayName?.trim().toLowerCase() === n) ??
    forms.find((f) => namesMatch(f.name, n));
  if (hit) return hit.id;
  if (["default", "normal", "true form", "own form", "original", "none", "self", "herself", "himself", "themself", "themselves"].includes(n)) return DEFAULT_FORM;
  if (namesMatch(c.name, n)) return DEFAULT_FORM;
  return null;
}

/** Who a switch is for: the target named, or, with no name, the only one with a Form by that name. */
function switchTarget(s: FormSwitch, targets: FormTarget[]): { target: FormTarget; form: string } | null {
  if (s.who) {
    const t = targets.find((x) => namesMatch(x.name, s.who) || namedForms(x.character).some((f) => f.displayName && namesMatch(f.displayName, s.who)));
    const form = t ? resolveForm(t.character, s.form) : null;
    return t && form ? { target: t, form } : null;
  }
  const hits = targets.map((t) => ({ target: t, form: resolveForm(t.character, s.form) })).filter((h): h is { target: FormTarget; form: string } => !!h.form);
  // "default" fits everyone; with one target it's clear who.
  if (hits.length === 1) return hits[0]!;
  return targets.length === 1 && hits[0] ? hits[0] : null;
}

/**
 * The forms in effect after a reply: a picked form stays; on Auto, a tag in
 * the reply switches it; otherwise it stays as it was before the reply.
 * held: ids the player just switched with a [bracket] in the message this
 * reply answers, so the reply can't undo the player's switch straight away.
 */
export function formsAfterReply(raw: string, before: FormMap, picks: FormPicks, targets: FormTarget[], held: string[] = []): FormMap {
  const out: FormMap = {};
  const switched: FormMap = {};
  // The player's own character only changes form when the player says so.
  const switchable = targets.filter((t) => !t.player && !held.includes(t.id));
  for (const s of stripForms(raw).switches) {
    const hit = switchTarget(s, switchable);
    if (hit) switched[hit.target.id] = hit.form;
  }
  for (const t of targets) {
    const pick = picks[t.id];
    out[t.id] = pick && (pick === DEFAULT_FORM || formById(t.character, pick)) ? pick : (switched[t.id] ?? before[t.id] ?? DEFAULT_FORM);
  }
  return out;
}

/**
 * The forms in effect now: the player's pick, else the newest form saved with
 * a reply, else the default.
 */
export function formsNow(saved: (FormMap | undefined)[], picks: FormPicks, targets: FormTarget[]): FormMap {
  const out: FormMap = {};
  for (const t of targets) {
    const pick = picks[t.id];
    if (pick && (pick === DEFAULT_FORM || formById(t.character, pick))) {
      out[t.id] = pick;
      continue;
    }
    let found = DEFAULT_FORM;
    for (let i = saved.length - 1; i >= 0; i--) {
      const v = saved[i]?.[t.id];
      if (v) {
        found = v === DEFAULT_FORM || formById(t.character, v) ? v : DEFAULT_FORM;
        break;
      }
    }
    out[t.id] = found;
  }
  return out;
}

function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Who knows a Form's secret, as written in the prompt ({{user}} is filled in later). */
export function knowers(f: CharacterForm): string[] {
  return (f.knownBy ?? []).map((k) => k.trim()).filter(Boolean);
}

/**
 * The lines that tell the model which form someone is in, for the character's
 * section of the prompt (or an NPC's card). Empty for a character with no Forms.
 */
export function formLines(c: Character, id: string | undefined, storyName = c.name, player = false): string[] {
  if (!hasForms(c)) return [];
  const name = storyName.trim() || c.name.trim();
  const f = formById(c, id);
  const pronouns = formPronouns(c, id);
  if (!f) return [`Current form: Default, ${name} as ${pronounsSelf(c.pronouns)}${pronouns ? ` (${pronouns})` : ""}.`];
  const shown = f.displayName?.trim() || name;
  const lines = [
    `Current form: ${f.name.trim()}${shown !== name ? `. ${name} is appearing as ${shown}` : ""}${pronouns ? ` (${pronouns})` : ""}.`,
  ];
  if (f.appearance?.trim()) lines.push(`Appearance in this form: ${f.appearance.trim()}`);
  if (f.secret) {
    // The player knows their own secret; listing them as a knower would only confuse the model.
    const who = knowers(f).filter((k) => !player || k !== USER_KNOWS);
    const truth = `${shown === name ? `this form of ${name}` : shown} is really ${name}`;
    const own = c.pronouns?.trim();
    lines.push(
      who.length
        ? `This form is a secret. Only ${listNames(who)} know${who.length === 1 && who[0] !== USER_KNOWS ? "s" : ""} that ${truth}.`
        : `This form is a secret. Nobody else knows that ${truth}.`,
      `Everyone else believes ${shown} is exactly who they appear to be, and treats them that way${shown !== name ? `, calling them ${shown}` : ""}${pronouns ? ` and using ${pronouns}` : ""}${own && own !== pronouns ? `, never ${own}` : ""}.`,
    );
    if (f.knownNote?.trim()) lines.push(`About the secret: ${f.knownNote.trim()}`);
  }
  return lines;
}

function pronounsSelf(p: string | undefined): string {
  const first = (p ?? "").toLowerCase().split(/[/\s,]+/)[0];
  return first === "he" ? "himself" : first === "she" ? "herself" : first === "it" ? "itself" : "themselves";
}

/** A short reminder that travels with the newest message, so pronouns stay right. */
export function formReminder(c: Character, id: string | undefined, storyName = c.name): string {
  if (!hasForms(c)) return "";
  const name = storyName.trim() || c.name.trim();
  const f = formById(c, id);
  const pronouns = formPronouns(c, id);
  if (!f) return `${name} is in their default form${pronouns ? ` (${pronouns})` : ""}.`;
  const shown = f.displayName?.trim() || name;
  return `${name} is in the ${f.name.trim()} form${shown !== name ? `, appearing as ${shown}` : ""}${pronouns ? ` (${pronouns})` : ""}.`;
}

/** The system prompt section that lets the model switch forms, for everyone on Auto. */
export function formsInstruction(all: FormTarget[]): string {
  const targets = all.filter((t) => !t.player);
  if (!targets.length) return "";
  const lines = targets.map((t) => {
    const c = t.character;
    const def = `Default (${[t.name, c.pronouns?.trim()].filter(Boolean).join(", ")})`;
    const others = namedForms(c).map((f) => {
      const bits = [f.displayName?.trim(), formPronouns(c, f.id)].filter(Boolean);
      return `${f.name.trim()}${bits.length ? ` (${bits.join(", ")})` : ""}`;
    });
    return `- ${t.name}: ${[def, ...others].join("; ")}`;
  });
  const example = targets[0]!;
  return [
    "## Forms",
    "These characters can change form (a disguise put on or taken off, a transformation):",
    ...lines,
    `When a reply changes someone's form, put a hidden tag on its own line at the very start of the reply, such as ${`<${FORM_TAG}>${example.name}: ${namedForms(example.character)[0]?.name.trim() ?? "Default"}</${FORM_TAG}>`}. Only write it when the form actually changes in that reply. {{user}} never sees the tag, so never mention it in the story.`,
  ].join("\n");
}

/** True when two names are the same person: "John" for "John Carter" (the same rule as thoughts.ts). */
function namesMatch(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (!x || !y) return false;
  const words = (s: string) => s.split(/\s+/).filter(Boolean);
  return x === y || words(y).includes(x) || words(x).includes(y);
}

/** A fresh, empty Form. */
export function newForm(id: string, name = ""): CharacterForm {
  return { id, name };
}

/** True when a picture value means "show no picture here", rather than falling back. */
export const isNoImage = (image: string | undefined) => image === NO_IMAGE;

/**
 * Everyone in a story who has Forms: the story's own character (not the
 * Narrator), NPC cards attached to it that follow a character card with Forms
 * (side characters and more main characters), and the character the player
 * plays, last.
 */
export function formTargetsFor(
  character: Character | null,
  cards: { id: string; type: string; title: string; activation: string; link?: { kind: string; id: string } }[],
  characters: Character[],
  isNarratorId: (id: string) => boolean,
  player: Character | null = null,
): FormTarget[] {
  const out: FormTarget[] = [];
  if (character && !isNarratorId(character.id) && hasForms(character)) out.push({ id: character.id, name: character.name.trim(), character });
  for (const c of cards) {
    if (c.type !== "npc" || c.activation === "off" || c.link?.kind !== "character") continue;
    const src = characters.find((x) => x.id === c.link!.id);
    if (src && hasForms(src) && src.id !== character?.id && src.id !== player?.id) out.push({ id: c.id, name: c.title.trim() || src.name.trim(), character: src });
  }
  if (player && !isNarratorId(player.id) && hasForms(player) && !out.some((t) => t.id === player.id)) {
    out.push({ id: player.id, name: player.name.trim(), character: player, player: true });
  }
  return out;
}
