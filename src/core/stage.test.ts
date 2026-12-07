import { describe, expect, it } from "vitest";
import { replySpeakers, stageSpeakers, tagPairs, type StageCast, type StageTurn } from "./stage";

const me = (text = "Hi."): StageTurn => ({ role: "user", raw: text, text: () => text });
const reply = (face: string, text = "They talk."): StageTurn => {
  const raw = face ? `<laisee-face>${face}</laisee-face>\n${text}` : text;
  return { role: "assistant", raw, text: () => text };
};

const cast: StageCast = {
  player: { key: "me", names: ["Wren"] },
  first: { key: "ana", names: ["Ana"] },
  others: [
    { key: "ben", names: ["Ben"] },
    { key: "tess", names: ["Tamsin Hale", "Lady Tess"], keywords: ["Tamsin Hale", "Tamsin"] },
    { key: "kel", names: ["Kel"] },
  ],
};
const keys = (turns: StageTurn[], c = cast) => stageSpeakers(turns, c).map((s) => s.key);

describe("stage speakers", () => {
  it("reads every name in the tag, with its mood", () => {
    expect(tagPairs("Ana: smug; Tamsin Hale: wary")).toEqual([
      { name: "Ana", mood: "smug" },
      { name: "Tamsin Hale", mood: "wary" },
    ]);
    expect(replySpeakers(reply("ana: smug; Lady Tess: wary"), cast)).toEqual([
      { key: "ana", mood: "smug" },
      { key: "tess", mood: "wary" },
    ]);
  });

  it("keeps the last three distinct speakers, the player included", () => {
    expect(keys([me(), reply("Ana: smug")])).toEqual(["me", "ana"]);
    expect(keys([me(), reply("Ana: smug; Ben: calm")])).toEqual(["me", "ana", "ben"]);
    // Kel takes the place of whoever spoke longest ago: the player.
    expect(keys([me(), reply("Ana: smug; Ben: calm"), reply("Kel: angry")])).toEqual(["kel", "ana", "ben"]);
    // The player speaking again takes Ana's place; Ben and Kel keep theirs.
    expect(keys([me(), reply("Ana: smug; Ben: calm"), reply("Kel: angry"), me()])).toEqual(["kel", "me", "ben"]);
  });

  it("gives Main characters no special place", () => {
    expect(keys([reply("Ana: smug"), reply("Ben: calm"), reply("Kel: sad"), reply("Tamsin Hale: wary")])).toEqual(["tess", "ben", "kel"]);
  });

  it("keeps each speaker's latest mood", () => {
    const stage = stageSpeakers([reply("Ana: smug; Ben: calm"), reply("Ana: angry")], cast);
    expect(stage).toEqual([
      { key: "ana", mood: "angry" },
      { key: "ben", mood: "calm" },
    ]);
  });

  it("leaves out the player when they don't stand on the stage", () => {
    expect(keys([me(), reply("Ana: smug")], { ...cast, player: undefined })).toEqual(["ana"]);
  });

  it("reads a reply without names the old way: the first main, and up to two others the text names", () => {
    expect(replySpeakers(reply("smug", "Tamsin waves while Kel and Ben watch."), cast)).toEqual([
      { key: "ana", mood: "smug" },
      { key: "tess", mood: "" },
      { key: "kel", mood: "" },
    ]);
    expect(replySpeakers(reply("", "No tag at all."), cast)).toEqual([{ key: "ana", mood: "" }]);
    // A tag naming only strangers counts as no names.
    expect(replySpeakers(reply("Wren: happy"), cast)).toEqual([{ key: "ana", mood: "" }]);
  });

  it("waits for a streaming reply's tag before it changes the stage", () => {
    const streaming: StageTurn = { role: "assistant", raw: "<laisee-face>Ben: ca", text: () => "", streaming: true };
    expect(keys([me(), reply("Ana: smug"), streaming])).toEqual(["me", "ana"]);
  });

  it("is empty with nobody to show", () => {
    expect(keys([me(), reply("Ana: smug")], { others: [] })).toEqual([]);
  });
});
