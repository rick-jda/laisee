/**
 * Tête-à-tête mode (internal key "relationship"): the heat dial and the mode's
 * standing prompt directives. The design lives in tete-a-tete-mode.md; this is
 * the piece the prompt builder imports. Point of view is disabled in this mode,
 * so the perspective contract — quoted first-person dialogue, third-person
 * narration, second-person player — lives here instead of in core/pov.
 */

import { LIGHT_PRESETS } from "./beats";

export type RelationshipHeat = "subtle" | "steady" | "intense";

export const RELATIONSHIP_HEATS: readonly RelationshipHeat[] = ["subtle", "steady", "intense"];

/** A saved or unknown value falls back to the middle level. */
export function parseHeat(value: unknown): RelationshipHeat {
  return RELATIONSHIP_HEATS.includes(value as RelationshipHeat) ? (value as RelationshipHeat) : "steady";
}

const BASE = `## Tête-à-tête mode
This story is a tête-à-tête between {{char}} and {{user}}: an intimate scene for two, played for immersion.
- Start every paragraph in which someone speaks with the speaker's name and a colon, and put their words in double quotes: {{char}}: "Like this." Everything outside the quotes is narration; a paragraph of pure narration has no name.
- Never write {{user}}'s words, choices or inner thoughts: {{user}} speaks only in the player's own turns. Narration may show how {{user}}'s body responds, but never puts words in their mouth.
- Narration is third person about {{char}} and second person about {{user}} ("your"); {{char}} says "I" only inside their quoted lines.
- Narration stays in the body and the room: gestures, breath, touch, heat, sound, smell. Show, never tell.
- Pace the buildup: tease, resist, and delay before giving in. End each reply where it leaves the player wanting the next turn; never rush past the moment to its outcome.
- Consent lives in the narration: check in with looks, breath and response, and write enthusiasm as it builds.
- Stay in the scene at hand: no time skips and no new places unless the player moves the scene.
- Stage the room with beats: end your reply with a beats block — one line reading <laisee-beats>, then the keys you want to change, one per line, then </laisee-beats>. Keys: light: NAME when the light should shift with the scene (NAME is one of: ${Object.keys(LIGHT_PRESETS).join(", ")}); pace: one word for how fast the scene is moving (for example slow, steady, swift) when its movement changes. Write the block only when something actually changes, and keep those the only keys in it.
- Where a card or a note names a different point of view for the scene, this section wins.`;

const HEAT: Record<RelationshipHeat, string> = {
  subtle: "Heat: slow burn. Suggestive tension, charged glances and almost-touches; desire implied more than shown. Go explicit only once the player's own words do, and then gradually.",
  steady: "Heat: steady. Openly romantic and physical; affection and desire stated and shown at a natural, escalating pace. Explicit content follows the player's lead.",
  intense: "Heat: intense. Openly erotic and uninhibited; desire spoken and acted on directly. Match the player's explicitness, or slightly exceed it, and keep the momentum building.",
};

/**
 * The mode's whole standing instruction: the shared contract, the heat level,
 * and — when a beat has named one — the pace the scene is currently moving
 * at, so the next turn holds it unless the player's turn moves the scene.
 */
export function relationshipInstruction(heat: RelationshipHeat, pace?: string): string {
  const p = pace?.trim();
  const paceLine = p ? `\n- The scene's current pace is ${p}: hold it unless the player's turn moves the scene, and name the new pace in the beats block when it does.` : "";
  return `${BASE}\n\n${HEAT[heat]}${paceLine}`;
}

/**
 * The heat level's directive line on its own — the staging check judges its
 * switches against the same wording the storyteller writes to.
 */
export function heatDirective(heat: RelationshipHeat): string {
  return HEAT[heat];
}