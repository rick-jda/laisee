import type { HeadCrop, SpriteFrame } from "./cards/types";

export type { HeadCrop, SpriteFrame };

/**
 * Sprite framing: how one sprite picture stands on the Visual Novel stage,
 * set on its framing preview (a black stage with white composition lines).
 *
 * Every sprite stands in a slot as tall as the stage allows (the "frame
 * height"), feet on the floor at the bottom. Without framing a picture is
 * simply fitted into its slot, so a character drawn small on a big canvas
 * looks small, and one drawn on a tall canvas looks tall, whatever their real
 * heights. Framing fixes that, per picture:
 *
 * - Size: how tall the whole picture stands, as a share of the frame height.
 *   1 is what an unframed tall picture does: it fills the frame.
 * - Distance: how far back from the camera the character stands. 1 is the
 *   front of the stage; 2 is twice as far, so they look half as big and their
 *   feet rise toward the horizon, the way a real camera sees it. Two
 *   characters of the same size at the same distance always stand the same
 *   height, so the cast stays in proportion.
 * - Position: a sideways shift (in frame heights, shrinking with distance),
 *   and a lift of the picture's bottom edge (as a share of the picture), so
 *   empty space under the feet can be sunk below the floor.
 * - Crop: how much of each edge of the picture is cut off, to trim a plain
 *   background or zoom in to a bust shot.
 *
 * - Head: the square cut from the picture for the speaker head icon in the
 *   text box (see headCrop). It changes nothing on the stage.
 *
 * A sprite variant with no framing of its own follows the main sprite's, the
 * way a location variant follows the main image's lighting.
 */

/** Where the horizon sits, as a share of the frame height above the floor (the upper third line). */
export const HORIZON = 2 / 3;

export const SIZE_MIN = 0.2;
export const SIZE_MAX = 4;
export const DISTANCE_MIN = 1;
export const DISTANCE_MAX = 4;
/** Most of the picture one edge may cut away. */
export const CROP_MAX = 0.45;
/** How far a sprite may be shifted sideways, in frame heights. */
export const SHIFT_MAX = 1.5;
/** How far the picture's bottom edge may be lifted or sunk, as a share of the picture. */
export const LIFT_MAX = 0.9;

/** Framing that changes nothing about a tall picture: full height, at the front, centred, uncut. */
export const NO_FRAME: SpriteFrame = { size: 1, distance: 1, x: 0, y: 0, crop: { top: 0, right: 0, bottom: 0, left: 0 } };

const num = (v: unknown, fallback: number) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
/** Kept to 3 decimals, so stored framing stays short and compares cleanly. */
const round = (n: number) => Math.round(n * 1000) / 1000 || 0;

/** A frame tidied into range; anything missing or unreadable takes its NO_FRAME value. */
export function tidyFrame(f: Partial<SpriteFrame> | null | undefined): SpriteFrame {
  const c = (f?.crop ?? {}) as Partial<SpriteFrame["crop"]>;
  let top = clamp(num(c.top, 0), 0, CROP_MAX);
  let bottom = clamp(num(c.bottom, 0), 0, CROP_MAX);
  let left = clamp(num(c.left, 0), 0, CROP_MAX);
  let right = clamp(num(c.right, 0), 0, CROP_MAX);
  // Always leave some of the picture showing.
  if (top + bottom > 0.9) bottom = 0.9 - top;
  if (left + right > 0.9) right = 0.9 - left;
  [top, bottom, left, right] = [top, bottom, left, right].map(round) as [number, number, number, number];
  return {
    size: round(clamp(num(f?.size, 1), SIZE_MIN, SIZE_MAX)),
    distance: round(clamp(num(f?.distance, 1), DISTANCE_MIN, DISTANCE_MAX)),
    x: round(clamp(num(f?.x, 0), -SHIFT_MAX, SHIFT_MAX)),
    y: round(clamp(num(f?.y, 0), -LIFT_MAX, LIFT_MAX)),
    crop: { top, right, bottom, left },
    ...(f?.head ? { head: tidyHead(f.head) } : {}),
  };
}

export const isCropped = (f: SpriteFrame) => f.crop.top > 0 || f.crop.right > 0 || f.crop.bottom > 0 || f.crop.left > 0;

