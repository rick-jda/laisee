/**
 * Theater: tête-à-tête mode's auto-play. The model drives both voices — it
 * writes the lover-and-narrator turn through the usual reply pipeline, then
 * writes the player's turn through the Impersonate pass — each one its own
 * call on the usual trimmed context, so a long run never becomes one giant
 * prompt. The player pauses it with the Theater button or Stop at any time.
 */

/**
 * The direction the player's turn is written under in Theater. Impersonate
 * carries a guide as what the player wants written out, so the guide speaks
 * as the player's own intent: settle on a rough sketch of the turn before
 * writing it (the split output channels reward deciding first, writing
 * second), and keep the scene moving instead of handing the whole thing back.
 */
export const THEATER_USER_GUIDE =
  "Theater is writing this turn for me. Settle the rough sketch first — what I say and do — then write it out in my voice. Move the scene forward and give {{char}} something new to answer; never stall and never hand the whole scene back. Keep the length and voice of my earlier turns.";

/**
 * Whose turn Theater writes next on a branch: the player's when the branch
 * ends on a reply (the story's opening, a reply to a typed line, or a run
 * paused after the story's turn); the story's otherwise, including an empty
 * story, which Theater opens. Starting from the wrong side would write a
 * second reply onto the same line and fork the branch.
 */
export function theaterPlayerNext(messages: readonly { role: string }[]): boolean {
  return messages.at(-1)?.role === "assistant";
}

/**
 * Turns a Theater run writes before the advisory nudge asks about pausing —
 * after a stretch like this, asking is courtesy; the loop keeps running
 * either way. One of the design's soft brakes, beside the heat ceiling and
 * the auto-stop setting.
 */
export const THEATER_NUDGE_AFTER = 12;

/**
 * The auto-stop-after-N setting, parsed: a positive count of written turns,
 * or 0 for off. Empty, "off" and garbage are all off — the setting can never
 * turn the loop into a spin.
 */
export function parseAutoStop(raw: string | null | undefined): number {
  const t = (raw ?? "").trim();
  if (!t || t.toLowerCase() === "off") return 0;
  const n = Number(t);
  return Number.isInteger(n) && n > 0 && n <= 10000 ? n : 0;
}

