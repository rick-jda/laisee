import { describe, expect, it } from "vitest";
import type { NarrativeCard } from "./cards/types";
import { cardsIn, libraryCounts, libraryLabel, LIBRARY_KINDS, NEW_CARD_TYPES } from "./library";

const card = (id: string, type: NarrativeCard["type"], cast = false): NarrativeCard => ({
  id,
  type,
  title: id,
  content: "",
  activation: "keyword",
  keywords: [],
  priority: 0,
  ...(cast ? { cast: true, link: { kind: "character", id, basis: "" } } : {}),
});

const cards = [card("lore1", "lore"), card("ada", "npc", true), card("oldNpc", "npc"), card("place", "location")];

describe("library entries", () => {
  it("lists every kind once, Characters first, with no Personas or NPCs entry", () => {
    expect(LIBRARY_KINDS[0]).toBe("character");
    expect(new Set(LIBRARY_KINDS).size).toBe(LIBRARY_KINDS.length);
    expect(LIBRARY_KINDS).not.toContain("npc");
    expect(NEW_CARD_TYPES).not.toContain("npc");
    expect(libraryLabel("lore")).toBe("Lore");
    expect(libraryLabel("location")).toBe("Locations");
  });

  it("never lists a story's side characters or old NPC cards as cards", () => {
    expect(cardsIn("all", cards).map((c) => c.id)).toEqual(["lore1", "place"]);
    expect(cardsIn("character", cards)).toEqual([]);
    expect(cardsIn("location", cards).map((c) => c.id)).toEqual(["place"]);
  });

  it("counts what each entry shows", () => {
    const n = libraryCounts(3, cards);
    expect(n.all).toBe(5);
    expect(n.character).toBe(3);
    expect(n.lore).toBe(1);
    expect(n.item).toBe(0);
  });
});