/** True when the framing changes nothing on the stage, so the picture can stand unframed there (its head icon aside). */
export function isStagePlain(f: SpriteFrame | null | undefined): boolean {
  if (!f) return true;
  const t = tidyFrame(f);
  return t.size === 1 && t.distance === 1 && t.x === 0 && t.y === 0 && !isCropped(t);
}

/** True when the framing changes nothing at all: unframed on the stage, and no head icon set. */
export function isPlainFrame(f: SpriteFrame | null | undefined): boolean {
  return isStagePlain(f) && !f?.head;
}

/** Framing as stored (JSON or an object), or null when there is none or it changes nothing. */
export function parseFrame(raw: unknown): SpriteFrame | null {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw || "null");
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return isPlainFrame(v as SpriteFrame) ? null : tidyFrame(v as Partial<SpriteFrame>);
}

/**
 * A sprite variant's own framing as stored, kept even when it changes nothing
 * (so a variant can stand unframed while the main sprite is framed), or null
 * when it has none and follows the main sprite's.
 */
export function parseOwnFrame(raw: unknown): SpriteFrame | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return tidyFrame(raw as Partial<SpriteFrame>);
}

/** The column value for a frame: empty when there's none. */
export const frameJson = (f: SpriteFrame | null | undefined) => {
  const p = parseFrame(f);
  return p ? JSON.stringify(p) : "";
};

/**
 * Where a framed picture stands, in frame heights from the bottom centre of
 * its slot: how tall the whole picture is, how high its bottom edge sits above
 * the floor, and how far its centre is shifted sideways.
 */
export function frameLayout(f: SpriteFrame): { height: number; bottom: number; shift: number } {
  const t = tidyFrame(f);
  const height = t.size / t.distance;
  // Standing further back, the feet rise toward the horizon: at distance d a point on
  // the floor shows at HORIZON × (1 − 1/d) above it, and sideways shifts shrink the same way.
  const floor = HORIZON * (1 - 1 / t.distance);
  return { height: round(height), bottom: round(floor + t.y * height), shift: round(t.x / t.distance) };
}

/** The share of the frame height the visible (uncropped) part of a picture covers, for a short readout. */
export function shownHeight(f: SpriteFrame): number {
  const t = tidyFrame(f);
  return round(frameLayout(t).height * (1 - t.crop.top - t.crop.bottom));
}

/** "Size 85% · 1.5× back · cropped", for the Sprites page. */
export function describeFrame(f: SpriteFrame | null | undefined): string {
  if (!f || isPlainFrame(f)) return "Not framed: fitted to the stage";
  const t = tidyFrame(f);
  if (isStagePlain(t)) return "Not framed: fitted to the stage · head icon set";
  const parts = [`Size ${Math.round(t.size * 100)}%`];
  if (t.distance !== 1) parts.push(`${t.distance.toFixed(1).replace(/\.0$/, "")}× back`);
  if (t.x !== 0 || t.y !== 0) parts.push("moved");
  if (isCropped(t)) parts.push("cropped");
  if (t.head) parts.push("head icon set");
  return parts.join(" · ");
}

/**
 * The framing a picture of an owner stands with: a variant's own, else the
 * main sprite's. `image` is the picture being shown; the main sprite's frame
 * goes with the main sprite, and each variant's with that variant.
 */
export function frameFor(owner: { spriteFrame?: SpriteFrame } | null | undefined, variant: { frame?: SpriteFrame } | null | undefined): SpriteFrame | null {
  if (!owner) return null;
  const own = parseOwnFrame(variant?.frame);
  const main = parseFrame(owner.spriteFrame);
  if (own) {
    // A variant framed its own way keeps the main sprite's head icon unless it has one of its own:
    // the head is set once per character, and variants are drawn the same way.
    const head = own.head ?? main?.head;
    const withHead = head ? { ...own, head } : own;
    return isPlainFrame(withHead) ? null : withHead;
  }
  return main;
}

// ---------------------------------------------------------------------------
// Speaker head icon
// ---------------------------------------------------------------------------

/** Smallest and largest head square, as a share of the picture's height. */
export const HEAD_MIN = 0.06;
export const HEAD_MAX = 1;
/** The default head square: the top third of what the stage shows of the picture. */
export const HEAD_SHARE = 1 / 3;

