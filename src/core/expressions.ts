import { parseOwnLighting } from "./lighting";
import { parseOwnFrame } from "./framing";
import type { Character, Expression } from "./cards/types";
import { moodRelatives } from "./moodFamilies";
import { isNarrator } from "./narrator";

/** The entry at the end of a named tag that lists who is present (see core/stage). */
export const PRESENT_KEY = "present";

/**
 * Expressions: extra portraits for a character, each under a name such as
 * "smug" or "angry". When a character has any, the model starts each reply
 * with a hidden tag naming one,
 *
 *   <laisee-face>smug</laisee-face>
 *
 * which the app strips from the chat and uses to pick the portrait shown
 * beside that reply. When none is close the model writes "none"; that, or a
 * missing or unknown name, shows the main portrait.
 *
 * Each expression has a keyword: lower case, words joined ("veryangry"),
 * plus optional "also matches" words. A mood picks an expression when one of
 * its words is one of those (or, failing that, a near-synonym; see
 * findExpression), so
 * "Angry and miserable" picks "angry"; the first match wins. The mood the
 * player sets in the chat header goes first, then the model's tag. The mood
 * that Character's Thoughts reports is not used, and expressions work whether
 * thoughts are on or off.
 *
 * The tag stays in the stored reply, so every version (swipe) of a reply
 * keeps its own expression and a JSON backup keeps them all.
 */

export const FACE_TAG = "laisee-face";
/** What the model writes when no expression fits; it shows the main portrait. */
export const NO_FACE = "none";
/**
 * A picture slot set to "No image": it shows no picture (the letter
 * placeholder, or no sprite) instead of falling back to the main one. An empty
 * slot is "Default", which falls back.
 */
export const NO_IMAGE = "none";

/** A picture as shown: "No image" becomes "". */
export function shownImage(image: string | undefined): string {
  return !image || image === NO_IMAGE ? "" : image;
}

/** Most expressions one character can have. */
export const MAX_EXPRESSIONS = 40;
/** Longest expression name, in characters. */
export const EXPRESSION_NAME_LIMIT = 24;

const FACE_RE = new RegExp(`<${FACE_TAG}>\\s*([^<>\\n]{0,480}?)\\s*</${FACE_TAG}>[ \\t]*\\n?`, "gi");
// The model forgot the closing tag but ended the line: "<laisee-face>smug\n".
const OPEN_LINE_RE = new RegExp(`^\\s*<${FACE_TAG}>\\s*([^<>\\n]{1,480}?)\\s*\\n`, "i");
// Still streaming in: an opening tag with no line break after it yet.
const STREAMING_RE = new RegExp(`^\\s*<${FACE_TAG}>[^\\n]*$`, "i");

/**
 * Takes the expression tag out of a reply. Returns the text without any tags
 * and the first expression named, or "" when there is none.
 */
export function stripFace(raw: string): { text: string; face: string } {
  let face = "";
  let text = raw.replace(FACE_RE, (_, name: string) => {
    if (!face) face = name.trim();
    return "";
  });
  const open = OPEN_LINE_RE.exec(text);
  if (open) {
    if (!face) face = open[1]!.trim();
    text = text.slice(open[0].length);
  }
  if (STREAMING_RE.test(text)) text = "";
  // The first few characters of the tag, before it can be recognised: "<laisee-f".
  else if (new RegExp(`^\\s*<${prefixPattern(FACE_TAG)}$`, "i").test(text)) text = "";
  return { text: text.replace(/^\s+/, ""), face };
}

/**
 * With several main characters the tag names each one's expression:
 * "Ana: smug; Ben: none". Returns the part for `name`. A tag without names
 * belongs to the story's first main character, so `whole` says whether
 * that's who is asking.
 */
export function faceFor(face: string, name: string | undefined, whole = true): string {
  const pairs = [...face.matchAll(/([^:;,]+?)\s*:\s*([^;]*)/g)];
  if (!pairs.length) return whole ? face : "";
  const want = (name ?? "").trim().toLowerCase();
  const hit = pairs.find((p) => p[1]!.trim().toLowerCase() === want);
  return hit ? hit[2]!.trim() : "";
}

/** The tag as stored and sent to the model. */
export function faceTag(face: string): string {
  return face ? `<${FACE_TAG}>${face}</${FACE_TAG}>` : "";
}

/** Puts an expression tag back on the front of a reply, replacing any it had. */
export function withFace(raw: string, face: string): string {
  const { text } = stripFace(raw);
  return face ? `${faceTag(face)}\n${text}` : text;
}

/**
 * An expression's keyword, as the engine uses it everywhere (matching, the
 * prompt, file names on export): lower case, letters and digits only, words
 * joined. "Very Angry!" → "veryangry".
 */
