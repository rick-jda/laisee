import { describe, expect, it } from "vitest";
import { parseTitleCard, readTitleCardsWhen, readTitleStyle, titleCardJson, titleDescription } from "./titleCards";

describe("title cards", () => {
  it("reads settings with safe defaults", () => {
    expect(readTitleCardsWhen(null)).toBe("before");
    expect(readTitleCardsWhen("after")).toBe("after");
    expect(readTitleCardsWhen("off")).toBe("off");
    expect(readTitleStyle("nonsense")).toBe("modern");
    expect(readTitleStyle("fantasy")).toBe("fantasy");
  });

  it("parses a location's choices, dropping anything unknown", () => {
    expect(parseTitleCard('{"description":true,"style":"cinematic","x":1}')).toEqual({ description: true, style: "cinematic" });
    expect(parseTitleCard('{"description":false,"style":"gothic"}')).toBeUndefined();
    expect(parseTitleCard("not json")).toBeUndefined();
    expect(parseTitleCard("")).toBeUndefined();
    expect(titleCardJson({})).toBe("");
    expect(titleCardJson({ description: true })).toBe('{"description":true}');
  });

  it("shows the description's first paragraph, cut at a sentence when it runs long", () => {
    expect(titleDescription("A quiet inn.\n\nNotes for the model: the innkeeper lies.")).toBe("A quiet inn.");
    const long = "The road climbs through pines to the old keep. " + "Wind moans through its broken towers and the gate hangs open. ".repeat(6);
    const d = titleDescription(long, 120);
    expect(d.length).toBeLessThanOrEqual(120);
    expect(d.endsWith(".")).toBe(true);
    expect(titleDescription("word ".repeat(80), 50)).toMatch(/word…$/);
  });
});
