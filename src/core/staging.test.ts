import { describe, expect, it } from "vitest";
import type { Character } from "./cards/types";
import { DEFAULT_FORM } from "./forms";
import { NARRATOR_ID } from "./narrator";
import { stagingFormId, stagingInventory, stagingTurns, parseStagingVerdict, type StagingInventory } from "./staging";

/** A character with a real inventory: expressions, sprite keywords, and one Form. */
const mira = {
  id: "c1",
  name: "Mira",
  expressions: [
    { name: "angry", image: "face-angry" },
    { name: "happy", image: "face-happy" },
  ],
  sprite: "body-main",
  sprites: [
    { name: "angry", image: "body-angry" },
    { name: "happy", image: "body-happy" },
    { name: "waving", image: "body-waving" },
  ],
  forms: [{ id: "f1", name: "Disguise", displayName: "Sir Ashby" }],
} as unknown as Character;

const inv: StagingInventory = { expressions: ["angry", "happy", "waving"], forms: ["Sir Ashby"], any: true };

describe("stagingInventory", () => {
  it("lists the real sprites and Forms, including sprite keywords without expressions", () => {
    const got = stagingInventory(mira);
    // faceNames' contract: expressions plus any sprite keyword that has no expression of its own.
    expect(got.expressions).toEqual(["angry", "happy", "waving"]);
    expect(got.forms).toEqual(["Sir Ashby"]);
    expect(got.any).toBe(true);
  });

  it("is empty for the Narrator, for nobody, and for a character with nothing to show", () => {
    expect(stagingInventory(null).any).toBe(false);
    expect(stagingInventory({ id: NARRATOR_ID, name: "Narrator" } as unknown as Character).any).toBe(false);
    const plain = { id: "c2", name: "Plain" };
    expect(stagingInventory(plain as unknown as Character)).toEqual({ expressions: [], forms: [], any: false });
  });
});

describe("parseStagingVerdict", () => {
  it("reads the two-line contract", () => {
    expect(parseStagingVerdict("form: Sir Ashby\nsprite: happy", inv)).toEqual({ form: "Sir Ashby", sprite: "happy" });
  });

  it("reads NONE and its synonyms as keep-what-stands", () => {
    expect(parseStagingVerdict("form: NONE\nsprite: none", inv)).toEqual({});
    expect(parseStagingVerdict("form: n/a\nsprite: keep", inv)).toEqual({});
  });

  it("validates sprites against the inventory, strictly", () => {
    expect(parseStagingVerdict("sprite: nervous", inv)).toEqual({});
    expect(parseStagingVerdict("Sprite: HAPPY", inv)).toEqual({ sprite: "HAPPY" });
  });

  it("resolves form names leniently — that is apply-time bracketForm's job", () => {
    expect(parseStagingVerdict("form: Werewolf", inv)).toEqual({ form: "Werewolf" });
  });

  it("ignores prose around the contract lines", () => {
    expect(parseStagingVerdict("I think\nform: NONE\nsprite: happy\nmaybe so", inv)).toEqual({ sprite: "happy" });
  });

  it("drops over-long values and quote noise", () => {
    expect(parseStagingVerdict(`sprite: ${"x".repeat(100)}`, inv)).toEqual({});
    expect(parseStagingVerdict('sprite: "happy"', inv)).toEqual({ sprite: "happy" });
  });

  it("never throws on garbage", () => {
    expect(parseStagingVerdict("", inv)).toEqual({});
    expect(parseStagingVerdict("form:\nsprite: : :", inv)).toEqual({});
  });
});

describe("stagingFormId", () => {
  it("resolves a Form by display name, and the character's own name to the default", () => {
    expect(stagingFormId(mira, { form: "Sir Ashby" })).toBe("f1");
    expect(stagingFormId(mira, { form: "Mira" })).toBe(DEFAULT_FORM);
    expect(stagingFormId(mira, {})).toBeNull();
  });
});

describe("stagingTurns", () => {
  const base = {
    charName: "Mira",
    inv,
    currentForm: "",
    heatLine: "Heat: steady. Openly romantic and physical.",
    excerpt: `"You're here." *She smiles.*`,
  };

  it("carries the inventory, the order, the criteria and the contract", () => {
    const [system, user] = stagingTurns(base);
    expect(system!.content).toContain("Staging direction");
    expect(system!.content).toContain("Sir Ashby"); // the Forms
    expect(system!.content).toContain("waving"); // the sprite keywords
    expect(system!.content).toContain("FORM first");
    expect(system!.content).toContain("sprite: NONE");
    expect(system!.content).toContain("Heat: steady");
    expect(system!.content).toContain("NONE");
    expect(user!.content).toContain("You're here.");
    expect(system!.role).toBe("system");
  });

  it("says so when there are no Forms or no sprites to name", () => {
    const [system] = stagingTurns({ ...base, inv: { expressions: [], forms: [], any: false } });
    expect(system!.content).toContain("none — they have no Forms");
  });

  it("carries the pace and the scene plan when there are any", () => {
    const [system] = stagingTurns({ ...base, pace: "slow", plan: "escalate to the balcony, wind down before midnight" });
    expect(system!.content).toContain("pace: slow");
    expect(system!.content).toContain("wind down before midnight");
  });

  it("leaves them out when there are none", () => {
    const [system] = stagingTurns(base);
    expect(system!.content).not.toContain("pace:");
    expect(system!.content).not.toContain("scene plan");
  });
});