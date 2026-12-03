import type { Character, Expression } from "./cards/types";
import { isNarrator } from "./narrator";

/**
 * Expressions: extra portraits for a character, each under a name such as
 * "smug" or "angry". When a character has any, the model starts each reply
 * with a hidden tag naming one,
 *
 *   <laisee-face>smug</laisee-face>
 *
 * which the app strips from the chat and uses to pick the portrait shown
 * beside that reply. A missing or unknown name shows the main portrait.
 *
 * Each expression has a keyword: lower case, words joined ("veryangry").
 * A mood picks an expression when one of its words is a keyword, so
 * "Angry and miserable" picks "angry"; the first match wins. The mood the
 * player sets in the chat header goes first, then the model's tag. The mood
 * that Character's Thoughts reports is not used, and expressions work whether
 * thoughts are on or off.
 *
 * The tag stays in the stored reply, so every version (swipe) of a reply
 * keeps its own expression and a JSON backup keeps them all.
 */

export const FACE_TAG = "laisee-face";
/** Most expressions one character can have. */
export const MAX_EXPRESSIONS = 40;
/** Longest expression name, in characters. */
export const EXPRESSION_NAME_LIMIT = 24;

const FACE_RE = new RegExp(`<${FACE_TAG}>\\s*([^<>\\n]{0,80}?)\\s*</${FACE_TAG}>[ \\t]*\\n?`, "gi");
// The model forgot the closing tag but ended the line: "<laisee-face>smug\n".
const OPEN_LINE_RE = new RegExp(`^\\s*<${FACE_TAG}>\\s*([^<>\\n]{1,80}?)\\s*\\n`, "i");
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
      .map((e) => ({ name: e.name, image: e.image }));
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
    out.push({ name: key, image: e.image });
  }
  return out;
}

/**
 * The expression a mood triggers. The mood is read phrase by phrase, a phrase
 * ending at a comma, full stop, semicolon or similar. Within a phrase the
 * whole phrase matches first ("very angry" → "veryangry"); otherwise its
 * words are read left to right, and the first word (or run of words) that is
 * a keyword wins, so "Angry and miserable" triggers "angry" even when
 * "miserable" exists too. Words never join across phrases, so "Calm. Very,
 * angry" triggers "angry", not "veryangry". Null when nothing matches.
 */
export function findExpression(character: Pick<Character, "id" | "expressions"> | null | undefined, mood: string): Expression | null {
  const list = usableExpressions(character);
  if (!list.length || !mood.trim()) return null;
  const byKey = new Map(list.map((e) => [e.name, e]));
  for (const phrase of moodPhrases(mood)) {
    const words = moodWords(phrase);
    if (!words.length) continue;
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
  return null;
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
  character: Pick<Character, "id" | "avatar" | "expressions"> | null | undefined,
  raw: string | null | undefined,
  playerMood = "",
): string {
  if (!character) return "";
  const face = raw ? stripFace(raw).face : "";
  return (findExpression(character, playerMood) ?? findExpression(character, face))?.image || character.avatar;
}

/** What the system prompt asks for when the character has expressions. */
export function expressionInstruction(names: string[]): string {
  return [
    "## Expression",
    `Start every reply with a hidden tag naming {{char}}'s facial expression at that moment, chosen from this list: ${names.join(", ")}. Use exactly this format on its own line:`,
    faceTag(names[0] ?? "neutral"),
    "Pick the one that fits best. {{user}} never sees the tag, so never mention it in the story.",
  ].join("\n");
}

/** A short reminder that travels with the player's newest message. */
export const EXPRESSION_REMINDER = `Start your reply with the <${FACE_TAG}> tag.`;

/** "abc" → "(?:a(?:b(?:c)?)?)?" so a half-written tag can be matched. */
function prefixPattern(word: string): string {
  return [...word].reduceRight((acc, ch) => `(?:${ch.replace(/[-]/g, "\\-")}${acc})?`, "");
}

/**
 * The actions in a player's message: the parts in *asterisks* (or _underscores_),
 * the usual roleplay way of writing what a character does, as in
 * "*grins* Fine, I'll come." → "grins".
 */
export function actionText(text: string): string {
  const out: string[] = [];
  for (const m of text.matchAll(/(?<![\w*])\*(?!\s)([^*\n]+?)\*(?!\*)|(?<![\w_])_(?!\s)([^_\n]+?)_(?![\w_])/g)) out.push((m[1] ?? m[2] ?? "").trim());
  // Joined with commas so each action is its own phrase: "*very* … *angry*" never reads as "very angry".
  return out.filter(Boolean).join(", ");
}

/**
 * The portrait beside one of the player's own messages. The player writes
 * these, so there is no model tag to read. In order: the mood the player set
 * for their persona in the chat header (only where `mood` is passed, which is
 * for the latest message), then a keyword in the message's *actions*, then
 * the persona's main portrait. Empty when the persona has no portrait at all.
 */
export function personaPortraitFor(
  persona: { id: string; avatar?: string; expressions?: Expression[] } | null | undefined,
  text: string,
  mood = "",
): string {
  if (!persona) return "";
  const owner = { id: persona.id, expressions: persona.expressions ?? [] };
  return (findExpression(owner, mood) ?? findExpression(owner, actionText(text)))?.image || persona.avatar || "";
}
