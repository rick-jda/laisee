import { describe, expect, it } from "vitest";
import { NO_IMAGE, parseExpressions } from "./expressions";
import { AUTO_HEAD, autoFrame, autoHead, describeFrame, frameFor, frameJson, frameLayout, HEAD_MIN, headCrop, headPlacement, HORIZON, isCropped, isPlainFrame, isStagePlain, NO_FRAME, parseFrame, parseOwnFrame, shownHeight, tidyFrame, tidyHead, withMainFrame } from "./framing";
import { withForm } from "./forms";
import { personaSpriteLook, spriteFor, spriteLook } from "./sprites";
import type { Character, SpriteFrame } from "./cards/types";

const frame = (p: Partial<SpriteFrame>): SpriteFrame => tidyFrame({ ...NO_FRAME, ...p });

describe("sprite framing", () => {
  it("does nothing by default, and stores nothing for it", () => {
    expect(isPlainFrame(NO_FRAME)).toBe(true);
    expect(parseFrame(NO_FRAME)).toBeNull();
    expect(frameJson(NO_FRAME)).toBe("");
    expect(frameLayout(NO_FRAME)).toEqual({ height: 1, bottom: 0, shift: 0 });
  });

  it("tidies stored framing into range and reads it back", () => {
    const f = tidyFrame({ size: 99, distance: 0, x: -5, y: 2, crop: { top: 0.8, right: 0.1, bottom: 0.3, left: -1 } });
    expect(f).toEqual({ size: 4, distance: 1, x: -1.5, y: 0.9, crop: { top: 0.45, right: 0.1, bottom: 0.3, left: 0 } });
    expect(parseFrame(JSON.stringify(f))).toEqual(f);
    expect(parseFrame("not json")).toBeNull();
    expect(parseFrame("")).toBeNull();
    expect(tidyFrame({ size: Number.NaN })).toEqual(NO_FRAME);
  });

  it("always leaves some of the picture showing", () => {
    const f = tidyFrame({ crop: { top: 0.45, bottom: 0.45, left: 0.45, right: 0.45 } });
    expect(f.crop.top + f.crop.bottom).toBeLessThanOrEqual(0.9);
    expect(f.crop.left + f.crop.right).toBeLessThanOrEqual(0.9);
  });

  it("stands further back smaller, with the feet nearer the horizon", () => {
    const back = frameLayout(frame({ distance: 2 }));
    expect(back.height).toBe(0.5);
    expect(back.bottom).toBeCloseTo(HORIZON / 2, 2);
    // Far enough back, the feet reach toward the horizon but never pass it.
    expect(frameLayout(frame({ distance: 4 })).bottom).toBeLessThan(HORIZON);
    // Sideways shifts shrink with distance too.
    expect(frameLayout(frame({ distance: 2, x: 0.4 })).shift).toBeCloseTo(0.2, 3);
  });

  it("keeps two characters of the same size at the same distance the same height", () => {
    const a = frameLayout(frame({ size: 0.9, distance: 1.5 }));
    const b = frameLayout(frame({ size: 0.9, distance: 1.5, x: 0.3 }));
    expect(a.height).toBe(b.height);
    expect(a.bottom).toBe(b.bottom);
  });

  it("lifts or sinks the picture as a share of its own height", () => {
    // Half size: sinking by 10% of the picture is 5% of the frame.
    expect(frameLayout(frame({ size: 0.5, y: -0.1 })).bottom).toBeCloseTo(-0.05, 3);
  });

  it("reports how much of the stage the visible part covers", () => {
    expect(shownHeight(frame({ size: 1.2, crop: { top: 0, right: 0, bottom: 0.25, left: 0 } }))).toBeCloseTo(0.9, 3);
  });

  it("describes framing for the Sprites page", () => {
    expect(describeFrame(null)).toMatch(/Not framed/);
    expect(describeFrame(frame({ size: 0.85, distance: 1.5, crop: { top: 0.1, right: 0, bottom: 0, left: 0 } }))).toBe("Size 85% · 1.5× back · cropped");
  });

  it("lets a variant follow the main sprite's framing, or keep its own, even unframed", () => {
    const main = frame({ size: 0.8 });
    expect(frameFor({ spriteFrame: main }, { })).toEqual(main);
    expect(frameFor({ spriteFrame: main }, { frame: frame({ size: 1.1 }) })?.size).toBe(1.1);
    // Its own "as drawn" framing wins over the main sprite's, and stands unframed.
    expect(frameFor({ spriteFrame: main }, { frame: NO_FRAME })).toBeNull();
    expect(parseOwnFrame(NO_FRAME)).toEqual(NO_FRAME);
    expect(frameFor({}, {})).toBeNull();
  });

  it("keeps a variant's framing through storage", () => {
    const list = parseExpressions(JSON.stringify([{ name: "angry", image: "a", frame: { size: 0.7, distance: 1, x: 0, y: 0, crop: { top: 0, right: 0, bottom: 0, left: 0 } } }, { name: "sad", image: "b" }]));
    expect(list[0]!.frame?.size).toBe(0.7);
    expect("frame" in list[1]!).toBe(false);
  });

  it("gives the picture picked its framing", () => {
    const mira = {
      id: "mira",
      expressions: [],
      sprite: "body-main",
      spriteFrame: frame({ size: 0.9 }),
      sprites: [
        { name: "angry", image: "body-angry", frame: frame({ size: 0.6 }) },
        { name: "happy", image: "body-happy" },
      ],
    };
    expect(spriteLook(mira, "<laisee-face>angry</laisee-face>\nHey.").frame?.size).toBe(0.6);
    expect(spriteLook(mira, "<laisee-face>happy</laisee-face>\nHey.").frame?.size).toBe(0.9);
    expect(spriteLook(mira, "No tag.")).toEqual({ image: "body-main", frame: mira.spriteFrame });
    expect(spriteFor(mira, "No tag.")).toBe("body-main");
    expect(personaSpriteLook({ ...mira, id: "ash" }, "*grins*", "angry").frame?.size).toBe(0.6);
    expect(spriteLook({ id: "x", sprite: "", sprites: [] }, "")).toEqual({ image: "", frame: null });
  });

  it("frames a Form's own main sprite its own way, and borrowed default variants the default way", () => {
    const base = frame({ size: 0.9 });
    const own = frame({ size: 0.7, distance: 2 });
    const c = {
      id: "elinor",
      name: "Elinor",
      sprite: "body-main",
      spriteFrame: base,
      sprites: [{ name: "angry", image: "body-angry" }],
      forms: [
        { id: "wolf", name: "Werewolf", sprite: "wolf-main", spriteFrame: own, sprites: [{ name: "happy", image: "wolf-happy" }] },
        { id: "cloak", name: "Cloak", avatar: "cloak-face" },
      ],
    } as unknown as Character;
    const wolf = withForm(c, "wolf");
    expect(wolf.spriteFrame).toEqual(own);
    expect(spriteLook(wolf, "<laisee-face>happy</laisee-face>\nGrr.").frame).toEqual(own);
    // A mood the Werewolf has no sprite for shows its own main sprite, framed its own way.
    expect(spriteLook(wolf, "<laisee-face>angry</laisee-face>\nGrr.")).toEqual({ image: "wolf-main", frame: own });
    // A Form whose main sprite is No image still borrows the default card's angry sprite, which keeps its framing.
    const hidden = withForm({ ...c, forms: [{ id: "h", name: "Hidden", sprite: NO_IMAGE, spriteFrame: own }] } as unknown as Character, "h");
    expect(spriteLook(hidden, "<laisee-face>angry</laisee-face>\nGrr.")).toEqual({ image: "body-angry", frame: base });
    // A Form with no sprite of its own shows the card's, framed as the card frames it.
    expect(withForm(c, "cloak").spriteFrame).toEqual(base);
    expect(withMainFrame(undefined, base)).toBeUndefined();
  });
});

