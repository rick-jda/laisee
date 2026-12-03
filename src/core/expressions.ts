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
 * This is deliberately separate from the mood switcher and the mood that
 * Character's Thoughts reports: expressions work whether thoughts are on or
 * off, and the names are whatever the character's images are called.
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

/** Lower case, single spaces, no punctuation: how names are compared. */
export function normalizeExpressionName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\s_-]+/g, " ")
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .replace(/ +/g, " ")
    .trim();
}

/** A tidy expression name from an image's file name: "Mira_Angry.png" → "angry" when the character is Mira. */
export function expressionNameFromFile(fileName: string, characterName = ""): string {
  const who = normalizeExpressionName(characterName);
  let name = normalizeExpressionName(fileName.replace(/\.[a-z0-9]+$/i, ""));
  if (who && name.startsWith(`${who} `)) name = name.slice(who.length + 1);
  return name.slice(0, EXPRESSION_NAME_LIMIT).trim();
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

/** The expressions the model can pick from: named, with an image, first of each name. The Narrator has none. */
export function usableExpressions(character: Pick<Character, "id" | "expressions"> | null | undefined): Expression[] {
  if (!character || isNarrator(character.id)) return [];
  const seen = new Set<string>();
  const out: Expression[] = [];
  for (const e of character.expressions ?? []) {
    const key = normalizeExpressionName(e.name);
    if (!key || !e.image || seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

/** The expression with this name, or null when the character has none by that name. */
export function findExpression(character: Pick<Character, "id" | "expressions"> | null | undefined, face: string): Expression | null {
  const key = normalizeExpressionName(face);
  if (!key) return null;
  return usableExpressions(character).find((e) => normalizeExpressionName(e.name) === key) ?? null;
}

/**
 * The portrait for one of the character's replies: the expression it named,
 * or the main portrait when it named none or one the character doesn't have.
 * Empty when the character has no portrait at all.
 */
export function portraitFor(character: Pick<Character, "id" | "avatar" | "expressions"> | null | undefined, raw: string | null | undefined): string {
  if (!character) return "";
  const face = raw ? stripFace(raw).face : "";
  return findExpression(character, face)?.image || character.avatar;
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
