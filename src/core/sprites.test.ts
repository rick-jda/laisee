import { describe, expect, it } from "vitest";
import type { NarrativeCard } from "./cards/types";
import { faceNames, findSprite, npcsOnStage, personaSpriteFor, spriteFor } from "./sprites";
import { NARRATOR_ID } from "./narrator";

const mira = {
  id: "mira",
  expressions: [
    { name: "angry", image: "face-angry", also: ["furious"] },
    { name: "happy", image: "face-happy" },
  ],
  sprite: "body-main",
  sprites: [
    { name: "angry", image: "body-angry" },
    { name: "happy", image: "body-happy" },
    { name: "waving", image: "body-waving" },
  ],
};

describe("sprites", () => {
  it("follows the reply's expression tag", () => {
    expect(spriteFor(mira, "<laisee-face>angry</laisee-face>\nHey.")).toBe("body-angry");
    expect(spriteFor(mira, "<laisee-face>none</laisee-face>\nHey.")).toBe("body-main");
    expect(spriteFor(mira, "No tag.")).toBe("body-main");
  });

  it("lets the player's mood win, as for the portrait", () => {
    expect(spriteFor(mira, "<laisee-face>angry</laisee-face>\nHey.", "Happy and calm")).toBe("body-happy");
  });

  it("carries an expression's also-matches words over to the sprite of the same keyword", () => {
    expect(findSprite(mira, "furious")?.image).toBe("body-angry");
  });

  it("uses mood families when nothing else matches", () => {
    expect(findSprite(mira, "amused")?.image).toBe("body-happy");
  });

  it("gives the Narrator no sprite", () => {
    expect(spriteFor({ ...mira, id: NARRATOR_ID }, "")).toBe("");
  });

  it("reads the player's actions for their sprite", () => {
    expect(personaSpriteFor(mira, "*waving* Over here!")).toBe("body-waving");
    expect(personaSpriteFor(mira, "I'm not angry.")).toBe("body-main");
  });

  it("asks the model for sprite keywords that have no expression", () => {
    expect(faceNames(mira)).toEqual(["angry", "happy", "waving"]);
    expect(faceNames({ id: "x", sprites: [{ name: "Shy", image: "b" }] })).toEqual(["shy"]);
  });

  it("puts NPCs named in the text on stage, earliest first, at most two", () => {
    const npc = (id: string, title: string, keywords: string[] = []): NarrativeCard => ({ id, type: "npc", title, content: "", activation: "keyword", keywords, priority: 0 });
    const cards = [npc("a", "Bram"), npc("b", "Old Tess", ["Tess"]), npc("c", "Kel"), { ...npc("d", "Off"), activation: "off" as const }];
    expect(npcsOnStage(cards, "Tess waves while Bram scowls.").map((c) => c.id)).toEqual(["b", "a"]);
    expect(npcsOnStage(cards, "Kel, Bram and Tess arrive.").map((c) => c.id)).toEqual(["c", "a"]);
    expect(npcsOnStage(cards, "Nobody. Off.")).toEqual([]);
  });
});
