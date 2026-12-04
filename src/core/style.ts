/**
 * Style: lines that curb common AI writing habits, the ones roleplay players
 * most often complain about. Models sometimes copy their previous reply nearly
 * word for word until rerolled, so a short reminder also travels with the
 * player's newest message, where the model reads it last.
 */

/** Sent every turn, after the pacing line, so imported cards with their own prompt get it too. */
export const STYLE_INSTRUCTION =
  "Write each reply fresh: never reuse or lightly reword sentences, openings or descriptions from earlier replies, and vary how replies begin and end. Prefer plain, concrete language to purple prose and stock phrases such as shivers down a spine or a breath held without knowing it. Show feelings through actions and dialogue rather than naming them. End on action or dialogue, not a summary, a moral or a question about what {{user}} does next. Never write {{user}}'s words, thoughts or actions.";

/** Sent with the player's newest message every turn. */
export const NO_REPEAT_REMINDER = "Write a new reply; don't repeat or rephrase your previous one.";
