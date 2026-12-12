import { CHOICES_TAG, stripChoices, withChoices } from "./choices";
import { stripBeats, type Beats } from "./beats";
import { faceTag, stripFace } from "./expressions";
import { stripForms } from "./forms";
import type { ChatTurn } from "./types";

/**
 * Character's Thoughts: when the player turns it on, the model ends each reply
 * with a private block in LAISEE's own tag,
 *
 *   <laisee-inner>
 *   who: Mira
 *   mood: Nervous
 *   thoughts: He hasn't noticed the letter. Good.
 *   </laisee-inner>
 *
 * which the app strips from the chat and shows in the thoughts strip. The tag
 * is deliberately not <think>, <thinking>, <reasoning> or <thoughts>, which
 * reasoning models use for their own working; those blocks are stripped too,
 * so they never show up in the chat or as thoughts.
 *
 * The block stays in the stored reply, so every version (swipe) of a reply
 * keeps its own thoughts and a JSON backup keeps them all.
 *
 * Replies saved before the rename to LAISEE use <lmrp-inner>; those are still
 * read, and are rewritten in the new tag whenever they go back to the model.
 *
 * "laisee" reads like a name, so models sometimes swap in whoever is thinking:
 * <mira-inner>, or <john-inner> for the player's own persona. Any <name-inner>
 * block is read as thoughts too, with the name as "who" when the block has no
 * who line, so it never shows up as raw tags in the chat.
 */

export const INNER_TAG = "laisee-inner";
/** The tag from before the rename, still found in older stories. */
export const LEGACY_INNER_TAG = "lmrp-inner";
/** Our tag, the old one, or one with a name in place of "laisee": <mira-inner>. */
const ANY_INNER_TAG = `(?:[\\p{L}\\p{N}_.'’-]+?-inner)`;

export interface Thought {
  /** Who is thinking. Empty means the story's own character. "Narrator" marks a narrator's aside. */
  who: string;
  /** One word from the model, such as "Nervous"; empty when it gave none. */
  mood: string;
  text: string;
  /** The block never closed: the reply ran out of room mid-thought. */
  cut?: boolean;
}

/**
 * Extra reply tokens asked for while Character's Thoughts is on, so the block
 * at the end has room after a full-length reply instead of being cut off.
 */
export const THOUGHTS_EXTRA_TOKENS = 160;

const INNER_RE = new RegExp(`<(${ANY_INNER_TAG})>([\\s\\S]*?)(?:</${ANY_INNER_TAG}>|$)`, "giu");
const REASONING_TAGS = ["think", "thinking", "reasoning"];

