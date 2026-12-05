import type { Character, Expression, NarrativeCard, SpriteFrame } from "./cards/types";
import { frameFor } from "./framing";
import { actionText, expressionKeyword, faceFor, findExpression, NO_FACE, shownImage, stripFace, usableExpressions } from "./expressions";
import { matchesKeywords } from "./keywords";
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

type HasSprites = { id: string; sprite?: string; sprites?: Expression[]; spriteFrame?: SpriteFrame };

/** A sprite picture to show, and how it stands on the stage (see core/framing). */
export interface SpriteLook {
  image: string;
  frame: SpriteFrame | null;
}
type HasLooks = HasSprites & { expressions?: Expression[] };

/** The sprite variants as an expression list, so the expression engine can pick from them. */
const asOwner = (o: HasSprites) => ({ id: o.id, expressions: o.sprites ?? [] });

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
  if (!character || isNarrator(character.id)) return { image: "", frame: null };
  const named = raw ? faceFor(stripFace(raw).face, character.name, whole) : "";
  const face = expressionKeyword(named) === NO_FACE ? "" : named;
  const hit = findSprite(character, playerMood) ?? findSprite(character, face);
  return lookOf(character, hit);
}

/** The player's sprite: their persona's mood, then a keyword in the *actions* of their latest message, then the main sprite. */
export function personaSpriteFor(persona: HasLooks | null | undefined, text: string, mood = ""): string {
  return personaSpriteLook(persona, text, mood).image;
}

/** As personaSpriteFor, with the picture's framing. */
export function personaSpriteLook(persona: HasLooks | null | undefined, text: string, mood = ""): SpriteLook {
  if (!persona) return { image: "", frame: null };
  const hit = findSprite(persona, mood) ?? findSprite(persona, actionText(text));
  return lookOf(persona, hit);
}

function lookOf(owner: HasSprites, hit: Expression | null): SpriteLook {
  const image = shownImage(hit ? hit.image : owner.sprite);
  return { image, frame: image ? frameFor(owner, hit) : null };
}

/** True when there's any sprite to show. */
export const hasSprites = (o: HasSprites | null | undefined) => !!o && (!!shownImage(o.sprite) || (o.sprites ?? []).some((s) => shownImage(s.image)));

/**
 * The keywords the model may name in its hidden expression tag: the
 * character's expressions, plus any sprite keyword that has no expression of
 * its own, so a character with only sprites still gets them picked.
 */
export function faceNames(character: (Pick<Character, "id" | "expressions" | "sprites">) | null | undefined): string[] {
  if (!character) return [];
  const names = usableExpressions(character).map((e) => e.name);
  for (const s of usableExpressions({ id: character.id, expressions: character.sprites ?? [] })) if (!names.includes(s.name)) names.push(s.name);
  return names;
}

/** Most NPC sprites on stage at once, besides the main character and the player. */
export const MAX_NPCS_ON_STAGE = 2;

/**
 * The NPC cards that step onto the stage: attached, switched on, and named (by
 * title or keyword) in the message being shown. Earliest mention first, at
 * most MAX_NPCS_ON_STAGE.
 */
export function npcsOnStage(cards: NarrativeCard[], text: string): NarrativeCard[] {
  if (!text.trim()) return [];
  const lower = text.toLowerCase();
  return cards
    .filter((c) => c.type === "npc" && c.activation !== "off")
    .filter((c) => matchesKeywords(text, [c.title, ...c.keywords]))
    .map((c) => ({ c, at: firstAt(lower, [c.title, ...c.keywords]) }))
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_NPCS_ON_STAGE)
    .map((x) => x.c);
}

function firstAt(lower: string, words: string[]): number {
  let best = Infinity;
  for (const w of words) {
    const i = w.trim() ? lower.indexOf(w.trim().toLowerCase()) : -1;
    if (i >= 0 && i < best) best = i;
  }
  return best;
}
