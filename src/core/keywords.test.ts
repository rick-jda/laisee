import { expect, it } from "vitest";
import { matchesKeywords } from "./keywords";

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