/** Removes reasoning models' working (<think>…</think> and friends) from a reply. */
export function stripReasoning(text: string): string {
  let t = text;
  for (const tag of REASONING_TAGS) {
    t = t.replace(new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`, "gi"), "");
    // Still open: only when the reply starts with it, so a stray "<think>" mid-story isn't eaten.
    t = t.replace(new RegExp(`^\\s*<${tag}>[\\s\\S]*$`, "i"), "");
    // Some chat templates put the opening tag in the prompt, so only the close arrives.
    const close = new RegExp(`^[\\s\\S]*?</${tag}>`, "i");
    if (!new RegExp(`<${tag}>`, "i").test(t)) t = t.replace(close, "");
  }
  return t.replace(/^\s+/, "");
}

/**
 * Splits a stored or streaming reply into what the chat shows, the
 * character's thoughts and the expression it named (see expressions.ts).
 * Reasoning blocks are dropped from all of them.
 */
export function splitReply(raw: string): { text: string; thought: Thought | null; face: string; choices?: string[]; beats?: Beats | null } {
  const reasoned = stripReasoning(raw);
  // Beat blocks are staging, not story: out before anything reads the text,
  // the way the choices block is (see beats.ts).
  const { text: unbeaten, beats } = stripBeats(reasoned);
  const { text: unchosen, choices } = stripChoices(unbeaten);
  const { text: clean, face } = stripFace(stripForms(unchosen).text);
  let body: string | null = null;
  let tagName = "";
  const text = clean
    .replace(INNER_RE, (_, tag: string, inner: string) => {
      body = inner;
      tagName = tag;
      return "";
    })
    // Half a tag at the end while it streams in: "<laisee-in".
    .replace(new RegExp(`<\\/?${prefixPattern(INNER_TAG)}$`, "i"), "")
    .trimEnd();
  const closed = body !== null && new RegExp(`</${ANY_INNER_TAG}>`, "iu").test(clean.slice(clean.search(new RegExp(`<${ANY_INNER_TAG}>`, "iu"))));
  // Still streaming: the closing tag may be half written ("</laisee-inn"); it isn't part of the thought.
  if (body !== null && !closed) body = (body as string).replace(/<\/?[\p{L}\p{N}_.'’-]*$/u, "");
  let thought = body === null ? null : parseThought(body);
  // <mira-inner> with no who line: the tag says who.
  if (thought && !thought.who) thought = { ...thought, who: nameFromTag(tagName) };
  // An opening tag with no closing one after it: the model stopped mid-thought.
  if (thought && !closed) {
    thought = { ...thought, cut: true };
  }
  // RPG mode's options, when the reply has a choices block (see choices.ts).
  return { text, thought, face, choices: choices ?? undefined, beats: beats ?? undefined };
}

/** The reply as the chat shows it: no thoughts, no expression tag, no reasoning. */
export function visibleText(raw: string): string {
  return splitReply(raw).text;
}

/** Reads the inside of a thoughts block. Free text without labels is taken as the thought itself. */
export function parseThought(body: string): Thought | null {
  const out: Thought = { who: "", mood: "", text: "" };
  const loose: string[] = [];
  let current: "text" | null = null;
  // Labels run together on one line ("who: Mira, mood: Wary, thoughts: …") go on lines of their own,
  // or the name would swallow the rest while it streams in.
  const lines = body.replace(/[ \t]*[,;|]?[ \t]+(?=[*_]*(?:who|mood|feeling|thoughts?)[*_]*[ \t]*:)/gi, "\n").split("\n");
  for (const line of lines) {
    const m = /^\s*[*_]*(who|name|character|mood|feeling|thoughts?|inner|aside)[*_]*\s*:\s*(.*)$/i.exec(line);
    if (m) {
      const key = m[1]!.toLowerCase();
      const value = m[2]!.trim();
      // A name, not a sentence: anything longer is the model running on, not who it is.
      if (key === "who" || key === "name" || key === "character") out.who = clean(value).length <= 40 ? clean(value) : "";
      else if (key === "mood" || key === "feeling") out.mood = moodWord(value);
      else {
        out.text = value;
        current = "text";
      }
      continue;
    }
    if (current === "text") out.text += line.trim() ? `${out.text ? " " : ""}${line.trim()}` : "";
    else if (line.trim()) loose.push(line.trim());
  }
  if (!out.text) out.text = loose.join(" ");
  out.text = out.text.replace(/^["“](.*)["”]$/s, "$1").trim();
  if (!out.text) return null;
  return out;
}

/** Writes a thought back as a block, the way it's stored and fed to the model. */
export function formatThought(t: Thought): string {
  return [`<${INNER_TAG}>`, t.who && `who: ${t.who}`, t.mood && `mood: ${t.mood}`, `thoughts: ${t.text}`, `</${INNER_TAG}>`].filter(Boolean).join("\n");
}

/** Puts a thought on the end of a reply, replacing any it already had. The expression tag and RPG choices stay. */
export function withThought(raw: string, t: Thought | null): string {
  const { text, face, choices } = splitReply(raw);
  const body = face ? `${faceTag(face)}\n${text}` : text;
  return withChoices(t ? `${body}\n\n${formatThought(t)}` : body, choices);
}

/**
 * A reply after Continue: the words it had (`joined`, old words plus the new
 * ones) keep the expression and thoughts of the reply as it was (`before`)
 * unless the continuation brought its own. The expression tag goes back on
 * the front, so the reply's portrait doesn't fall back to the main one.
 */
export function continuedReply(before: string, joined: string): string {
  const old = splitReply(before);
  const now = splitReply(joined);
  // RPG choices come only from the continuation (withThought keeps the joined text's own):
  // the old ones were for where the reply used to end.
  const kept = withThought(joined, now.thought ?? old.thought);
  const face = now.face || old.face;
  const { text } = stripFace(kept);
  return face ? `${faceTag(face)}\n${text}` : text;
}

/** "mira-inner" → "Mira"; our own tags name nobody. */
function nameFromTag(tag: string): string {
  const name = tag.replace(/-inner$/i, "");
  if (!name || [INNER_TAG, LEGACY_INNER_TAG].some((t) => t.replace(/-inner$/, "") === name.toLowerCase())) return "";
  return name
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * True when the model wrote the player's own thoughts, which aren't its to
 * write: those are dropped and asked for again.
 */
export function isPlayersThought(t: Thought, playerName: string): boolean {
  const who = t.who.trim().toLowerCase();
  if (!who) return false;
  if (["{{user}}", "you", "yourself", "player", "the player"].includes(who)) return true;
  return namesMatch(who, playerName);
}

/** True when two names are the same person: "John" for "John Carter", or the other way round. */
export function namesMatch(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (!x || !y) return false;
  const words = (s: string) => s.split(/\s+/).filter(Boolean);
  return x === y || words(y).includes(x) || words(x).includes(y);
}

/**
 * The pick that changes what the model is asked: none when it's empty or the
 * story's own character, who is already who the thoughts follow by default.
 */
export function effectiveFocus(focus: string, characterName: string, narrator: boolean): string {
  const f = focus.trim();
  if (!f || (!narrator && namesMatch(f, characterName))) return "";
  return f;
}

/**
 * Who the thoughts box can switch to: the story's own character, the story's
 * NPCs, and anyone else the model has written thoughts for so far (a
 * blank-start story's characters only have names in the chat). Never the
 * player's persona or the narrator. Newest thinkers come last.
 */
export function thoughtsCandidates(opts: {
  character: string;
  npcs: string[];
  messages: { role: string; raw: string }[];
  playerName: string;
}): string[] {
  const out: string[] = [];
  const add = (name: string) => {
    const n = name.trim();
    if (!n || /^(the )?narrator$/i.test(n) || (opts.playerName && namesMatch(n, opts.playerName))) return;
    if (["{{user}}", "{{char}}", "you", "player", "the player"].includes(n.toLowerCase())) return;
    if (out.some((o) => namesMatch(o, n))) return;
    out.push(n);
  };
  add(opts.character);
  opts.npcs.forEach(add);
  for (const m of opts.messages) {
    if (m.role !== "assistant") continue;
    const t = splitReply(m.raw).thought;
    if (t?.who) add(t.who);
  }
  return out;
}

/** True when a thought is a narrator's aside rather than someone's inner voice. */
export function isAside(t: Thought): boolean {
  return /^(the )?narrator$/i.test(t.who.trim());
}

/**
 * The newest thought in the chat, from the latest reply only: once the story
 * moves on, an older reply's thoughts are out of date.
 */
export function latestThought(messages: { role: string; raw: string }[]): Thought | null {
  const last = [...messages].reverse().find((m) => m.role === "assistant");
  return last ? splitReply(last.raw).thought : null;
}

/**
 * Prepares chat history for the prompt: reasoning and thoughts come out of
 * every reply except the latest one, which keeps its thoughts (tidied into
 * the standard block) so the model knows what the character was just thinking.
 * Older thoughts stay out, so secrets aren't restated until they leak.
 * With keepFaces, each reply keeps its expression tag.
 */
export function historyForPrompt<T extends { role: string; content: string }>(history: T[], keepLatest: boolean, keepFaces = false): T[] {
  const lastAssistant = history.map((m) => m.role).lastIndexOf("assistant");
  return history.map((m, i) => {
    if (m.role !== "assistant") return m;
    const { text, thought, face } = splitReply(m.content);
    // Expression tags stay on every reply while they're asked for, so the model keeps the habit.
    const body = keepFaces && face && text ? `${faceTag(face)}\n${text}` : text;
    return { ...m, content: keepLatest && i === lastAssistant && thought ? `${body}\n\n${formatThought(thought)}` : body };
  });
}

/**
 * What the system prompt asks for when thoughts are on. In RPG mode
 * (`choicesAfter`) the choices block follows the thoughts, so that's the one
 * thing allowed after it.
 */
export function thoughtsInstruction(opts: { narrator: boolean; moods: string[]; focus?: string; choicesAfter?: boolean }): string {
  const text = thoughtsText(opts);
  return opts.choicesAfter ? text.replace("Write nothing after the block.", `After it, write only the <${CHOICES_TAG}> block.`) : text;
}

function thoughtsText(opts: { narrator: boolean; moods: string[]; focus?: string }): string {
  const moods = opts.moods.slice(0, 12).join(", ");
  const focus = opts.focus?.trim();
  if (focus) {
    // The player picked whose thoughts to follow: always theirs, whoever else is in the scene.
    return [
      "## Inner thoughts",
      `End every reply with a private block holding ${focus}'s inner thoughts, in exactly this format:`,
      `<${INNER_TAG}>`,
      `who: ${focus}`,
      `mood: one word for how ${focus} feels, such as ${moods}`,
      `thoughts: one to three sentences in first person, as ${focus} would think them ("I…", never "he", "she" or "they" for ${focus}): what ${focus} notices, feels, wants, or is hiding.`,
      `</${INNER_TAG}>`,
      `Always write ${focus}'s thoughts, never anyone else's, even when someone else did most of the talking. If ${focus} isn't in the reply, write what ${focus} is thinking about wherever they are right now.`,
      `Never write {{user}}'s thoughts: those belong to the player. The tag is always <${INNER_TAG}>, word for word; never put a name in it.`,
      `{{user}} can't hear these thoughts, so ${focus} never says them aloud and nobody reacts to them. Write nothing after the block.`,
    ].join("\n");
  }
  if (opts.narrator) {
    return [
      "## Inner thoughts",
      `End every reply with a private block holding the inner thoughts of the last person, other than {{user}}, who spoke or acted in it, in exactly this format:`,
      `<${INNER_TAG}>`,
      "who: their name, never {{user}}",
      `mood: one word for how they feel, such as ${moods}`,
      `thoughts: one to three sentences in first person, as they'd think them ("I…", never "he", "she" or "they" for themselves): what they notice, feel, want, or are hiding.`,
      `</${INNER_TAG}>`,
      `If nobody but you, the narrator, appears in the reply, write "who: Narrator", leave out the mood, and give one sentence that hints at something {{user}} can't see yet, without giving it away.`,
      `Never write {{user}}'s thoughts, even when {{user}} did most of the acting: pick whoever else is there, or the narrator's aside. {{user}}'s thoughts belong to the player. The tag is always <${INNER_TAG}>, word for word; never put a name in it.`,
      "{{user}} can't hear these thoughts: nobody says them aloud or reacts to them. Write nothing after the block.",
    ].join("\n");
  }
  return [
    "## Inner thoughts",
    `End every reply with a private block holding {{char}}'s inner thoughts, in exactly this format:`,
    `<${INNER_TAG}>`,
    `mood: one word for how {{char}} feels, such as ${moods}`,
    `thoughts: one to three sentences in first person, as {{char}} would think them ("I…", never "he", "she" or "they" for {{char}}): what {{char}} notices, feels, wants, or is hiding.`,
    `</${INNER_TAG}>`,
    `Never write {{user}}'s thoughts: those belong to the player. The tag is always <${INNER_TAG}>, word for word; never put a name in it.`,
    "{{user}} can't hear these thoughts, so {{char}} never says them aloud and nobody reacts to them. Write nothing after the block.",
  ].join("\n");
}

