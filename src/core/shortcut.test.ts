import { describe, expect, it } from "vitest";
import { cleanDefinition, definitionTurns, extractTerms, mentionsOf, sameTerm, termTitle } from "./shortcut";

describe("extractTerms", () => {
  it("strips the brackets and lists each term once", () => {
    expect(extractTerms("I raise the <<Silver Lantern>> toward << the Drowned King >>. The <<silver lantern>> flickers.")).toEqual({
      text: "I raise the Silver Lantern toward the Drowned King. The silver lantern flickers.",
      terms: ["Silver Lantern", "the Drowned King"],
    });
  });

  it("leaves text without markers alone", () => {
    expect(extractTerms("I << shrug >")).toEqual({ text: "I << shrug >", terms: [] });
    expect(extractTerms("<<>>").terms).toEqual([]);
  });
});

describe("definition prompt", () => {
  const ctx = {
    term: "Silver Lantern",
    premise: "Noir fantasy in a drowned city.",
    sources: [
      { label: "Mira", text: "That silver lantern shows the dead, they say." },
      { label: "You", text: "Nice weather." },
      { label: "Chronicle", text: "Ash stole the Silver Lantern from the guild vault." },
    ],
  };

  it("uses only passages that mention the term", () => {
    expect(mentionsOf(ctx)).toEqual([
      "Mira: That silver lantern shows the dead, they say.",
      "Chronicle: Ash stole the Silver Lantern from the guild vault.",
    ]);
  });

  it("asks for a draft when the term is new, and an update when a card exists", () => {
    expect(definitionTurns(ctx, [])[1]!.content).toContain("hasn't been mentioned yet");
    expect(definitionTurns(ctx, mentionsOf(ctx), "Old text")[1]!.content).toContain("Current card text, to update");
  });

  it("cleans the answer into card content within the limit", () => {
    expect(cleanDefinition("Silver Lantern:\nA lamp that shows the dead.")).toBe("A lamp that shows the dead.");
    const long = "A sentence about the lamp. ".repeat(60);
    const cleaned = cleanDefinition(long);
    expect(cleaned.length).toBeLessThanOrEqual(1000);
    expect(cleaned.endsWith(".")).toBe(true);
  });
});

describe("termTitle", () => {
  it("drops a leading article and capitalizes", () => {
    expect(termTitle("the brass compass")).toBe("Brass compass");
    expect(termTitle("An Old Map")).toBe("Old Map");
    expect(termTitle("Theodora")).toBe("Theodora");
    expect(termTitle("the")).toBe("The");
  });
});

describe("sameTerm", () => {
  it("ignores a leading article and case", () => {
    expect(sameTerm("The keeper's logbook", "keeper's logbook")).toBe(true);
    expect(sameTerm("Silver Lantern", "the silver lantern")).toBe(true);
    expect(sameTerm("Silver Lantern", "Silver")).toBe(false);
  });
});

describe("cleanDefinition with the term", () => {
  it("drops a leading repeat of the term", () => {
    expect(cleanDefinition("Keeper's logbook: a worn, leather-bound book.", "keeper's logbook")).toBe("A worn, leather-bound book.");
    expect(cleanDefinition("**The Brass Compass** - points to fear.", "brass compass")).toBe("Points to fear.");
    expect(cleanDefinition("The compass points north.", "brass compass")).toBe("The compass points north.");
    expect(cleanDefinition("Term: Keeper's logbook\n\nA worn book with a torn page.", "keeper's logbook")).toBe("A worn book with a torn page.");
  });
});
