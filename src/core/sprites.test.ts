import { describe, expect, it } from "vitest";
import { faceNames, findSprite, personaSpriteFor, spriteFor, spriteLookByMood } from "./sprites";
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
    // Then the Author's note it was sent with; the message's own action comes first.
    expect(personaSpriteFor(mira, "Over here!", "", "*waving*")).toBe("body-waving");
    expect(personaSpriteFor(mira, "*angry* Over here!", "", "*waving*")).toBe("body-angry");
  });

  it("asks the model for sprite keywords that have no expression", () => {
    expect(faceNames(mira)).toEqual(["angry", "happy", "waving"]);
    expect(faceNames({ id: "x", sprites: [{ name: "Shy", image: "b" }] })).toEqual(["shy"]);
  });

  it("picks a sprite from a mood the stage already read off the tag", () => {
    expect(spriteLookByMood(mira, "angry").image).toBe("body-angry");
    expect(spriteLookByMood(mira, "none").image).toBe("body-main");
    expect(spriteLookByMood(mira, "angry", "happy").image).toBe("body-happy");
  });
});
