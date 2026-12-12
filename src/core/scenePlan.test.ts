import { describe, expect, it } from "vitest";
import { SCENE_PLAN_TITLE, scenePlanTurns, tidyScenePlan } from "./scenePlan";

const base = {
  charName: "Mira",
  locationTitle: "The old bookshop",
  heatLine: "Heat: steady. Openly romantic and physical.",
  reason: "opening" as const,
  recent: "Player: Hello.\nMira: \"You came.\"",
};

describe("scene plans", () => {
  it("drafts the arc under the heat, at the place, from the scene so far", () => {
    const [system, user] = scenePlanTurns(base);
    expect(system!.content).toContain("Scene plan");
    expect(system!.content).toContain("Heat: steady");
    expect(system!.content).toContain("The old bookshop");
    expect(system!.content).toContain("just starting");
    expect(system!.content).toContain("wind-down");
    expect(user!.content).toContain("You came.");
  });

  it("treats a move as history behind the new scene", () => {
    const [system] = scenePlanTurns({ ...base, reason: "move" });
    expect(system!.content).toContain("just moved to a new place");
    expect(system!.content).toContain("earlier beats are history");
    expect(system!.content).not.toContain("just starting");
  });

  it("omits the place line when the scene stands nowhere in particular", () => {
    const [system] = scenePlanTurns({ ...base, locationTitle: undefined });
    expect(system!.content).not.toContain("stands in");
  });

  it("names the card by its title convention", () => {
    expect(SCENE_PLAN_TITLE).toBe("Scene plan");
  });
});

describe("tidyScenePlan", () => {
  it("keeps plain prose as it is", () => {
    expect(tidyScenePlan("  Escalate slowly; wind down before the rain stops.  ")).toBe("Escalate slowly; wind down before the rain stops.");
  });

  it("collapses runaway blank lines but keeps paragraph breaks", () => {
    expect(tidyScenePlan("one\n\n\n\nthree")).toBe("one\n\nthree");
  });

  it("caps at a sentence boundary when the plan runs long", () => {
    // The boundary must sit in the cap's back half, where cutting is cheaper
    // than the ellipsis: 450 + 300 chars of prose, then a run with no end.
    const long = `${"A".repeat(450)}. ${"B".repeat(300)}. ${"C".repeat(200)} tail`;
    const got = tidyScenePlan(long);
    expect(got.length).toBeLessThanOrEqual(800);
    expect(got.endsWith(".")).toBe(true);
    expect(got).not.toContain("tail");
  });

  it("falls back to an ellipsis when there is no sentence end in reach", () => {
    const got = tidyScenePlan("x".repeat(900));
    expect(got.length).toBeLessThanOrEqual(800);
    expect(got.endsWith("…")).toBe(true);
  });

  it("lands nothing when the pass said nothing", () => {
    expect(tidyScenePlan("   ")).toBe("");
    expect(tidyScenePlan("")).toBe("");
  });
});