/**
 * Point of view: how the story refers to its Main character and to the player.
 * One "first/second/third person" label can't say both: a Main who says "I"
 * can talk to the player as "you" or about them as "she". So there are two:
 *
 * - The Main character: first ("I") or third person, picked per story. Only a
 *   story with exactly one Main can pick; with several Mains, or the Narrator
 *   telling the story, it is third person.
 * - The player: never picked. Playing as someone, they are "you"; playing as
 *   no one, the story is told in third person, and Impersonate follows it
 *   (see core/impersonate).
 */

export type MainPov = "first" | "third";
export type UserPov = "second" | "third";

/** True when the Main's point of view can't be picked: several Mains, or the Narrator (or no character) tells the story. */
export const mainPovLocked = (o: { several: boolean; narrator: boolean }) => o.several || o.narrator;

/** The Main's point of view in effect: third person whenever it's locked. */
export const effectiveMainPov = (pov: MainPov | undefined, locked: boolean): MainPov => (locked || pov !== "first" ? "third" : "first");

/** How the player is referred to: "you" when they play someone, third person when they play no one. */
export const userPov = (playingAsSomeone: boolean): UserPov => (playingAsSomeone ? "second" : "third");

export const MAIN_POV_LABELS: Record<MainPov, string> = { first: "First person (I)", third: "Third person" };
export const USER_POV_LABELS: Record<UserPov, string> = { second: "Second person (you)", third: "Third person" };

export const MAIN_FIRST = "Write {{char}} in first person: {{char}} tells their own part as \"I\" (\"I\", \"me\", \"my\"), actions and thoughts included.";
export const MAIN_THIRD = "Write {{char}} in third person, by name or pronoun; {{char}} is never \"I\" outside their spoken lines.";
export const EVERYONE_THIRD = "Write every character in third person, by name or pronoun; no one is \"I\" outside their spoken lines.";
export const USER_SECOND = "Refer to {{user}} as \"you\" (second person).";
export const USER_THIRD =
  "The player plays no character: never address them as \"you\". Tell the story in third person, and take the player's messages as directions for what happens or what someone does.";

/** A card's own rules may name a person ("write Wren in third person"); the player's pick wins. */
export const POV_WINS = "Where other instructions name a different point of view, follow this one.";

/** The Point of view section, sent every turn after the Lead line. */
export function povSection(o: { main: MainPov; locked: boolean; user: UserPov }): string {
  const main = o.locked ? EVERYONE_THIRD : o.main === "first" ? MAIN_FIRST : MAIN_THIRD;
  return `## Point of view\n${main}\n${o.user === "second" ? USER_SECOND : USER_THIRD}\n${POV_WINS}`;
}