/** A short reminder that travels with the player's newest message, where small models look hardest. */
export const THOUGHTS_REMINDER = `End your reply with the <${INNER_TAG}> block, each label on its own line, thoughts in first person.`;

/** The reminder, naming the character the player picked for the thoughts box, if any. */
export function thoughtsReminder(focus = ""): string {
  const f = focus.trim();
  return f ? `End your reply with the <${INNER_TAG}> block for ${f}, each label on its own line, thoughts in first person.` : THOUGHTS_REMINDER;
}

/**
 * The fallback request for a reply that came back without thoughts: a short
 * second call that writes just the block.
 */
export function thoughtsTurns(ctx: {
  characterName: string;
  playerName: string;
  narrator: boolean;
  playerMessage: string;
  reply: string;
  moods: string[];
  /** The character the player picked for the thoughts box; empty is Auto. */
  focus?: string;
}): ChatTurn[] {
  const focus = ctx.focus?.trim() ?? "";
  const who = focus
    ? `${focus}, whether or not ${focus} appears in the reply`
    : ctx.narrator
    ? `the last person, other than ${ctx.playerName}, who spoke or acted in the reply (never ${ctx.playerName}). If nobody but the narrator appears, write "who: Narrator", no mood, and one sentence hinting at something ${ctx.playerName} can't see yet, without giving it away`
    : ctx.characterName;
  return [
    {
      role: "system",
      content: `You write the private inner thoughts of a character in an interactive story. Answer with only this block and nothing else:\n<${INNER_TAG}>\n${focus ? `who: ${focus}\n` : ctx.narrator ? "who: their name\n" : ""}mood: one word, such as ${ctx.moods.slice(0, 12).join(", ")}\nthoughts: one to three sentences in first person ("I…", never "he", "she" or "they" for themselves)\n</${INNER_TAG}>`,
    },
    {
      role: "user",
      content: `${ctx.playerName}: ${ctx.playerMessage.trim() || "(no message)"}\n\n${ctx.narrator ? "Narrator" : ctx.characterName}: ${ctx.reply.trim()}\n\nWrite the inner thoughts of ${who}, right after this reply.`,
    },
  ];
}

/** Reads the fallback call's answer, with or without the tags around it. */
export function parseThoughtsAnswer(answer: string): Thought | null {
  const clean = stripReasoning(answer).trim();
  const inTag = splitReply(clean).thought;
  if (inTag) return inTag;
  return parseThought(clean.replace(/^```\w*\n?|```$/g, ""));
}

function moodWord(s: string): string {
  const w = clean(s).split(/[\s,.;/]+/)[0] ?? "";
  return w ? w[0]!.toUpperCase() + w.slice(1).toLowerCase() : "";
}

function clean(s: string): string {
  return s.replace(/[*_"“”]/g, "").trim();
}

/** "abc" → "(?:a(?:b(?:c)?)?)?" so a half-written tag can be matched. */
function prefixPattern(word: string): string {
  return [...word].reduceRight((acc, ch) => `(?:${ch.replace(/[-]/g, "\\-")}${acc})?`, "");
}
