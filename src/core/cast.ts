/**
 * Cast: keeps the model from inventing named characters or crowding scenes.
 * The story's named characters are listed every turn, so the model knows who
 * exists even when a keyword NPC's card isn't in this turn's prompt.
 */
import type { Character, NarrativeCard, Persona } from "./cards/types";
import { namedForms } from "./forms";
import { isNarrator } from "./narrator";

/** Sent every turn, after the style line, so imported cards with their own prompt get it too. */
export const CAST_INSTRUCTION =
  "Don't introduce named characters who aren't in this list or named in the story's cards; anyone else stays an unnamed role, such as a guard or a shopkeeper, unless {{user}} names them. Don't add characters to a scene unless it follows logically from the plot or {{user}} brings them in.";

/**
 * The story's named characters: the main character and the names its Forms go
 * by, the player, and every NPC card attached to the story that isn't off,
 * linked ones included.
 */
export function castNames(character: Character | null, persona: Persona | null, cards: NarrativeCard[]): string[] {
  const names = [
    ...(character && !isNarrator(character.id) ? [character.name, ...namedForms(character).map((f) => f.displayName ?? "")] : []),
    persona?.name || "{{user}}",
    ...cards.filter((c) => c.type === "npc" && c.activation !== "off").map((c) => c.title),
  ];
  const seen = new Set<string>();
  return names
    .map((n) => n.trim())
    .filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()));
}

/** The Cast section: who exists, then the rules about new characters. */
export function castSection(names: string[]): string {
  return `## Cast\nNamed characters in this story: ${names.join(", ")}.\n${CAST_INSTRUCTION}`;
}