describe("auto framing", () => {
  it("puts every whole figure's head at the same height, feet on the floor, centred", () => {
    // Drawn small with empty space below and to the right.
    const small = autoFrame({ left: 0.2, right: 0.6, top: 0.3, bottom: 0.8 }, 0.5);
    const big = autoFrame({ left: 0.1, right: 0.9, top: 0.02, bottom: 0.99 * 0.97 }, 0.5);
    for (const f of [small, big]) {
      const at = frameLayout(f);
      expect(f.distance).toBe(1);
      expect(isCropped(f)).toBe(false);
      // The figure's top sits at AUTO_HEAD.
      expect(at.bottom + at.height).toBeGreaterThan(0);
    }
    const s = frameLayout(small);
    // Feet (80% down the picture) on the floor.
    expect(s.bottom + 0.2 * s.height).toBeCloseTo(0, 2);
    // Head (30% down) at AUTO_HEAD.
    expect(s.bottom + 0.7 * s.height).toBeCloseTo(AUTO_HEAD, 2);
    // Its middle (40% across) moved to the centre: shifted right by 0.1 picture widths.
    expect(s.shift).toBeCloseTo(0.1 * s.height * 0.5, 2);
  });

  it("lets a figure cut off at the bottom of its picture carry on below the floor", () => {
    const f = autoFrame({ left: 0, right: 1, top: 0.1, bottom: 1 }, 0.7);
    const at = frameLayout(f);
    expect(f.y).toBe(0);
    expect(at.bottom + 0.9 * at.height).toBeCloseTo(AUTO_HEAD, 2);
  });
});

