import { describe, expect, it } from "vitest";
import type { Character } from "./cards/types";
import { coreJson, coreSpriteLook, formCore, keywordPoses, parseCoreSprites, withPose } from "./coreSprites";
import { faceNames, findSprite, hasSprites, spriteLookByMood } from "./sprites";
import { NO_IMAGE } from "./expressions";
import { withForm } from "./forms";
import { npcLooks } from "./npcLink";
import { castCard } from "./storyCast";

const A = "data:image/png;base64,AAAA";
const B = "data:image/png;base64,BBBB";
const C = "data:image/png;base64,CCCC";
const frame = { size: 1.5, distance: 1, x: 0, y: 0, crop: { top: 0, right: 0, bottom: 0, left: 0 } };
const frame2 = { ...frame, size: 0.8 };

describe("core sprites", () => {
  it("reads only known poses with a picture, and stores nothing when empty", () => {
    expect(parseCoreSprites('{"attack":{"image":"' + A + '"},"sneeze":{"image":"' + A + '"},"defend":{"image":""},"dying":{"image":"none"}}')).toEqual({ attack: { image: A } });
    expect(parseCoreSprites("not json")).toEqual({});
    expect(parseCoreSprites(["x"])).toEqual({});
    expect(coreJson({})).toBe("");
    expect(JSON.parse(coreJson({ ready: { image: A, frame } }))).toEqual({ ready: { image: A, frame } });
  });

  it("shows a pose's own picture with its own framing, else Neutral's", () => {
    const owner = { sprite: A, spriteFrame: frame, coreSprites: { attack: { image: B }, defend: { image: C, frame: frame2 } } };
    expect(coreSpriteLook(owner, "attack")).toEqual({ image: B, frame, fallback: false });
    expect(coreSpriteLook(owner, "defend")).toEqual({ image: C, frame: frame2, fallback: false });
    expect(coreSpriteLook(owner, "injured")).toEqual({ image: A, frame, fallback: true });
    expect(coreSpriteLook(owner, "neutral")).toEqual({ image: A, frame, fallback: false });
    expect(coreSpriteLook({ sprite: NO_IMAGE }, "dying")).toEqual({ image: "", frame: null, fallback: true });
  });

  it("sets and clears one pose", () => {
    const one = withPose({}, "ready", { image: A });
    expect(withPose(one, "action", { image: B })).toEqual({ ready: { image: A }, action: { image: B } });
    expect(withPose(one, "ready", null)).toEqual({});
  });

  it("gives a Form with its own Neutral only its own poses, and one without borrows the default's", () => {
    const base = { attack: { image: A }, injured: { image: A } };
    expect(formCore({ attack: { image: B } }, C, base)).toEqual({ attack: { image: B } });
    expect(formCore({ attack: { image: B } }, "", base)).toEqual({ attack: { image: B }, injured: { image: A } });
    expect(formCore(undefined, NO_IMAGE, base)).toEqual(base);
  });

  it("dresses a character in a Form's core set", () => {
    const c = {
      id: "c1", name: "Elinor", description: "", personality: "", scenario: "", firstMessage: "", alternateGreetings: [],
      exampleDialogue: "", systemPrompt: "", postHistoryInstructions: "", creatorNotes: "", creator: "", characterVersion: "",
      tags: [], avatar: "", sourceData: {}, sprite: A, coreSprites: { attack: { image: A } },
      forms: [
        { id: "wolf", name: "Wolf", sprite: B, coreSprites: { dying: { image: B } } },
        { id: "cloak", name: "Cloak" },
      ],
    } satisfies Character;
    const wolf = withForm(c, "wolf");
    expect(coreSpriteLook(wolf, "attack").image).toBe(B); // Wolf's Neutral, not Elinor's attack
    expect(coreSpriteLook(wolf, "dying").image).toBe(B);
    expect(coreSpriteLook(withForm(c, "cloak"), "attack").image).toBe(A);
  });

  it("goes with a character to the stage as a side character", () => {
    const c = {
      id: "c2", name: "Tamsin", description: "", personality: "", scenario: "", firstMessage: "", alternateGreetings: [],
      exampleDialogue: "", systemPrompt: "", postHistoryInstructions: "", creatorNotes: "", creator: "", characterVersion: "",
      tags: [], avatar: "", sourceData: {}, sprite: A, coreSprites: { defend: { image: B } },
    } satisfies Character;
    const card = castCard({ characterId: "c2", activation: "keyword", keywords: [], priority: 0 }, c);
    expect(npcLooks(card, [c], []).coreSprites).toEqual({ defend: { image: B } });
  });

  it("tidies pose keywords and keeps them through a round trip", () => {
    const core = parseCoreSprites({ ready: { image: A, keywords: ["Ready", " Battle Stance ", 3, ""] } });
    expect(core).toEqual({ ready: { image: A, keywords: ["ready", "battlestance"] } });
    expect(parseCoreSprites(coreJson(core))).toEqual(core);
  });

  it("shows a pose with keywords in normal play, and keeps one without for mechanics", () => {
    const c = { id: "c1", name: "Lacy", sprite: A, sprites: [{ name: "happy", image: B }], coreSprites: { ready: { image: C, keywords: ["ready", "braced"], frame: frame2 }, attack: { image: B } } };
    expect(keywordPoses(c.coreSprites)).toEqual([{ name: "ready", also: ["braced"], image: C, frame: frame2, pose: "ready" }]);
    expect(spriteLookByMood(c, "braced")).toEqual({ image: C, frame: frame2 });
    expect(findSprite(c, "braced")?.pose).toBe("ready");
    expect(spriteLookByMood(c, "", "ready to fight")).toEqual({ image: C, frame: frame2 });
    expect(spriteLookByMood(c, "attack").image).toBe(A); // no keywords: Neutral
    expect(spriteLookByMood(c, "happy").image).toBe(B);
    expect(faceNames({ id: "c1", expressions: [], sprites: c.sprites, coreSprites: c.coreSprites })).toEqual(["happy", "ready"]);
    expect(hasSprites({ id: "c2", coreSprites: { ready: { image: C, keywords: ["ready"] } } })).toBe(true);
  });

  it("lets a mood sprite win over a pose with the same keyword", () => {
    const c = { id: "c1", sprite: A, sprites: [{ name: "ready", image: B }], coreSprites: { ready: { image: C, keywords: ["ready"] } } };
    expect(spriteLookByMood(c, "ready").image).toBe(B);
  });

  it("gives a Form's poses their keywords too", () => {
    const c = {
      id: "c1", name: "Elinor", description: "", personality: "", scenario: "", firstMessage: "", alternateGreetings: [],
      exampleDialogue: "", systemPrompt: "", postHistoryInstructions: "", creatorNotes: "", creator: "", characterVersion: "",
      tags: [], avatar: "", sourceData: {}, sprite: A, coreSprites: { defend: { image: A, keywords: ["guarded"] } },
      forms: [{ id: "cloak", name: "Cloak" }, { id: "wolf", name: "Wolf", sprite: B }],
    } satisfies Character;
    expect(spriteLookByMood(withForm(c, "cloak"), "guarded").image).toBe(A);
    expect(spriteLookByMood(withForm(c, "wolf"), "guarded").image).toBe(B); // stands alone: its own Neutral
  });
});
