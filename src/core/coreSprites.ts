import type { CoreSprite, CoreSprites, Expression, SpriteFrame } from "./cards/types";
import { cleanAlso, NO_IMAGE } from "./expressions";
import { frameFor, parseOwnFrame } from "./framing";

/**
 * Core Sprites: a fixed set of essential poses, next to the free-named sprite
 * variants that show moods. The main sprite is the Neutral pose; the others
 * are below. Because the set is fixed, the engine can call on a pose by name
 * (an attack shows Attack, a hit shows Injured) rather than through a mood.
 *
 * A pose with no picture shows Neutral. A Form has its own set: a Form with a
 * main (Neutral) sprite of its own stands alone, so its missing poses show
 * that; a Form without one borrows the default form's poses, like its moods
 * (see formLooks in core/forms).
 */
export const CORE_POSES = ["ready", "action", "attack", "defend", "injured", "defeated", "dying"] as const;
export type CorePose = (typeof CORE_POSES)[number];
/** Every core sprite, Neutral (the main sprite) first. */
export type CoreSpriteName = "neutral" | CorePose;

export const CORE_POSE_INFO: Record<CoreSpriteName, { label: string; hint: string }> = {
  neutral: { label: "Neutral", hint: "The everyday pose, shown when nothing else is picked." },
  ready: { label: "Ready", hint: "Preparing to fight or act." },
  action: { label: "Action", hint: "In the middle of a movement." },
  attack: { label: "Attack", hint: "An explicit attacking pose." },
  defend: { label: "Defend", hint: "Guarding or bracing." },
  injured: { label: "Injured", hint: "Hurt, hit or reeling." },
  defeated: { label: "Defeated", hint: "Beaten, kneeling or fallen." },
  dying: { label: "Dying", hint: "Near the end." },
};

export const isCorePose = (v: unknown): v is CorePose => typeof v === "string" && (CORE_POSES as readonly string[]).includes(v);

/** True for a real picture: not empty and not "No image". */
const isPicture = (image: string | undefined): image is string => !!image && image !== NO_IMAGE;

/** Reads stored core sprites (a JSON string or an object), keeping only known poses with a picture. */
export function parseCoreSprites(v: unknown): CoreSprites {
  let o: unknown = v;
  if (typeof v === "string") {
    try {
      o = JSON.parse(v || "{}");
    } catch {
      return {};
    }
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return {};
  const out: CoreSprites = {};
  for (const pose of CORE_POSES) {
    const e = (o as Record<string, unknown>)[pose];
    if (!e || typeof e !== "object") continue;
    const image = (e as { image?: unknown }).image;
    if (typeof image !== "string" || !isPicture(image)) continue;
    const frame = parseOwnFrame((e as { frame?: unknown }).frame);
    const raw = (e as { keywords?: unknown }).keywords;
    const keywords = Array.isArray(raw) ? cleanAlso(raw.filter((k): k is string => typeof k === "string")) : [];
    out[pose] = { image, ...(frame ? { frame } : {}), ...(keywords.length ? { keywords } : {}) };
  }
  return out;
}

/** True when any pose has a picture. */
export const hasCoreSprites = (c: CoreSprites | undefined) => !!c && CORE_POSES.some((p) => isPicture(c[p]?.image));

/** The core sprites column as stored: empty when there are none. */
export function coreJson(c: CoreSprites | undefined): string {
  const clean = parseCoreSprites(c);
  return hasCoreSprites(clean) ? JSON.stringify(clean) : "";
}

/** As an optional field: left out when there are none, so older objects compare the same. */
export function coreField(c: CoreSprites | undefined): { coreSprites?: CoreSprites } {
  const clean = parseCoreSprites(c);
  return hasCoreSprites(clean) ? { coreSprites: clean } : {};
}

/**
 * A Form's core sprites. With a main sprite of its own, only its own poses
 * (the rest show that main sprite); without one, its own over the default form's.
 */
export function formCore(own: CoreSprites | undefined, ownMain: string | undefined, base: CoreSprites | undefined): CoreSprites {
  const mine = parseCoreSprites(own);
  return isPicture(ownMain) ? mine : { ...parseCoreSprites(base), ...mine };
}

type HasCore = { sprite?: string; spriteFrame?: SpriteFrame; coreSprites?: CoreSprites };

/**
 * The picture and framing a pose shows: the pose's own, else Neutral (the main
 * sprite). A pose without its own framing stands like Neutral, as variants do.
 */
export function coreSpriteLook(owner: HasCore | null | undefined, pose: CoreSpriteName): { image: string; frame: SpriteFrame | null; fallback: boolean } {
  if (!owner) return { image: "", frame: null, fallback: true };
  const own = pose === "neutral" ? undefined : parseCoreSprites(owner.coreSprites)[pose];
  if (own) return { image: own.image, frame: frameFor(owner, own), fallback: false };
  const image = isPicture(owner.sprite) ? owner.sprite : "";
  return { image, frame: image ? frameFor(owner, null) : null, fallback: pose !== "neutral" };
}

/**
 * The poses that have keywords, as sprite variants the mood engine can pick
 * (see core/sprites): the first keyword as the name, the rest as "also
 * matches" words. A pose without keywords is left out, so it only shows when
 * a game mechanic calls for it.
 */
export function keywordPoses(c: CoreSprites | undefined): Expression[] {
  const core = parseCoreSprites(c);
  return CORE_POSES.flatMap((pose) => {
    const p = core[pose];
    const [name, ...also] = p?.keywords ?? [];
    if (!p || !name) return [];
    return [{ name, image: p.image, ...(also.length ? { also } : {}), ...(p.frame ? { frame: p.frame } : {}), pose }];
  });
}

/** Sets (or, with an empty picture, clears) one pose, keeping the rest. */
export function withPose(c: CoreSprites | undefined, pose: CorePose, sprite: CoreSprite | null): CoreSprites {
  const next = { ...parseCoreSprites(c) };
  if (sprite && isPicture(sprite.image)) next[pose] = sprite;
  else delete next[pose];
  return next;
}
