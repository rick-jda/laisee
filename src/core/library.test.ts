import { describe, expect, it } from "vitest";
import type { Character, NarrativeCard } from "./cards/types";
import { cardsIn, characterRows, libraryCounts, libraryLabel, LIBRARY_KINDS } from "./library";
import { NARRATOR_ID } from "./narrator";

const ch = (id: string, name = id) => ({ id, name }) as Character;
const card = (id: string, type: NarrativeCard["type"], link?: NarrativeCard["link"]): NarrativeCard => ({
  id,
  type,
  title: id,
  content: "",
  activation: "keyword",
  keywords: [],
  priority: 0,
  ...(link ? { link } : {}),
});

const cards = [
  card("lore1", "lore"),
  card("npcFree", "npc"),
  card("npcAda", "npc", { kind: "character", id: "ada", basis: "" }),
  card("npcPersona", "npc", { kind: "persona", id: "p1", basis: "" }),
  card("npcGone", "npc", { kind: "character", id: "deleted", basis: "" }),
  card("place", "location"),
];

describe("library entries", () => {
  it("lists every kind once, characters and personas first", () => {
    expect(LIBRARY_KINDS.slice(0, 2)).toEqual(["character", "persona"]);
    expect(new Set(LIBRARY_KINDS).size).toBe(LIBRARY_KINDS.length);
    expect(libraryLabel("npc")).toBe("NPCs");
    expect(libraryLabel("lore")).toBe("Lore");
    expect(libraryLabel("location")).toBe("Locations");
  });

  it("puts NPCs linked to a character under Characters, and the rest under NPCs", () => {
    expect(cardsIn("character", cards).map((c) => c.id)).toEqual(["npcAda", "npcGone"]);
    expect(cardsIn("npc", cards).map((c) => c.id)).toEqual(["npcFree", "npcPersona"]);
    expect(cardsIn("persona", cards)).toEqual([]);
    expect(cardsIn("all", cards)).toHaveLength(cards.length);
    expect(cardsIn("location", cards).map((c) => c.id)).toEqual(["place"]);
  });

  it("orders characters with the Narrator first and each linked NPC after its character", () => {
    const rows = characterRows([ch("ada"), ch(NARRATOR_ID, "Narrator"), ch("bo")], cards);
    expect(rows.map((r) => (r.kind === "character" ? r.character.id : `npc:${r.card.id}`))).toEqual([
      NARRATOR_ID,
      "ada",
      "npc:npcAda",
      "bo",
      "npc:npcGone",
    ]);
  });

  it("counts what each entry shows", () => {
    const n = libraryCounts(3, 2, cards);
    expect(n.all).toBe(11);
    expect(n.character).toBe(5);
    expect(n.persona).toBe(2);
    expect(n.npc).toBe(2);
    expect(n.lore).toBe(1);
    expect(n.item).toBe(0);
  });
});