describe("head icon crop", () => {
  it("defaults to the top third of the picture, centred", () => {
    expect(headCrop(null)).toEqual({ size: 0.333, y: 0, x: 0.5 });
  });

  it("defaults to the top third of what the crop leaves", () => {
    const f = tidyFrame({ crop: { top: 0.1, bottom: 0.3, left: 0.2, right: 0 } });
    expect(headCrop(f)).toEqual({ size: 0.2, y: 0.1, x: 0.6 });
  });

  it("uses a set head and keeps it in range", () => {
    expect(headCrop(tidyFrame({ head: { x: 0.4, y: 0.05, size: 0.25 } }))).toEqual({ x: 0.4, y: 0.05, size: 0.25 });
    expect(tidyHead({ x: 2, y: 0.9, size: 0.5 })).toEqual({ x: 1, y: 0.5, size: 0.5 });
    expect(tidyHead({ size: 0 }).size).toBe(HEAD_MIN);
  });

  it("a frame with only a head is kept but stands unframed on the stage", () => {
    const f = { ...NO_FRAME, head: { x: 0.5, y: 0.1, size: 0.3 } };
    expect(isPlainFrame(f)).toBe(false);
    expect(isStagePlain(f)).toBe(true);
    expect(parseFrame(JSON.stringify(f))?.head).toEqual({ x: 0.5, y: 0.1, size: 0.3 });
    expect(JSON.parse(frameJson(f)).head).toEqual({ x: 0.5, y: 0.1, size: 0.3 });
    expect(describeFrame(f)).toContain("head icon set");
  });

  it("variants keep the main sprite's head unless they have their own", () => {
    const main = { spriteFrame: { ...NO_FRAME, size: 0.8, head: { x: 0.5, y: 0.1, size: 0.3 } } };
    expect(frameFor(main, {})?.head).toEqual({ x: 0.5, y: 0.1, size: 0.3 });
    expect(frameFor(main, { frame: { ...NO_FRAME, size: 0.9 } })?.head).toEqual({ x: 0.5, y: 0.1, size: 0.3 });
    expect(frameFor(main, { frame: { ...NO_FRAME, head: { x: 0.3, y: 0, size: 0.2 } } })?.head).toEqual({ x: 0.3, y: 0, size: 0.2 });
    // A variant standing unframed on purpose still stands unframed, with the main head.
    const plain = frameFor(main, { frame: NO_FRAME });
    expect(plain && isStagePlain(plain)).toBe(true);
    expect(plain?.head).toEqual({ x: 0.5, y: 0.1, size: 0.3 });
  });

  it("auto head takes the top third of the figure", () => {
    const h = autoHead({ left: 0.3, right: 0.7, top: 0.1, bottom: 1 });
    expect(h.size).toBeCloseTo(0.3, 3);
    expect(h.x).toBeCloseTo(0.5, 3);
    expect(h.y).toBeCloseTo(0.082, 3);
  });

  it("places the picture so the square fills the icon", () => {
    expect(headPlacement({ x: 0.5, y: 0.1, size: 0.25 })).toEqual({ height: 4, top: -0.4, shift: -0.5 });
  });
});
