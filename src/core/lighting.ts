import type { Expression, Lighting, NarrativeCard } from "./cards/types";

export type { Lighting };

/**
 * Sprite lighting: a location's main image, and each of its variants, can say
 * how the light there falls on the characters standing in it, so a sprite
 * drawn in daylight doesn't glow in a dark cellar.
 *
 * Two settings, each from -100 to 100, where 0 does nothing:
 *
 * - Brightness: below 0 the sprite gets darker (-50 is a medium shade, -100 a
 *   deep one, never pure black); above 0 it gets brighter, its shadows lifted
 *   a little as if lit from the front.
 * - Warmth: below 0 the sprite takes on a cool blue light, above 0 a warm
 *   yellow-orange one.
 *
 * Both act on the sprite's own colours, never on the background, and leave
 * its see-through parts see-through. They combine, so "dark and warm" is
 * candlelight and "bright and cool" is snow at noon.
 *
 * Rather than laying a flat black, white or coloured sheet over the sprite
 * (which greys it out and makes it look foggy), each colour channel is scaled
 * the way a coloured light would. The app relights each sprite once on a
 * canvas and shows the result (see ui/relight).
 */

/** No change: sprites as drawn. */
export const NO_LIGHTING: Lighting = { brightness: 0, warmth: 0 };

/** A setting tidied to a whole number from -100 to 100 (anything else is 0). */
export function clampSetting(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.max(-100, Math.min(100, Math.round(n))) : 0;
}

export function tidyLighting(l: Partial<Lighting> | null | undefined): Lighting {
  return { brightness: clampSetting(l?.brightness), warmth: clampSetting(l?.warmth) };
}

export const isNeutral = (l: Lighting | null | undefined) => !l || (l.brightness === 0 && l.warmth === 0);

/** Lighting as stored (JSON), or null when there is none or it does nothing. */
export function parseLighting(raw: unknown): Lighting | null {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw || "null");
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== "object") return null;
  const l = tidyLighting(v as Partial<Lighting>);
  return isNeutral(l) ? null : l;
}

/** How dark -100 brightness gets: the sprite keeps this much of its light. */
const DARKEST = 0.3;
/** How much brighter +100 brightness makes the sprite. */
const BRIGHTEST = 0.45;
/** How far +100 brightness lifts the shadows, on a 0 to 1 scale. */
const LIFT = 0.1;
/** Each channel's gain under full warm (+100) and full cool (-100) light. */
const WARM = [1.18, 0.97, 0.66] as const;
const COOL = [0.7, 0.88, 1.2] as const;

/**
 * The colour matrix for a lighting: gain per red, green and blue channel, and
 * the lift added to each. Alpha is untouched. Null when it does nothing.
 */
export function lightingGains(l: Lighting | null | undefined): { gain: [number, number, number]; lift: number } | null {
  if (!l || isNeutral(l)) return null;
  const b = clampSetting(l.brightness) / 100;
  const w = clampSetting(l.warmth) / 100;
  const k = b < 0 ? 1 + (1 - DARKEST) * b : 1 + BRIGHTEST * b;
  const lift = b > 0 ? LIFT * b : 0;
  const tint = w >= 0 ? WARM : COOL;
  const a = Math.abs(w);
  const gain = [0, 1, 2].map((i) => round(k * (1 + (tint[i]! - 1) * a))) as [number, number, number];
  return { gain, lift: round(lift) };
}

/** The `values` of an feColorMatrix for a lighting, or null when it does nothing. */
export function lightingMatrix(l: Lighting | null | undefined): string | null {
  const g = lightingGains(l);
  if (!g) return null;
  const [r, gr, bl] = g.gain;
  const o = g.lift;
  return [`${r} 0 0 0 ${o}`, `0 ${gr} 0 0 ${o}`, `0 0 ${bl} 0 ${o}`, "0 0 0 1 0"].join(" ");
}

/**
 * The lighting for the picture a location shows: the variant's own when a
 * variant is in view and has its own, else the main image's. A variant starts
 * out following the main image (and keeps following later changes to it)
 * until its own sliders are moved; from then on it keeps its own.
 */
export function locationLighting(card: Pick<NarrativeCard, "light" | "expressions"> | null | undefined, variant: string): Lighting | null {
  if (!card) return null;
  if (!variant) return parseLighting(card.light);
  const v: Expression | undefined = card.expressions?.find((e) => e.name === variant);
  const own = parseOwnLighting(v?.light);
  if (own) return isNeutral(own) ? null : own;
  return parseLighting(card.light);
}

/**
 * A location variant's own lighting as stored, or null when it has none of its
 * own and so follows the main image's. Unlike parseLighting, "as drawn" (0, 0)
 * is kept: a variant set back to 0 by hand stays as drawn even under a lit
 * main image.
 */
export function parseOwnLighting(raw: unknown): Lighting | null {
  if (!raw || typeof raw !== "object") return null;
  return tidyLighting(raw as Partial<Lighting>);
}

/** A short description for a slider's readout: "-40%", "0%", "+25%". */
export const percent = (v: number) => `${v > 0 ? "+" : ""}${v}%`;

/** Words for a lighting, as a slider row's label: "Darker, warmer". */
export function describeLighting(l: Lighting | null | undefined): string {
  if (!l || isNeutral(l)) return "As drawn";
  const parts = [l.brightness < 0 ? "darker" : l.brightness > 0 ? "brighter" : "", l.warmth < 0 ? "cooler" : l.warmth > 0 ? "warmer" : ""].filter(Boolean);
  return parts.join(", ").replace(/^./, (c) => c.toUpperCase());
}

const round = (n: number) => Math.round(n * 1000) / 1000;
