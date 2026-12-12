import { describe, expect, it } from "vitest";
import { THEATER_NUDGE_AFTER, THEATER_USER_GUIDE, parseAutoStop } from "./theater";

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

describe("the auto-stop setting", () => {
  it("reads a positive turn count and nothing else as a count", () => {
    expect(parseAutoStop("12")).toBe(12);
    expect(parseAutoStop(" 8 ")).toBe(8);
  });

  it("reads empty, off and garbage as off", () => {
    expect(parseAutoStop("")).toBe(0);
    expect(parseAutoStop(null)).toBe(0);
    expect(parseAutoStop(undefined)).toBe(0);
    expect(parseAutoStop("off")).toBe(0);
    expect(parseAutoStop("OFF")).toBe(0);
    expect(parseAutoStop("abc")).toBe(0);
    expect(parseAutoStop("-3")).toBe(0);
    expect(parseAutoStop("0")).toBe(0);
    expect(parseAutoStop("2.5")).toBe(0);
    expect(parseAutoStop("99999")).toBe(0);
  });
});

describe("the nudge", () => {
  it("asks after a stretch of turns, never immediately", () => {
    expect(Number.isInteger(THEATER_NUDGE_AFTER)).toBe(true);
    expect(THEATER_NUDGE_AFTER).toBeGreaterThan(3);
  });
});