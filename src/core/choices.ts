import { stripReasoning } from "./thoughts";
import type { ChatTurn } from "./types";

/**
 * RPG mode's choices: the model ends each reply with up to three options for
 * what the player could do next, in LAISEE's own tag,
 *
 *   <laisee-choices>
 *   1. I ask Wren where the path leads.
 *   2. "We should turn back."
 *   3. I follow the tracks into the trees.
 *   </laisee-choices>
 *
 * which the app strips from the reply and shows as buttons on the stage. A
 * picked option is sent as the player's own message, so it is their turn like
 * anything they type. The block stays in the stored reply, so every version
 * (swipe) keeps its own options; it never goes back to the model.
 */

export const CHOICES_TAG = "laisee-choices";
/** The most options shown; the write-in box is always there besides them. */
export const MAX_CHOICES = 3;
/** Extra reply tokens asked for in RPG mode, so the block fits after a full-length reply. */
export const CHOICES_EXTRA_TOKENS = 90;
/** Longest option kept, in characters: anything longer is the model running on. */
const MAX_LENGTH = 160;

const BLOCK_RE = new RegExp(`<${CHOICES_TAG}>([\\s\\S]*?)(?:</${CHOICES_TAG}>|$)`, "gi");
/** A closing tag with no opening one, which some models write on its own. */
const STRAY_CLOSE_RE = new RegExp(`</${CHOICES_TAG}>`, "gi");

/**
 * Takes the choices block out of a stored or streaming reply. With more than
 * one block (a Continue that brought its own), the last one counts. `choices`
 * is null when the reply has no block at all.
 */
export function stripChoices(raw: string): { text: string; choices: string[] | null } {
  let choices: string[] | null = null;
  const text = raw
    .replace(BLOCK_RE, (_, body: string) => {
      choices = parseChoices(body);
      return "";
    })
    .replace(STRAY_CLOSE_RE, "")
    // Half a tag at the end while it streams in: "<laisee-ch".
    .replace(new RegExp(`<\\/?${prefixPattern(CHOICES_TAG)}$`, "i"), "");
  return { text, choices };
}

/** Reads the inside of a choices block: one option per line, numbering and bullets dropped. */
export function parseChoices(body: string): string[] {
  const out: string[] = [];
  for (const line of body.split("\n")) {
    const option = line
      // A half-written closing tag while it streams in.
      .replace(/<\/?[\w-]*$/, "")
      .replace(/^\s*(?:[-*•]|\(?\d{1,2}[.):]|\(?[a-cA-C][.)])\s*/, "")
      // "**Option 1:** …"
      .replace(/^\s*[*_]*(?:option|choice)\s*\d*[*_]*\s*[:.)-]\s*[*_]*\s*/i, "")
      .trim();
    if (!option || option.length > MAX_LENGTH) continue;
    if (out.some((o) => o.toLowerCase() === option.toLowerCase())) continue;
    out.push(option);
    if (out.length === MAX_CHOICES) break;
  }
  return out;
}

/** Writes options back as a block, the way they're stored. */
export function formatChoices(choices: string[]): string {
  return [`<${CHOICES_TAG}>`, ...choices.slice(0, MAX_CHOICES).map((c, i) => `${i + 1}. ${c}`), `</${CHOICES_TAG}>`].join("\n");
}

/** Puts options on the end of a reply, replacing any it already had. */
export function withChoices(raw: string, choices: string[] | null | undefined): string {
  const { text } = stripChoices(raw);
  return choices?.length ? `${text.trimEnd()}\n\n${formatChoices(choices)}` : text.trimEnd();
}

/** An option as the button shows it: Markdown emphasis marks dropped, quotes kept. */
export function choiceLabel(choice: string): string {
  return choice.replace(/\*\*?|__?/g, "").trim();
}

/**
 * Options mix action and speech, so spoken words must always be quoted to
 * tell the two apart.
 */
export const CHOICES_QUOTE_RULE =
  'Options can mix action and speech, so always put any spoken words in double quotation marks, even inside an action (I nod. "Lead the way.").';

/** What the system prompt asks for in RPG mode. With thoughts on, the choices come after their block. */
export function choicesInstruction(opts: { afterThoughts?: boolean } = {}): string {
  return [
    "## Choices",
    `End every reply with up to ${MAX_CHOICES} options for what {{user}} could do or say next, in exactly this format:`,
    `<${CHOICES_TAG}>`,
    "1. first option",
    "2. second option",
    "3. third option",
    `</${CHOICES_TAG}>`,
    `Each option is one short line, under 15 words, in {{user}}'s own voice: an action in first person ("I ask about the map.") or a line {{user}} says, in quotes. ${CHOICES_QUOTE_RULE} Make them clearly different from each other and true to the scene right now. They're only what {{user}} might do: never say how anyone reacts. Name only people already in the story. Give fewer when fewer make sense.`,
    opts.afterThoughts
      ? `Put this block last, after the inner thoughts block. Write nothing after it. The tag is always <${CHOICES_TAG}>, word for word.`
      : `Write nothing after the block. The tag is always <${CHOICES_TAG}>, word for word.`,
  ].join("\n");
}

/** A short reminder that travels with the player's newest message. */
export const CHOICES_REMINDER = `Last of all, add the <${CHOICES_TAG}> block: up to ${MAX_CHOICES} short options for {{user}}'s next move, one per line.`;

/**
 * The fallback request for a reply that came back without options: a short
 * second call that writes just the block.
 */
export function choicesTurns(ctx: { characterName: string; playerName: string; playerMessage: string; reply: string }): ChatTurn[] {
  return [
    {
      role: "system",
      content: [
        `You suggest what the player, ${ctx.playerName}, could do next in an interactive story. Answer with only this block and nothing else:`,
        `<${CHOICES_TAG}>`,
        "1. first option",
        "2. second option",
        "3. third option",
        `</${CHOICES_TAG}>`,
        `Each option is one short line, under 15 words, in ${ctx.playerName}'s own voice: an action in first person ("I ask about the map.") or a line ${ctx.playerName} says, in quotes. ${CHOICES_QUOTE_RULE} Make them clearly different and true to the scene. Never say how anyone reacts, and name only people in the story.`,
      ].join("\n"),
    },
    {
      role: "user",
      content: `${ctx.playerName}: ${ctx.playerMessage.trim() || "(no message)"}\n\n${ctx.characterName}: ${ctx.reply.trim()}\n\nWrite ${ctx.playerName}'s options for what to do next.`,
    },
  ];
}

/** Reads the fallback call's answer, with or without the tags around it. */
export function parseChoicesAnswer(answer: string): string[] {
  const clean = stripReasoning(answer).trim();
  const inTag = stripChoices(clean).choices;
  if (inTag) return inTag;
  return parseChoices(clean.replace(/^```\w*\n?|```$/g, ""));
}

/** "abc" → "(?:a(?:b(?:c)?)?)?" so a half-written tag can be matched. */
function prefixPattern(word: string): string {
  return [...word].reduceRight((acc, ch) => `(?:${ch.replace(/[-]/g, "\\-")}${acc})?`, "");
}
