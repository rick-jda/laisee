import { describe, expect, it } from "vitest";
import type { DynamicShot } from "./cards/types";
import { cooldownOf, currentShot, DEFAULT_COOLDOWN, firedShots, focusOf, parseShots, readShotShape, storyShots, type ShotEntry, type ShotMessage } from "./dynamicShots";

const shot = (id: string, keywords: string[], extra: Partial<DynamicShot> = {}): DynamicShot => ({ id, name: id, image: `data:image/png;base64,${id}`, keywords, ...extra });
const entry = (s: DynamicShot, owner = "Wren"): ShotEntry => ({ shot: s, owner });

let n = 0;
const u = (raw: string): ShotMessage => ({ id: `m${++n}`, role: "user", raw });
const a = (raw: string): ShotMessage => ({ id: `m${++n}`, role: "assistant", raw });

describe("Dynamic Shots", () => {
  const sword = entry(shot("sword", ["draws her sword", "blade"]));
  const smile = entry(shot("smile", ["smiles"]));

  it("fires on a keyword in the reply, as a whole word in any case", () => {
    const chat = [u("Hello."), a("Wren DRAWS HER SWORD with a grin.")];
    expect(currentShot(chat, [sword])?.shot.id).toBe("sword");
    expect(currentShot([u("Hi"), a("The bladesmith waves.")], [sword])).toBeNull();
  });

  it("fires on a keyword in the player's message the reply answers", () => {
    expect(currentShot([u("*I hand her the blade*"), a("She takes it.")], [sword])?.shot.id).toBe("sword");
  });

  it("ignores keywords in hidden tags and thoughts", () => {
    expect(currentShot([u("Hi"), a("Hello. <laisee-face>smiles</laisee-face>")], [smile])).toBeNull();
  });

  it("shows only while the reply that fired it is the latest message", () => {
    const chat = [u("Hi"), a("She smiles.")];
    expect(currentShot(chat, [smile])).not.toBeNull();
    expect(currentShot([...chat, u("What now?")], [smile])).toBeNull();
    expect(currentShot([...chat, a("They walk on.")], [smile])).toBeNull();
  });

  it("waits for a reply that's still being written", () => {
    const chat = [u("Hi"), a("She smiles.")];
    expect(currentShot(chat, [smile], chat[1]!.id)).toBeNull();
  });

  it("cools down for 5 turns by default, then fires again", () => {
    const chat: ShotMessage[] = [];
    const fired: boolean[] = [];
    for (let t = 0; t < 8; t++) {
      chat.push(u("Go on."), a("She smiles."));
      fired.push(currentShot(chat, [smile]) !== null);
    }
    expect(DEFAULT_COOLDOWN).toBe(5);
    expect(fired).toEqual([true, false, false, false, false, false, true, false]);
  });

  it("uses a shot's own cooldown", () => {
    const quick = entry(shot("smile", ["smiles"], { cooldown: 1 }));
    const chat = [u("a"), a("She smiles."), u("b"), a("She smiles."), u("c"), a("She smiles.")];
    expect(firedShots(chat, [quick]).map((f) => f.messageId)).toEqual([chat[1]!.id, chat[5]!.id]);
  });

  it("picks the keyword mentioned first when two shots could fire, and only that one cools down", () => {
    const chat = [u("Hi"), a("She smiles, then draws her sword.")];
    expect(currentShot(chat, [sword, smile])?.shot.id).toBe("smile");
    const next = [...chat, u("Whoa"), a("The blade gleams.")];
    expect(currentShot(next, [sword, smile])?.shot.id).toBe("sword");
  });

  it("follows the version of a reply that's shown", () => {
    const chat = [u("Hi"), a("She frowns.")];
    expect(currentShot(chat, [smile])).toBeNull();
    chat[1] = { ...chat[1]!, raw: "She smiles." };
    expect(currentShot(chat, [smile])).not.toBeNull();
  });

  it("skips shots with no keywords or picture", () => {
    expect(currentShot([u("Hi"), a("She smiles.")], [entry(shot("x", []))])).toBeNull();
    expect(currentShot([u("Hi"), a("She smiles.")], [entry({ ...shot("x", ["smiles"]), image: "" })])).toBeNull();
  });

  it("tidies stored shots", () => {
    const parsed = parseShots(JSON.stringify([{ id: "a", name: "A", image: "data:x", keywords: [" blade ", "Blade", ""], cooldown: 500, focus: { x: 2, y: 0.25 } }, { name: "no image" }, "junk"]));
    expect(parsed).toEqual([{ id: "a", name: "A", image: "data:x", keywords: ["blade"], cooldown: 99, focus: { x: 1, y: 0.25 } }]);
    expect(parseShots("not json")).toEqual([]);
    expect(cooldownOf({})).toBe(5);
    expect(cooldownOf({ cooldown: -3 })).toBe(0);
    expect(focusOf({})).toEqual({ x: 0.5, y: 0.5 });
    expect(readShotShape("circle")).toBe("circle");
    expect(readShotShape("hexagon")).toBe("triangle");
  });

  it("gathers a story's shots from its character, persona and attached cards", () => {
    const lantern = shot("lantern", ["lantern"]);
    const hobbShot = shot("hobb", ["Hobb grins"]);
    const list = storyShots({
      character: { name: "Wren", shots: [smile.shot] },
      persona: { name: "Me", shots: [sword.shot] },
      cards: [
        { title: "Lantern", activation: "keyword", shots: [lantern] },
        { title: "Off card", activation: "off", shots: [shot("off", ["x"])] },
        { title: "Hobb", activation: "keyword", link: { kind: "character", id: "c2", basis: "" } },
      ],
      characters: [{ id: "c2", name: "Hobb", shots: [hobbShot] }],
      personas: [],
    });
    expect(list.map((e) => `${e.owner}:${e.shot.id}`)).toEqual(["Wren:smile", "Me:sword", "Lantern:lantern", "Hobb:hobb"]);
  });
});
