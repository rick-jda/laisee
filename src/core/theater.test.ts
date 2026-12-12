import { describe, expect, it } from "vitest";
import { THEATER_USER_GUIDE, theaterPlayerNext } from "./theater";

/**
 * The guide is a prompt contract: Impersonate folds it into the cue as the
 * player's stated intent, and the stage's split depends on what comes back
 * (a committed player turn, not narration). These pin the parts the loop
 * relies on — the sketch-then-write order the design asked for, the voice
 * the turn is committed in, and the pressure to keep the scene moving so the
 * auto-play never stalls or hands everything back to the story.
 */
describe("the theater guide", () => {
  it("settles the sketch before writing, in the player's own voice", () => {
    expect(THEATER_USER_GUIDE).toContain("rough sketch");
    expect(THEATER_USER_GUIDE).toContain("my voice");
  });

  it("keeps the scene moving and answers to the character, not the reader", () => {
    expect(THEATER_USER_GUIDE).toContain("{{char}}");
    expect(THEATER_USER_GUIDE).toMatch(/never stall/i);
    expect(THEATER_USER_GUIDE).toMatch(/hand the whole scene back/i);
  });
});

describe("whose turn Theater writes next", () => {
  it("is the story's on an empty branch and after a player's turn", () => {
    expect(theaterPlayerNext([])).toBe(false);
    expect(theaterPlayerNext([{ role: "assistant" }, { role: "user" }])).toBe(false);
  });

  it("is the player's when the branch ends on a reply, the opening included", () => {
    expect(theaterPlayerNext([{ role: "assistant" }])).toBe(true);
    expect(theaterPlayerNext([{ role: "user" }, { role: "assistant" }])).toBe(true);
  });
});
