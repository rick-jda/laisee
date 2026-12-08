import { describe, expect, it } from "vitest";
import { faceFor, stripFace } from "./expressions";
import { presentNames, replyPresent, replySpeakers, stageSpeakers, tagPairs, type StageCast, type StageTurn } from "./stage";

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

  it("reads the present list at the end of the tag", () => {
    expect(presentNames("Ana: smug; present: Ana, Ben and Kel")).toEqual(["Ana", "Ben", "Kel"]);
    expect(presentNames("Ana: smug; present: none")).toEqual([]);
    expect(presentNames("Ana: smug")).toBeNull();
    expect(replyPresent(reply("Ana: smug; present: ana, Lady Tess, Stranger"), cast)).toEqual(["ana", "tess"]);
    // A Main's mood is still read from their own entry, and a long tag is still taken out.
    expect(faceFor("Ana: smug; present: Ana, Ben", "Ana")).toBe("smug");
    const long = `Ana: smug; Ben: calm; present: ${Array.from({ length: 20 }, (_, i) => `Character Number ${i}`).join(", ")}`;
    expect(stripFace(`<laisee-face>${long}</laisee-face>\nHello.`)).toEqual({ text: "Hello.", face: long });
    // The present entry is not a speaker.
    expect(replySpeakers(reply("Ana: smug; present: Ana, Ben"), cast)).toEqual([{ key: "ana", mood: "smug" }]);
  });

  it("keeps silent characters who are present on stage", () => {
    // Ben spoke, then stays silent but present while Ana talks.
    expect(keys([reply("Ben: calm; present: Ben, Ana"), reply("Ana: smug; present: Ana, Ben")])).toEqual(["ben", "ana"]);
    // Kel was never heard but is present: he takes a free place, with no mood.
    const stage = stageSpeakers([reply("Ana: smug; present: Ana, Kel")], cast);
    expect(stage).toEqual([
      { key: "ana", mood: "smug" },
      { key: "kel", mood: "" },
    ]);
  });

  it("takes those who leave off the stage at once", () => {
    const turns = [me(), reply("Ana: smug; Ben: calm; present: Ana, Ben"), reply("Ana: sad; present: Ana")];
    expect(keys(turns)).toEqual(["me", "ana"]);
    // Someone who speaks and leaves in the same reply doesn't stay.
    expect(keys([reply("Ana: smug; Ben: calm; present: Ana")])).toEqual(["ana"]);
    // Everyone left; the player stays.
    expect(keys([me(), reply("Ana: smug; present: Ana"), reply("present: none")])).toEqual(["me"]);
  });

  it("gives speakers the places before silent characters", () => {
    // Four present: Kel and Tess speak, so Ana (spoke earlier) keeps the last place over silent Ben, who never spoke.
    const turns = [reply("Ana: smug; present: Ana"), reply("Kel: angry; Tamsin Hale: wary; present: Ana, Ben, Kel, Tamsin Hale")];
    expect(keys(turns)).toEqual(["ana", "kel", "tess"]);
    // A speaker pushes a silent character off a full stage, not the one who spoke last.
    const full = [reply("Ana: smug; Ben: calm; Kel: sad; present: Ana, Ben, Kel"), reply("Kel: sad; present: Ana, Ben, Kel"), reply("Tamsin Hale: wary; Kel: sad; present: Ana, Ben, Kel, Tamsin Hale")];
    expect(keys(full)).toEqual(["tess", "ben", "kel"]);
  });

  it("brings back a silent character who returns with the mood they last had", () => {
    const turns = [reply("Ben: calm; present: Ben"), reply("Ana: smug; present: Ana"), reply("Ana: smug; present: Ana, Ben")];
    expect(stageSpeakers(turns, cast)).toEqual([
      { key: "ana", mood: "smug" },
      { key: "ben", mood: "calm" },
    ]);
  });

  it("works the old way for replies without a present list", () => {
    expect(keys([reply("Ana: smug; Ben: calm"), reply("Ana: sad")])).toEqual(["ana", "ben"]);
  });
});

