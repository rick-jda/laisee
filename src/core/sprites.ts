import type { Character, CoreSprites, Expression, SpriteFrame } from "./cards/types";
import { keywordPoses } from "./coreSprites";
import { frameFor } from "./framing";
import { actionText, expressionKeyword, faceFor, findExpression, NO_FACE, shownImage, stripFace, usableExpressions } from "./expressions";
import { isNarrator } from "./narrator";

/**
 * Sprites: full-body pictures of a character (or persona, or NPC) for the
 * Visual Novel view. They work like expressions: a main sprite, plus variants
 * each under a keyword ("angry") with optional "also matches" words.
 *
 * A sprite variant is picked by the same mood as the portrait, so when the
 * portrait shows "angry", the sprite shows "angry" too:
 *
 * 1. the mood the player set in the chat header (for the current look), then
 * 2. the expression the model named in the reply's hidden tag, then
 * 3. the main sprite.
 *
 * For each mood, a sprite whose keyword (or "also matches" word) is in it wins;
 * else the expression that mood picks, by its keyword, so an expression's
 * "also matches" words carry over to the sprite of the same name; else a
 * near-synonym (see moodFamilies.ts).
 */

type HasSprites = { id: string; sprite?: string; sprites?: Expression[]; spriteFrame?: SpriteFrame; coreSprites?: CoreSprites };

/** A sprite picture to show, and how it stands on the stage (see core/framing). */
export interface SpriteLook {
  image: string;
  frame: SpriteFrame | null;
}
type HasLooks = HasSprites & { expressions?: Expression[] };

/**
 * The sprite variants as an expression list, so the expression engine can pick
 * from them: the mood sprites, then the core poses that have keywords (see
 * keywordPoses), so a mood sprite wins a tie.
 */
const asOwner = (o: HasSprites) => ({ id: o.id, expressions: [...(o.sprites ?? []), ...keywordPoses(o.coreSprites)] });

/** The sprite variant a mood picks, or null. */
export function findSprite(owner: HasLooks | null | undefined, mood: string): Expression | null {
  if (!owner || !mood.trim()) return null;
  const sprites = asOwner(owner);
  const direct = findExpression(sprites, mood, { families: false });
  if (direct) return direct;
  // The expression this mood shows, then the sprite with that keyword.
  const face = findExpression({ id: owner.id, expressions: owner.expressions ?? [] }, mood);
  if (face) {
    const same = findExpression(sprites, face.name, { families: false });
    if (same) return same;
  }
  return findExpression(sprites, mood);
}

/**
 * The sprite for a character's current look: the player's mood (when given),
 * then the expression the reply's tag names, then the main sprite. Empty when
 * the character has no sprite at all. The Narrator has none.
 */
export function spriteFor(character: HasLooks | null | undefined, raw: string | null | undefined, playerMood = ""): string {
  return spriteLook(character, raw, playerMood).image;
}

/** As spriteFor, with the picture's framing: a variant's own, else the main sprite's. */
export function spriteLook(character: (HasLooks & { name?: string }) | null | undefined, raw: string | null | undefined, playerMood = "", whole = true): SpriteLook {
  const named = raw ? faceFor(stripFace(raw).face, character?.name, whole) : "";
  return spriteLookByMood(character, named, playerMood);
}

/**
 * As spriteLook, with the mood the reply's tag gave this character already
 * picked out (see core/stage): the player's mood, then that one, then the
 * main sprite. "none" shows the main sprite.
 */
export function spriteLookByMood(character: HasLooks | null | undefined, tagMood: string, playerMood = ""): SpriteLook {
  if (!character || isNarrator(character.id)) return { image: "", frame: null };
  const face = expressionKeyword(tagMood) === NO_FACE ? "" : tagMood;
  const hit = findSprite(character, playerMood) ?? findSprite(character, face);
  return lookOf(character, hit);
}

/**
 * The player's sprite: their persona's mood, then a keyword in the *actions* of
 * their latest message, then in those of the Author's note it was sent with, then the main sprite.
 */
export function personaSpriteFor(persona: HasLooks | null | undefined, text: string, mood = "", note = ""): string {
  return personaSpriteLook(persona, text, mood, note).image;
}

/** As personaSpriteFor, with the picture's framing. */
export function personaSpriteLook(persona: HasLooks | null | undefined, text: string, mood = "", note = ""): SpriteLook {
  if (!persona) return { image: "", frame: null };
  const hit = findSprite(persona, mood) ?? findSprite(persona, actionText(text)) ?? findSprite(persona, actionText(note));
  return lookOf(persona, hit);
}

function lookOf(owner: HasSprites, hit: Expression | null): SpriteLook {
  const image = shownImage(hit ? hit.image : owner.sprite);
  return { image, frame: image ? frameFor(owner, hit) : null };
}

/** True when there's any sprite to show. */
export const hasSprites = (o: HasSprites | null | undefined) =>
  !!o && (!!shownImage(o.sprite) || (o.sprites ?? []).some((s) => shownImage(s.image)) || keywordPoses(o.coreSprites).length > 0);

/**
 * The keywords the model may name in its hidden expression tag: the
 * character's expressions, plus any sprite keyword that has no expression of
 * its own, so a character with only sprites still gets them picked.
 */
export function faceNames(character: (Pick<Character, "id" | "expressions" | "sprites" | "coreSprites">) | null | undefined): string[] {
  if (!character) return [];
  const names = usableExpressions(character).map((e) => e.name);
  for (const s of usableExpressions(asOwner(character))) if (!names.includes(s.name)) names.push(s.name);
  return names;
}