export function expressionKeyword(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").slice(0, EXPRESSION_NAME_LIMIT);
}

/** The words of a mood, each as a keyword: "Angry and miserable" → ["angry", "and", "miserable"]. */
function moodWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** A keyword from an image's file name: "Mira_Angry.png" → "angry" when the character is Mira. */
export function expressionNameFromFile(fileName: string, characterName = ""): string {
  const words = moodWords(fileName.replace(/\.[a-z0-9]+$/i, ""));
  const who = moodWords(characterName);
  // Drop the character's name from the front: "mira_angry", "mira-angry".
  if (who.length && words.length > who.length && who.every((w, i) => words[i] === w)) words.splice(0, who.length);
  return expressionKeyword(words.join(""));
}

/** Reads a stored expression list, ignoring anything malformed. */
export function parseExpressions(json: string | null | undefined): Expression[] {
  try {
    const v: unknown = JSON.parse(json || "[]");
    if (!Array.isArray(v)) return [];
    return v
      .filter((e): e is Expression => !!e && typeof e === "object" && typeof (e as Expression).name === "string" && typeof (e as Expression).image === "string")
      .map((e) => {
        const also = Array.isArray(e.also) ? e.also.filter((a): a is string => typeof a === "string") : [];
        const light = parseOwnLighting(e.light);
        const frame = parseOwnFrame(e.frame);
        return { name: e.name, image: e.image, ...(also.length ? { also } : {}), ...(light ? { light } : {}), ...(frame ? { frame } : {}) };
      });
  } catch {
    return [];
  }
}

/** The expressions the model can pick from: with a keyword and an image, first of each keyword. The Narrator has none. */
export function usableExpressions(character: Pick<Character, "id" | "expressions"> | null | undefined): Expression[] {
  if (!character || isNarrator(character.id)) return [];
  const seen = new Set<string>();
  const out: Expression[] = [];
  for (const e of character.expressions ?? []) {
    const key = expressionKeyword(e.name);
    if (!key || !e.image || seen.has(key)) continue;
    seen.add(key);
    const also = cleanAlso(e.also ?? [], key);
    // A sprite's framing rides along, so the picture picked keeps how it stands (see core/framing).
    out.push({ name: key, image: e.image, ...(also.length ? { also } : {}), ...(e.frame ? { frame: e.frame } : {}), ...(e.pose ? { pose: e.pose } : {}) });
  }
  return out;
}

/** Most "also matches" words one expression can have. */
export const MAX_ALSO = 12;

/**
 * An expression's "also matches" words, as the engine keeps them: each one a
 * keyword, no blanks, no repeats, not the expression's own keyword.
 * Accepts a list or the comma-separated text typed in the editor.
 */
export function cleanAlso(words: string[] | string, ownKeyword = ""): string[] {
  const list = typeof words === "string" ? words.split(/[,;\n]+/) : words;
  const out: string[] = [];
  for (const w of list) {
    const k = expressionKeyword(w);
    if (k && k !== ownKeyword && !out.includes(k)) out.push(k);
  }
  return out.slice(0, MAX_ALSO);
}

/**
 * The expression a mood triggers, or null when nothing matches.
 *
 * The mood is read phrase by phrase, a phrase ending at a comma, full stop,
 * semicolon or similar; words never join across phrases, so "Calm. Very,
 * angry" triggers "angry", not "veryangry". In order:
 *
 * 1. A keyword or "also matches" word. Within a phrase the whole phrase is
 *    tried first ("very angry" → "veryangry"), then its words left to right,
 *    each with the longest run of words starting there. The first hit wins,
 *    so "Angry and miserable" triggers "angry" even when "miserable" exists.
 * 2. Only when nothing matched: a word from the same mood family (see
 *    moodFamilies.ts), keeping the words before it, so "slightly amused"
 *    tries "slightlyhappy", then "happy". "Angry" never maps to "happy".
 */
export function findExpression(
  character: Pick<Character, "id" | "expressions"> | null | undefined,
  mood: string,
  options: FindOptions = {},
): Expression | null {
  const { families = true, lastPhraseFirst = false } = options;
  const list = usableExpressions(character);
  if (!list.length || !mood.trim()) return null;
  const byKey = new Map<string, Expression>();
  for (const e of list) if (!byKey.has(e.name)) byKey.set(e.name, e);
  for (const e of list) for (const a of e.also ?? []) if (!byKey.has(a)) byKey.set(a, e);
  const phrases = moodPhrases(mood)
    .map(moodWords)
    .filter((w) => w.length);
  if (lastPhraseFirst) phrases.reverse();
  for (const words of phrases) {
    const whole = byKey.get(expressionKeyword(words.join("")));
    if (whole) return whole;
    for (let i = 0; i < words.length; i++) {
      // The longest run starting here, so "very angry" beats "very" when both exist.
      for (let j = words.length; j > i; j--) {
        const hit = byKey.get(words.slice(i, j).join(""));
        if (hit) return hit;
      }
    }
  }
  if (!families) return null;
  for (const words of phrases) {
    for (let i = 0; i < words.length; i++) {
      for (const relative of moodRelatives(words[i]!)) {
        // The longest run of words before it, so "slightly amused" finds "slightlyhappy" before "happy".
        for (let k = 0; k <= i; k++) {
          const hit = byKey.get(words.slice(k, i).join("") + relative);
          if (hit) return hit;
        }
      }
    }
  }
  return null;
}