/** A head square tidied into range: its side within HEAD_MIN..HEAD_MAX, its top and middle on the picture. */
export function tidyHead(h: Partial<HeadCrop> | null | undefined): HeadCrop {
  const size = round(clamp(num(h?.size, HEAD_SHARE), HEAD_MIN, HEAD_MAX));
  return {
    size,
    y: round(clamp(num(h?.y, 0), 0, Math.max(0, 1 - size))),
    x: round(clamp(num(h?.x, 0.5), 0, 1)),
  };
}

/**
 * The square the head icon is cut from, for a picture standing with this
 * framing: its own head when set, else the top third of what the stage shows
 * (the picture less its crop), centred. A fixed top third can miss the face on
 * sitting or zoomed-out art, which is what setting the head is for.
 */
export function headCrop(frame: SpriteFrame | null | undefined): HeadCrop {
  if (frame?.head) return tidyHead(frame.head);
  const c = frame ? tidyFrame(frame).crop : NO_FRAME.crop;
  const tall = 1 - c.top - c.bottom;
  return tidyHead({ size: tall * HEAD_SHARE, y: c.top, x: c.left + (1 - c.left - c.right) / 2 });
}

/**
 * Auto head: the top third of the figure, found by its see-through
 * surroundings (see autoFrame), centred on it: a bust of head and shoulders.
 * A little room is left above the hair.
 */
export function autoHead(box: FigureBox): HeadCrop {
  const top = clamp(box.top, 0, 0.95);
  const bottom = clamp(box.bottom, top + 0.05, 1);
  const size = (bottom - top) * HEAD_SHARE;
  return tidyHead({ size, y: top - size * 0.06, x: (clamp(box.left, 0, 1) + clamp(box.right, 0, 1)) / 2 });
}

/**
 * Where the picture sits in a square icon, as CSS lengths: its height as a
 * share of the icon, its top edge and the shift that brings the square's
 * middle to the icon's middle (a share of the picture's own width).
 */
export function headPlacement(h: HeadCrop): { height: number; top: number; shift: number } {
  const t = tidyHead(h);
  return { height: round(1 / t.size), top: round(-t.y / t.size), shift: round(-t.x) };
}

/**
 * Pictures whose framing should follow another main sprite than the list they
 * end up in: a Form that has its own main sprite still shows the default
 * card's variants it has none of, and those keep following the default main
 * sprite's framing, not the Form's.
 */
export function withMainFrame<E extends { frame?: SpriteFrame }>(list: E[] | undefined, frame: SpriteFrame | null | undefined): E[] | undefined {
  const f = parseFrame(frame);
  if (!list || !f) return list;
  return list.map((e) => (parseOwnFrame(e.frame) ? e : { ...e, frame: f }));
}

/**
 * Where the figure is inside its picture: the see-through margins trimmed
 * away, as shares of the picture's width (left, right) and height (top,
 * bottom), measured from the top-left corner.
 */
export interface FigureBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Where Auto puts the top of every figure's head, as a share of the frame height. */
export const AUTO_HEAD = 0.9;
/** A figure whose bottom is this close to the picture's edge is cut off there (drawn from the thighs up, say). */
const CUT_OFF = 0.98;

/**
 * Auto framing: the figure centred, its head at AUTO_HEAD, at the front of the
 * stage, uncropped. A whole figure stands with its feet on the floor; one cut
 * off at the bottom of its picture carries on below the floor. Every sprite
 * framed this way stands the same height, so the cast comes out in
 * proportion. `aspect` is the picture's width over its height.
 */
export function autoFrame(box: FigureBox, aspect: number): SpriteFrame {
  const top = clamp(box.top, 0, 0.95);
  const cut = box.bottom >= CUT_OFF;
  const bottom = cut ? 1 : clamp(box.bottom, top + 0.05, 1);
  const size = clamp(AUTO_HEAD / (bottom - top), SIZE_MIN, SIZE_MAX);
  // The empty space under the feet sinks below the floor.
  const y = cut ? 0 : -(1 - bottom);
  // The figure's middle moved to the middle of its place, in frame heights.
  const middle = (clamp(box.left, 0, 1) + clamp(box.right, 0, 1)) / 2;
  const x = -(middle - 0.5) * size * (aspect > 0 ? aspect : 0.5);
  return tidyFrame({ size, distance: 1, x, y, crop: NO_FRAME.crop });
}
