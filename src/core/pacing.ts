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

/** Every travel cue starts with this, so the prompt treats it as a cue and not as the player's words. */
export const TRAVEL_CUE_START = "[Scene change:";

/**
 * Picking a new location from the Scene pane's dropdown: the model writes a
 * short reply that carries the story there before the scene switches. `from`
 * is the current location (null for nowhere in particular); `about` is the
 * destination card's description, cut short, so the arrival fits the place.
 */
export function travelCue(from: string | null, to: string, about = ""): string {
  const route = from ? `from ${from} to ${to}` : `to ${to}`;
  const place = about.trim() ? ` About ${to}: ${shorten(about.trim(), 400)}` : "";
  return (
    `${TRAVEL_CUE_START} {{user}} goes ${route} now. Write a short reply, one or two paragraphs, that carries the story there: ` +
    `{{user}}'s character sets off, a line or two of the way if it's far, and the arrival at ${to}. ` +
    `For this reply you may describe {{user}}'s movement, but not what {{user}} says or thinks. End with everyone who goes along now at ${to}.${place}]`
  );
}

function shorten(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ");
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const end = cut.lastIndexOf(" ");
  return `${(end > max * 0.6 ? cut.slice(0, end) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

/** True for any of the app's own cues (Continue, travel), which stand in for a player turn. */
export function isCue(content: string): boolean {
  return content === CONTINUE_ADVANCE_CUE || content === CONTINUE_FINISH_CUE || content.startsWith(TRAVEL_CUE_START);
}
