/**
 * Lead: the player steers the story. Models tend to carry on with what they
 * wrote last and quietly skip the action or development the player asked for,
 * so the player's newest message is labeled as their turn and a rule asks the
 * model to start from it. Continue sends a cue instead of a player message,
 * so neither the label nor the reminder is added then.
 */
import { CONTINUE_ADVANCE_CUE, CONTINUE_FINISH_CUE } from "./pacing";

/** Sent every turn, after the cast section. */
export const LEAD_INSTRUCTION =
  "{{user}}'s newest turn sets the story's direction. When it describes an action or a plot development, start your reply from that happening and show its immediate consequences. Don't first continue what you were writing before, and don't ignore, soften, delay or reverse what {{user}} wrote. Other characters can react to it in their own way, but it happens. Your own earlier plans give way to {{user}}'s lead.";

/** Put before the player's newest message in the prompt only; the saved message never has it. */
export const PLAYER_TURN_LABEL = "[{{user}}'s turn]";

/** Sent with the player's newest message, where the model reads it last. */
export const LEAD_REMINDER = "Start from {{user}}'s turn and its immediate consequences, not from your previous reply.";

/** True when the history ends with a message the player wrote, not a Continue cue. */
export function endsWithPlayerTurn(history: { role: string; content: string }[]): boolean {
  const last = history.at(-1);
  if (!last || last.role !== "user" || !last.content.trim()) return false;
  return last.content !== CONTINUE_ADVANCE_CUE && last.content !== CONTINUE_FINISH_CUE;
}
