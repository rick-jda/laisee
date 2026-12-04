import { CARD_TYPE_INFO, CARD_TYPES, type CardType, type Character, type NarrativeCard } from "./cards/types";
import { narratorFirst } from "./narrator";

/**
 * The Library's Narrative cards, and the sidebar entries under it that show one
 * kind at a time. Characters and personas live in their own tables (characters
 * keep their fuller editor), but they're listed here alongside story cards.
 */
export type LibraryFilter = "all" | "character" | "persona" | CardType;

/** The sidebar's entries under Narrative cards, in order. */
export const LIBRARY_KINDS: Exclude<LibraryFilter, "all">[] = ["character", "persona", ...CARD_TYPES];

/** The plural name for a sidebar entry. */
export function libraryLabel(f: LibraryFilter): string {
  if (f === "all") return "All cards";
  if (f === "character") return "Characters";
  if (f === "persona") return "Personas";
  if (f === "custom") return "Custom";
  if (f === "lore") return "Lore";
  return `${CARD_TYPE_INFO[f].label}s`;
}

/** An NPC card that follows a character card is listed with Characters, not NPCs. */
export function isCharacterNpc(c: NarrativeCard): boolean {
  return c.type === "npc" && c.link?.kind === "character";
}

/** The story cards shown under an entry. */
export function cardsIn(filter: LibraryFilter, cards: NarrativeCard[]): NarrativeCard[] {
  if (filter === "all") return cards;
  if (filter === "persona") return [];
  if (filter === "character") return cards.filter(isCharacterNpc);
  if (filter === "npc") return cards.filter((c) => c.type === "npc" && !isCharacterNpc(c));
  return cards.filter((c) => c.type === filter);
}

/** One row of the Characters list: a character, or an NPC card linked to one, placed just after it. */
export type CharacterRow = { kind: "character"; character: Character } | { kind: "npc"; card: NarrativeCard; of: Character | null };

/** Characters (the Narrator first), each followed by the NPC cards linked to it; NPCs whose character is gone come last. */
export function characterRows(characters: Character[], cards: NarrativeCard[]): CharacterRow[] {
  const npcs = cards.filter(isCharacterNpc);
  const rows: CharacterRow[] = [];
  for (const c of narratorFirst(characters)) {
    rows.push({ kind: "character", character: c });
    for (const n of npcs) if (n.link?.id === c.id) rows.push({ kind: "npc", card: n, of: c });
  }
  for (const n of npcs) if (!characters.some((c) => c.id === n.link?.id)) rows.push({ kind: "npc", card: n, of: null });
  return rows;
}

/** How many items each entry shows, for the counts beside them in the sidebar. */
export function libraryCounts(characters: number, personas: number, cards: NarrativeCard[]): Record<LibraryFilter, number> {
  const out = { all: characters + personas + cards.length, character: characters, persona: personas } as Record<LibraryFilter, number>;
  for (const t of CARD_TYPES) out[t] = cardsIn(t, cards).length;
  out.character += cardsIn("character", cards).length;
  return out;
}
