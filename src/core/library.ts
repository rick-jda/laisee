import { CARD_TYPE_INFO, CARD_TYPES, type CardType, type NarrativeCard } from "./cards/types";

/**
 * The Library's Narrative cards, and the sidebar entries under it that show one
 * kind at a time. Characters live in their own table (and keep their fuller
 * editor), but they're listed here alongside story cards. Personas and NPC
 * cards became characters: every character can be a story's main character,
 * a side character, or the one the player plays (see core/storyCast).
 */
export type LibraryFilter = "all" | "character" | CardType;

/** Story card types that can still be made: NPCs are characters now. */
export const NEW_CARD_TYPES: CardType[] = CARD_TYPES.filter((t) => t !== "npc");

/** The sidebar's entries under Narrative cards, in order. */
export const LIBRARY_KINDS: Exclude<LibraryFilter, "all">[] = ["character", ...NEW_CARD_TYPES];

/** The plural name for a sidebar entry. */
export function libraryLabel(f: LibraryFilter): string {
  if (f === "all") return "All cards";
  if (f === "character") return "Characters";
  if (f === "custom") return "Custom";
  if (f === "lore") return "Lore";
  return `${CARD_TYPE_INFO[f].label}s`;
}

/** The story cards shown under an entry: never a story's side characters, which are characters. */
export function cardsIn(filter: LibraryFilter, cards: NarrativeCard[]): NarrativeCard[] {
  const stored = cards.filter((c) => !c.cast && c.type !== "npc");
  if (filter === "all") return stored;
  if (filter === "character") return [];
  return stored.filter((c) => c.type === filter);
}

/** How many items each entry shows, for the counts beside them in the sidebar. */
export function libraryCounts(characters: number, cards: NarrativeCard[]): Record<LibraryFilter, number> {
  const out = { all: characters + cardsIn("all", cards).length, character: characters } as Record<LibraryFilter, number>;
  for (const t of CARD_TYPES) out[t] = cardsIn(t, cards).length;
  return out;
}
