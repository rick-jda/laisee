/**
 * Impersonate: the model writes the player's next turn for them, as their own
 * character, and it lands in the input box to edit before sending. It is never
 * sent on its own.
 *
 * The story prompt is built with the same cards (so the model knows the scene,
 * the persona in its current Form, and how the player has been writing), but
 * the storyteller's part is taken out: the card's or Narrator's system prompt,
 * the pacing, style and lead lines, example dialogue, the Author's note and
 * every tag for a character's reply. The player's role stands in its place,
 * and the chat's roles are swapped, so the player's earlier turns are the
 * model's own messages and the story's replies are what it answers. Left with
 * the storyteller's prompt and roles, models carry on narrating in second
 * person, or write the player from the outside.
 */
import type { UserPov } from "./pov";
import { splitReply } from "./thoughts";

/** Every impersonate cue starts with this, so the prompt treats it as a cue and not as the player's words. */
export const IMPERSONATE_CUE_START = "[Write {{user}}'s next turn";

/** In place of the storyteller's system prompt: the model plays the player's character. */
export const IMPERSONATE_SYSTEM =
  "You are {{user}}, a character in an interactive story. The story is told by {{char}}, who narrates and voices everyone except {{user}}. Your messages in this chat are {{user}}'s turns; the other messages are the story. You write only {{user}}'s own turns, in first person as {{user}} (\"I\", \"me\", \"my\"): what {{user}} says and does. You are not the narrator. Never write in second person (\"you\"), never describe {{user}} in third person, and never write what anyone else says, does or thinks.";

/** Last in the system message, where the model reads it just before the cue. */
export const IMPERSONATE_OVERRIDE =
  "## Your turn\nWrite {{user}}'s next turn now, as {{user}}, in first person (\"I\", not \"you\" or \"{{user}}\"). Stop at the end of {{user}}'s turn.";

/**
 * Playing as no one, the story refers to the player in third person (see
 * core/pov), and their turns say what happens: Impersonate writes one of
 * those, in third person, in place of a character's first-person turn.
 */
export const IMPERSONATE_SYSTEM_THIRD =
  "You are the player of an interactive story told by {{char}}. The player plays no character of their own: their turns, your messages in this chat, say in third person what happens next or what someone in the story does, and the other messages are the story. You write only the player's next turn, in third person (names, \"she\", \"he\", \"they\"), never \"I\" and never \"you\". You are not the storyteller: write a short direction, not the story's reply.";

export const IMPERSONATE_OVERRIDE_THIRD =
  "## Your turn\nWrite the player's next turn now: what happens next or what someone does, in third person (never \"I\" or \"you\"). Stop at the end of the turn.";

/** The system prompt for impersonating: the player's character in first person, or the player's direction in third. */
export const impersonateSystem = (pov: UserPov = "second") => (pov === "third" ? IMPERSONATE_SYSTEM_THIRD : IMPERSONATE_SYSTEM);
export const impersonateOverride = (pov: UserPov = "second") => (pov === "third" ? IMPERSONATE_OVERRIDE_THIRD : IMPERSONATE_OVERRIDE);

/** Room for the player's turn: a short message, whatever the reply length is. */
export const IMPERSONATE_MAX_TOKENS = 300;

export interface ImpersonateOptions {
  /** The mood the player set for their character in the Mood switcher; empty is Auto. */
  mood?: string;
  /** The Form the player's character is in now, by name; empty for their usual self. */
  form?: string;
  /** What the player already typed in the input box, as a direction to write out. */
  guide?: string;
  /** True when the player has written turns before, so their own style can be matched. */
  hasOwnTurns?: boolean;
  /** How the story refers to the player (see core/pov): "you" gets a first-person turn, third person a third-person one. */
  pov?: UserPov;
}

/** The cue sent in place of the player's next message. */
export function impersonateCue(opts: ImpersonateOptions = {}): string {
  const mood = opts.mood?.trim() ?? "";
  const form = opts.form?.trim() ?? "";
  const guide = opts.guide?.trim() ?? "";
  if (opts.pov === "third") {
    return [
      `${IMPERSONATE_CUE_START}: what happens next, as the player who plays no character. Write it in third person, by name or "she", "he", "they": never "I" and never "you".`,
      opts.hasOwnTurns ? "Keep the length and voice of the player's earlier turns." : "Keep it to one or two sentences.",
      guide ? `The player wants this; write it out, keeping what it says: "${guide.replace(/"/g, "'")}"` : "",
      "Write a direction for the story, not the story's reply. No name label, no thoughts block and no tags.]",
    ]
      .filter(Boolean)
      .join(" ");
  }
  const parts = [
    `${IMPERSONATE_CUE_START}, as {{user}}${form ? ` (now as ${form})` : ""}. Write only what {{user}} says and does next, in reply to the story so far.`,
    "Write in first person as {{user}}: \"I\" and \"my\", never \"you\", and never {{user}}'s name for {{user}}.",
    opts.hasOwnTurns ? "Keep the length and voice of {{user}}'s earlier turns." : "Keep it to one short paragraph.",
    "Put {{user}}'s actions and expressions between *asterisks* and speech in quotes.",
    mood
      ? `{{user}} is feeling ${mood.toLowerCase()}: show it in an *action* and in how they speak.`
      : "Let {{user}}'s mood show in an *action*, such as *I smile nervously*.",
    guide ? `{{user}} wants to do this; write it out in their voice, keeping what it says: "${guide.replace(/"/g, "'")}"` : "",
    "Don't write what anyone else says, does or thinks, and stop at the end of {{user}}'s turn. No name label, no thoughts block and no tags.]",
  ];
  return parts.filter(Boolean).join(" ");
}

/** True for an impersonate cue. */
export const isImpersonateCue = (content: string) => content.startsWith(IMPERSONATE_CUE_START);

/**
 * Tidies what the model wrote into a message the player could have typed:
 * no reasoning, tags, thoughts or choices, no "Name:" or "[Name's turn]" label
 * in front, and nothing past a line where someone else starts speaking.
 */
export function tidyImpersonation(raw: string, playerName: string, others: string[] = []): string {
  let t = splitReply(raw).text.trim();
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // A label in front: "[Mira's turn]", "Mira:", "**Mira:**".
  t = t.replace(/^\[[^\]\n]{0,60}'s turn\]\s*/i, "");
  if (playerName.trim()) t = t.replace(new RegExp(`^\\**${esc(playerName.trim())}\\**\\s*:\\**\\s*`, "i"), "");
  // Someone else's line: the turn ends before it.
  const names = others.map((n) => n.trim()).filter((n) => n && n.toLowerCase() !== playerName.trim().toLowerCase());
  if (names.length) {
    const re = new RegExp(`\\n\\s*\\**(?:${names.map(esc).join("|")})\\**\\s*:`, "i");
    const at = t.search(re);
    if (at > 0) t = t.slice(0, at);
  }
  return t.trim();
}
