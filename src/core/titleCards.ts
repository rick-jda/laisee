/**
 * Location title cards: when the story travels in the Visual Novel or RPG view,
 * a card announcing the new place shows while the sprites are away, before or
 * after the travel reply (an app-wide setting). Each location card can add its
 * description in small print, and pick its own style.
 */

/** When the title card shows during a move, or not at all. */
export type TitleCardsWhen = "off" | "before" | "after";
export const TITLE_CARD_WHEN: TitleCardsWhen[] = ["before", "after", "off"];
export function readTitleCardsWhen(raw: string | null | undefined): TitleCardsWhen {
  return raw === "off" || raw === "after" ? raw : "before";
}

/** How a title card looks. */
export type TitleStyle = "modern" | "fantasy" | "cinematic";
export const TITLE_STYLES: TitleStyle[] = ["modern", "fantasy", "cinematic"];
export const TITLE_STYLE_INFO: Record<TitleStyle, { label: string; hint: string }> = {
  modern: { label: "Minimal modern", hint: "Thin, widely spaced capitals with a fine rule under them." },
  fantasy: { label: "Old fantasy", hint: "Carved capitals between ornaments, on a soft parchment glow." },
  cinematic: { label: "Cinematic", hint: "Letterbox bars, with the name in quiet capitals at the lower left." },
};
export function readTitleStyle(raw: unknown): TitleStyle {
  return raw === "fantasy" || raw === "cinematic" ? raw : "modern";
}

/** A location card's own title card choices. */
export interface LocationTitleCard {
  /** Show the location's description in small print under its name (off by default). */
  description?: boolean;
  /** This location's own style; none follows the app-wide style. */
  style?: TitleStyle;
}

/** A stored title card setting, or undefined when it says nothing (the defaults). */
export function parseTitleCard(raw: unknown): LocationTitleCard | undefined {
  let v: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return undefined;
    try {
      v = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const out: LocationTitleCard = {};
  if (o.description === true) out.description = true;
  if (o.style === "modern" || o.style === "fantasy" || o.style === "cinematic") out.style = o.style;
  return Object.keys(out).length ? out : undefined;
}

/** How a title card setting is stored: empty for the defaults. */
export function titleCardJson(t: LocationTitleCard | undefined): string {
  const p = parseTitleCard(t);
  return p ? JSON.stringify(p) : "";
}

/** The most of a location's description a title card shows, in characters. */
export const TITLE_DESCRIPTION_MAX = 260;

/**
 * The description a title card shows: the start of the location's text, as
 * whole sentences where it can, cut short with an ellipsis when it runs long.
 * Only its first paragraph is used, since later ones tend to be notes for the model.
 */
export function titleDescription(text: string, max = TITLE_DESCRIPTION_MAX): string {
  const para = text.trim().split(/\n\s*\n/)[0]!.replace(/\s+/g, " ").trim();
  if (para.length <= max) return para;
  const head = para.slice(0, max);
  // End on the last full sentence that fits, if a fair amount does.
  const stop = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  if (stop >= max * 0.4) return head.slice(0, stop + 1);
  const space = head.lastIndexOf(" ");
  return `${head.slice(0, space > max * 0.6 ? space : max).replace(/[\s,;:–—-]+$/, "")}…`;
}

/**
 * How long each step of a move takes on the stage, in ms. The picture fades in
 * slowly and then keeps drifting (the Ken Burns pan) for as long as it shows.
 */
export const TRAVEL_MS = {
  /** The sprites and the old picture fading away. */
  out: 700,
  /** The title card fading in, staying, and fading out. */
  titleIn: 700,
  titleHold: 2200,
  titleOut: 700,
  /** The new picture fading in. */
  pictureIn: 2200,
  /** The sprites coming back. */
  back: 900,
} as const;
/** The same steps with the system's Reduce motion on: no drifting, quick changes, the title card still read. */
export const TRAVEL_MS_REDUCED = { out: 0, titleIn: 0, titleHold: 2000, titleOut: 0, pictureIn: 0, back: 0 } as const;
