import { expect, it } from "vitest";
import { cardKeywords, matchesKeywords } from "./keywords";

it.each([
  ["Mira waves.", ["mira"], true],
  ["Have you seen Mira's ring?", ["Mira"], true],
  ["Miranda waves.", ["Mira"], false],
  ["The Silver Lantern is closed.", ["silver lantern"], true],
  ["A silver lanterns shop", ["silver lantern"], false],
  ["Café owner", ["café"], true],
  ["Price is $5 (cheap)", ["$5 (cheap)"], true],
  ["anything", ["  ", ""], false],
])("%s / %j → %s", (text, keys, expected) => {
  expect(matchesKeywords(text, keys)).toBe(expected);
});

it("falls back to the title (and an NPC's first name) when a card has no keywords", () => {
  expect(cardKeywords({ type: "lore", title: "Silver Lantern", keywords: ["lamp"] })).toEqual(["lamp"]);
  expect(cardKeywords({ type: "lore", title: "Silver Lantern", keywords: [" "] })).toEqual(["Silver Lantern"]);
  expect(cardKeywords({ type: "npc", title: "Tamsin Hale", keywords: [] })).toEqual(["Tamsin Hale", "Tamsin"]);
  expect(cardKeywords({ type: "item", title: " ", keywords: [] })).toEqual([]);
  expect(cardKeywords({ type: "lore", title: "The wreckers", keywords: [] })).toEqual(["The wreckers", "wreckers"]);
  expect(cardKeywords({ type: "npc", title: "The Grey Abbot", keywords: [] })).toEqual(["The Grey Abbot", "Grey Abbot", "Grey"]);
});
