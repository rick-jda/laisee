import { describe, expect, it } from "vitest";
import { findVariant, locationPicture, MAIN_PICK, parseSceneLook, type SceneMessage } from "./locationImages";

const forest = {
  id: "loc1",
  avatar: "data:forest",
  expressions: [
    { name: "greattree", image: "data:tree", also: ["oldoak"] },
    { name: "river", image: "data:river" },
    { name: "camp", image: "data:camp" },
  ],
};

const msg = (createdAt: number, raw: string): SceneMessage => ({ createdAt, raw });

describe("findVariant", () => {
  it("matches words joined within a phrase, in any case", () => {
    expect(findVariant(forest, "They walk up to the Great Tree.")?.name).toBe("greattree");
    expect(findVariant(forest, "the great tree's roots")?.name).toBe("greattree");
    expect(findVariant(forest, "Beneath the old oak")?.name).toBe("greattree");
  });

  it("never joins words across phrases", () => {
    expect(findVariant(forest, "It was great. Tree after tree.")).toBeNull();
  });

  it("prefers the last mention in a passage", () => {
    expect(findVariant(forest, "We left the river behind. Ahead stood the Great Tree.")?.name).toBe("greattree");
    expect(findVariant(forest, "From the Great Tree, she ran down to the river.")?.name).toBe("river");
  });

  it("has no mood-family fallback", () => {
    const happy = { id: "x", expressions: [{ name: "happy", image: "data:h" }] };
    expect(findVariant(happy, "amused")).toBeNull();
  });
});

describe("locationPicture", () => {
  it("shows the main image with no mention", () => {
    expect(locationPicture(forest, [msg(10, "Birds sing.")], { locationId: "loc1", at: 5, pick: "" })).toEqual({ image: "data:forest", variant: "", why: "main" });
  });

  it("shows the latest mentioned variant since the scene arrived", () => {
    const messages = [msg(10, "Let's go to the river."), msg(20, "The camp fire crackles."), msg(30, "Nothing special.")];
    expect(locationPicture(forest, messages, { locationId: "loc1", at: 5, pick: "" }).variant).toBe("camp");
  });

  it("ignores mentions from before the scene arrived", () => {
    const messages = [msg(10, "Remember the Great Tree?"), msg(20, "We arrive.")];
    expect(locationPicture(forest, messages, { locationId: "loc1", at: 15, pick: "" }).variant).toBe("");
  });

  it("counts the message written at the moment of arrival", () => {
    expect(locationPicture(forest, [msg(15, "To the Great Tree!")], { locationId: "loc1", at: 15, pick: "" }).variant).toBe("greattree");
  });

  it("keeps a player's pick until something new is mentioned", () => {
    const look = { locationId: "loc1", at: 20, pick: "river" };
    expect(locationPicture(forest, [msg(10, "the camp")], look)).toEqual({ image: "data:river", variant: "river", why: "picked" });
    expect(locationPicture(forest, [msg(10, "the camp"), msg(25, "Back at camp.")], look).variant).toBe("camp");
  });

  it("can be set back to the main image", () => {
    const look = { locationId: "loc1", at: 20, pick: MAIN_PICK };
    expect(locationPicture(forest, [msg(10, "the camp")], look)).toEqual({ image: "data:forest", variant: "", why: "picked" });
  });

  it("ignores a pick that no longer exists", () => {
    expect(locationPicture(forest, [], { locationId: "loc1", at: 0, pick: "waterfall" }).variant).toBe("");
  });

  it("reads only recent messages when it doesn't know when the scene arrived", () => {
    const old = [msg(1, "the river"), ...Array.from({ length: 20 }, (_, i) => msg(i + 2, "walking"))];
    expect(locationPicture(forest, old, null).variant).toBe("");
    expect(locationPicture(forest, [...old, msg(50, "the camp")], { locationId: "other", at: 0, pick: "" }).variant).toBe("camp");
  });

  it("ignores hidden tags and thoughts", () => {
    const raw = "<laisee-face>river</laisee-face>\nShe smiles.";
    expect(locationPicture(forest, [msg(10, raw)], { locationId: "loc1", at: 0, pick: "" }).variant).toBe("");
  });

  it("shows nothing for a location without pictures", () => {
    expect(locationPicture({ id: "l2" }, [msg(1, "river")], null).image).toBe("");
  });
});

describe("parseSceneLook", () => {
  it("reads a stored look and rejects junk", () => {
    expect(parseSceneLook('{"locationId":"a","at":3,"pick":"x"}')).toEqual({ locationId: "a", at: 3, pick: "x" });
    expect(parseSceneLook("nope")).toBeNull();
    expect(parseSceneLook('{"at":3}')).toBeNull();
  });
});