export interface FindOptions {
  /** Try near-synonyms from the same mood family when nothing matches. On by default; off for location variants. */
  families?: boolean;
  /** Read the phrases from last to first, so the latest mention in a passage wins. */
  lastPhraseFirst?: boolean;
}

/**
 * A mood split into phrases at punctuation that ends a thought: commas, full
 * stops, semicolons, colons, ! ? … slashes, brackets, quotes and line breaks.
 * Hyphens, underscores and apostrophes stay inside a phrase ("slightly-angry").
 */
function moodPhrases(text: string): string[] {
  return text.split(/[,.;:!?…/\\|()[\]{}"“”\n]+/u);
}

/**
 * The portrait for one of the character's replies. In order: the mood the
 * player typed or picked in the chat header (only where `playerMood` is
 * passed, which is for the character's current look), then the expression
 * the reply's tag names, then the main portrait. Empty when the character has
 * no portrait at all.
 */
export function portraitFor(
  character: (Pick<Character, "id" | "avatar" | "expressions"> & { sprites?: Expression[]; name?: string }) | null | undefined,
  raw: string | null | undefined,
  playerMood = "",
): string {
  if (!character) return "";
  const named = raw ? faceFor(stripFace(raw).face, character.name) : "";
  // "none" means the model found no close expression, so the main portrait shows.
  const face = expressionKeyword(named) === NO_FACE ? "" : named;
  const hit = findExpression(character, playerMood) ?? findExpression(character, face) ?? viaSprite(character, face);
  return shownImage(hit ? hit.image : character.avatar);
}

/**
 * The model may name a sprite that has no expression of its own (see
 * faceNames in sprites.ts). Then the sprite's "also matches" words pick the
 * portrait, so the chat shows the look the Visual Novel stage showed.
 */
function viaSprite(character: Pick<Character, "id" | "expressions"> & { sprites?: Expression[] }, face: string): Expression | null {
  if (!face || !character.sprites?.length) return null;
  const sprite = findExpression({ id: character.id, expressions: character.sprites }, face, { families: false });
  return sprite?.also?.length ? findExpression(character, sprite.also.join(", ")) : null;
}

/** What the system prompt asks for when the character has expressions. */
export function expressionInstruction(names: string[]): string {
  return [
    "## Expression",
    `Start every reply with a hidden tag naming {{char}}'s facial expression at that moment, chosen from this list: ${names.join(", ")}. Use exactly this format on its own line:`,
    faceTag(names[0] ?? "neutral"),
    `Pick the one that fits best. If none of them is close to how {{char}} looks right now, write ${faceTag(NO_FACE)} instead of forcing a poor match. {{user}} never sees the tag, so never mention it in the story.`,
  ].join("\n");
}

/** What someone without a list of their own is asked for in the named tag. */
export const FREE_MOOD = "any one word for their mood";

/**
 * The Expression section when the tag names people: with several main
 * characters, or with side characters who have sprites. The tag names each
 * listed character who speaks or does something in the reply, with their
 * expression, then lists everyone still present in the scene, silent ones
 * included, so the Visual Novel stage knows who to show and who has left
 * (see core/stage). Someone with no list (`faces` empty) gets a free one-word mood.
 */
export function expressionInstructionFor(people: { name: string; faces: string[] }[]): string {
  const shown = people.slice(0, 2);
  const example = [...shown.map((p) => `${p.name}: ${p.faces[0] ?? "calm"}`), `present: ${shown.map((p) => p.name).join(", ")}`].join("; ");
  return [
    "## Expression",
    "Start every reply with one hidden tag naming each of these characters who speaks or does something in the reply, with their facial expression at that moment, chosen from their own list:",
    ...people.map((p) => `- ${p.name}: ${p.faces.length ? p.faces.join(", ") : FREE_MOOD}`),
    "Leave out anyone who is only mentioned or isn't in the scene, and never name {{user}}.",
    `End the tag with ${PRESENT_KEY}: followed by the names of every character still in the scene when the reply ends, including those who stay silent, separated by commas. Leave out anyone who has left, and never name {{user}}. If no one is, write ${PRESENT_KEY}: ${NO_FACE}.`,
    "Use exactly this format on its own line, each name followed by a colon, separated by semicolons:",
    faceTag(example),
    `If none on someone's list is close to how they look right now, write ${NO_FACE} for them. {{user}} never sees the tag, so never mention it in the story.`,
  ].join("\n");
}

/** A short reminder that travels with the player's newest message. */
export const EXPRESSION_REMINDER = `Start your reply with the <${FACE_TAG}> tag.`;

/** "abc" → "(?:a(?:b(?:c)?)?)?" so a half-written tag can be matched. */
function prefixPattern(word: string): string {
  return [...word].reduceRight((acc, ch) => `(?:${ch.replace(/[-]/g, "\\-")}${acc})?`, "");
}

/** What ends a phrase for a half-open action: the same breaks as moodPhrases, plus asterisks. */
const PHRASE_PART = `[^*\\n,.;:!?…/\\\\|()[\\]{}"“”]`;
const HALF_OPEN_RE = new RegExp(`(?<![\\w*])\\*(?!\\s)(${PHRASE_PART}+)|(${PHRASE_PART}+?)(?<!\\s)\\*(?![\\w*])`, "gu");

/**
 * The actions in a player's message: the parts in *asterisks* (or _underscores_),
 * the usual roleplay way of writing what a character does, as in
 * "*grins* Fine, I'll come." → "grins".
 *
 * A lone asterisk counts too, before or after the words: "*very angry, fine"
 * reads "very angry" up to the comma, and "Fine, very angry* he says" reads
 * "very angry" back to the comma. A half-open action runs to the nearest
 * phrase break (see moodPhrases), so it never reaches into the next sentence.
 * An asterisk with a space on both sides ("2 * 3") is not an action.
 */
export function actionText(text: string): string {
  const found: { at: number; text: string }[] = [];
  const pairs = /(?<![\w*])\*(?!\s)([^*\n]+?)\*(?!\*)|(?<![\w_])_(?!\s)([^_\n]+?)_(?![\w_])/g;
  // Closed actions first; then blank them out so their asterisks can't start a half-open one.
  const rest = text.replace(pairs, (whole: string, a: string | undefined, b: string | undefined, at: number) => {
    found.push({ at, text: (a ?? b ?? "").trim() });
    return "\n".repeat(whole.length);
  });
  if (rest.includes("*")) for (const m of rest.matchAll(HALF_OPEN_RE)) found.push({ at: m.index ?? 0, text: (m[1] ?? m[2] ?? "").trim() });
  // Joined with commas so each action is its own phrase: "*very* … *angry*" never reads as "very angry".
  return found
    .sort((x, y) => x.at - y.at)
    .map((f) => f.text)
    .filter(Boolean)
    .join(", ");
}

/**
 * Splits plain text (no closed *pairs* left in it) into runs, marking the
 * half-open actions the same way actionText reads them: "*shakes head" or
 * "very angry*", up to the nearest phrase break. The lone asterisk is dropped
 * and spaces at the edge of an action stay outside it, so "*shakes head. No."
 * shows as an action, then ". No.". Used to show the player's own lines.
 */
export function splitHalfOpen(text: string): { action: boolean; text: string }[] {
  const out: { action: boolean; text: string }[] = [];
  const push = (action: boolean, t: string) => {
    if (t) out.push({ action, text: t });
  };
  let last = 0;
  if (text.includes("*"))
    for (const m of text.matchAll(HALF_OPEN_RE)) {
      const at = m.index ?? 0;
      const inner = m[1] ?? m[2] ?? "";
      const lead = inner.length - inner.trimStart().length;
      const words = inner.trim();
      if (!words) continue;
      push(false, text.slice(last, at) + inner.slice(0, lead));
      push(true, words);
      // Trailing spaces inside a leading-asterisk run go back to the plain text.
      push(false, m[1] !== undefined ? inner.slice(lead + words.length) : "");
      last = at + m[0].length;
    }
  push(false, text.slice(last));
  return out;
}

/**
 * The portrait beside one of the player's own messages. The player writes
 * these, so there is no model tag to read. In order: the mood the player set
 * for their persona in the chat header (only where `mood` is passed, which is
 * for the latest message), then a keyword in the message's *actions*, then
 * one in the *actions* of the Author's note it was sent with, then the
 * persona's main portrait. Empty when the persona has no portrait at all.
 */
export function personaPortraitFor(
  persona: { id: string; avatar?: string; expressions?: Expression[] } | null | undefined,
  text: string,
  mood = "",
  note = "",
): string {
  if (!persona) return "";
  const owner = { id: persona.id, expressions: persona.expressions ?? [] };
  const hit = findExpression(owner, mood) ?? findExpression(owner, actionText(text)) ?? findExpression(owner, actionText(note));
  return shownImage(hit ? hit.image : persona.avatar);
}
