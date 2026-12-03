/**
 * Pacing: what keeps the story moving. Models left alone tend to linger on the
 * moment the player last wrote, so every prompt asks for initiative, and
 * Continue on a finished reply asks for the next beat rather than more of the same.
 */

/** Sent every turn, after the card's own system prompt, so imported cards get it too. */
export const PACING_INSTRUCTION =
  "Keep the story moving. Characters act on their own wants: they make decisions, start conversations and do things without waiting to be asked. Every reply adds something new, such as an action, a development, a choice or a change of place or time. Don't restate or linger on what has already happened.";

/** Continue on a reply that was cut off: finish it. */
export const CONTINUE_FINISH_CUE = "[Continue your last reply from exactly where it stopped. Don't repeat anything.]";

/** Continue on a finished reply: the player passes the turn and the scene moves on. */
export const CONTINUE_ADVANCE_CUE =
  "[{{user}} lets the moment play out. Move the scene forward: let a little time pass, have someone act or decide something, or bring in a new development. Don't repeat or rephrase what was already said. Never write what {{user}} says, thinks or does.]";

/**
 * True when a reply looks cut off mid-sentence, as when the model ran out of
 * room. A reply that ends on closing punctuation, a quote, or emphasis
 * markers counts as finished. Pass the reply's words only, without the
 * thoughts block or expression tag.
 */
export function looksCutOff(text: string): boolean {
  const t = text.trimEnd();
  if (!t) return false;
  return !/[.!?…"”’'*_)\]}~>»」』—–-]$/.test(t);
}
