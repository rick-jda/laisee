import type { Expression, NarrativeCard } from "./cards/types";
import { findExpression, stripFace } from "./expressions";
import { visibleText } from "./thoughts";

/**
 * Location images: a location card can hold one main image and variants, each
 * under a keyword like an expression's ("greattree"), with "also matches"
 * words. They are stored in the card's own avatar and expressions fields.
 *
 * The Scene pane shows the current location's picture. Which one:
 *
 * 1. A variant whose keyword was mentioned since the scene arrived there, by
 *    anyone: the player's messages and the replies both count. The latest
 *    mention wins, and within one message the last-mentioned variant wins, so
 *    "we left the river for the Great Tree" shows greattree.
 * 2. Otherwise the picture the player picked in the Scene pane, if any.
 * 3. Otherwise the main image.
 *
 * A variant stays until another variant of the same place is mentioned, the
 * player picks a different picture, or the scene moves to another location.
 * Moving away and coming back starts again on the main image. Mentions of a
 * landmark while somewhere else never count. Unlike expressions there is no
 * mood-family fallback: places have no near-synonyms worth guessing.
 *
 * The state is worked out from the chat each time, so editing, deleting or
 * swiping a message updates the picture too. All that is stored is when the
 * scene arrived at the location and any picture the player picked.
 */

/** When the scene arrived at its location, and the picture the player picked there ("" is none). */
export interface SceneLook {
  locationId: string;
  /** Messages created at or after this time (ms) count. */
  at: number;
  /** A variant keyword, "main" for the main image, or "" when the player hasn't picked. */
  pick: string;
}

/** The player's pick that means "the main image", ignoring mentions before it. */
export const MAIN_PICK = "main";

/** Settings key for a story's scene look. */
export const sceneLookKey = (storyId: string) => `sceneLook:${storyId}`;

/** How many recent messages count when the app doesn't know when the scene arrived (older stories). */
export const UNKNOWN_ARRIVAL_WINDOW = 12;

export function parseSceneLook(raw: string | null | undefined): SceneLook | null {
  try {
    const v = JSON.parse(raw ?? "") as Partial<SceneLook> | null;
    if (!v || typeof v.locationId !== "string" || !v.locationId || typeof v.at !== "number") return null;
    return { locationId: v.locationId, at: v.at, pick: typeof v.pick === "string" ? v.pick : "" };
  } catch {
    return null;
  }
}

/** The variant the text mentions last, or null. Keywords match as for expressions: lower case, words joined within a phrase. */
export function findVariant(card: Pick<NarrativeCard, "id" | "expressions"> | null | undefined, text: string): Expression | null {
  if (!card) return null;
  return findExpression({ id: card.id, expressions: card.expressions ?? [] }, text, { families: false, lastPhraseFirst: true });
}

/** A chat message as location images read it: its stored text and when it was written. */
export interface SceneMessage {
  createdAt: number;
  /** The stored text of the version shown; hidden tags and thoughts are left out before matching. */
  raw: string;
}

export interface LocationPicture {
  /** The image to show, or "" when the location has none. */
  image: string;
  /** The variant shown, or "" for the main image. */
  variant: string;
  /** Why: a mention in the chat, the player's pick, or neither (the main image). */
  why: "mention" | "picked" | "main";
}

/** The picture for a location card right now, given the story's chat and scene look (see the rules at the top). */
export function locationPicture(card: Pick<NarrativeCard, "id" | "avatar" | "expressions">, messages: SceneMessage[], look: SceneLook | null): LocationPicture {
  const main: LocationPicture = { image: card.avatar ?? "", variant: "", why: "main" };
  if (!card.expressions?.length) return main;
  const known = look && look.locationId === card.id ? look : null;
  const since = known ? messages.filter((m) => m.createdAt >= known.at) : messages.slice(-UNKNOWN_ARRIVAL_WINDOW);
  for (let i = since.length - 1; i >= 0; i--) {
    const hit = findVariant(card, spokenText(since[i]!.raw));
    if (hit) return { image: hit.image, variant: hit.name, why: "mention" };
  }
  if (known?.pick && known.pick !== MAIN_PICK) {
    const picked = findVariant(card, known.pick);
    if (picked && picked.name === known.pick) return { image: picked.image, variant: picked.name, why: "picked" };
  }
  return known?.pick === MAIN_PICK ? { ...main, why: "picked" } : main;
}

/** What a message says in the story, without hidden tags, thoughts or reasoning. */
function spokenText(raw: string): string {
  return stripFace(visibleText(raw)).text;
}
