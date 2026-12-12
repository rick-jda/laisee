import { isLocalUrl } from "./backends";
import { shortenAtSentence } from "./persona";
import type { ChatTurn, FetchLike } from "./types";

/**
 * Picture making through Draw Things' HTTP API server (Settings > API Server in
 * Draw Things, HTTP, port 7860 by default). It speaks the Automatic1111 web UI
 * API: POST /sdapi/v1/txt2img and /sdapi/v1/img2img with a JSON body, answered
 * with { images: [base64 PNG] }. Anything the request leaves out (model, size,
 * steps, sampler) comes from what is set in the Draw Things app, so the player
 * picks those there. There is no API key: the server only listens on this Mac.
 */

export const DEFAULT_IMAGE_URL = "http://127.0.0.1:7860";

/** Shown when a picture server address isn't on this computer: pictures stay local, like the models. */
export function imageUrlNotLocal(url: string): string {
  return `LAISEE can only reach picture servers on this computer (127.0.0.1 or localhost), not ${url}. Use an address like ${DEFAULT_IMAGE_URL}.`;
}

/** A saved picture server address, or the default when it's empty or not on this computer. */
export function readImageUrl(saved: string | null | undefined): string {
  const url = saved?.trim();
  return url && isLocalUrl(url) ? url : DEFAULT_IMAGE_URL;
}

/** Added to every prompt, so all of a character's pictures look like one set. App-wide, editable in Settings. */
export const DEFAULT_IMAGE_STYLE = "portrait, head and shoulders, looking at viewer, simple background, soft lighting, detailed face";

export const DEFAULT_NEGATIVE = "lowres, blurry, deformed, bad anatomy, extra fingers, watermark, text, signature, multiple people";

/** How much a variant may differ from the main portrait it starts from (0 keeps it, 1 ignores it). */
export const VARIANT_STRENGTH = 0.55;

/** The longest a "look" (the appearance tags of one character) may be. */
export const LOOK_LIMIT = 400;

/** One character's look for pictures: appearance tags and the seed that keeps their pictures alike. */
export interface ImageLook {
  prompt: string;
  seed: number;
  /** A place's variants as words for the picture prompt, by keyword ("greattree" → "great tree"), since keywords lose their spaces. */
  words?: Record<string, string>;
}

/** A random seed Draw Things accepts (a 32-bit unsigned number). */
export const randomSeed = () => Math.floor(Math.random() * 4_294_967_295);

/** Reads a stored look, falling back to an empty prompt and a new seed. */
export function parseLook(raw: string | null | undefined): ImageLook {
  try {
    const v = JSON.parse(raw ?? "") as Partial<ImageLook>;
    const words =
      v.words && typeof v.words === "object" ? Object.fromEntries(Object.entries(v.words).filter((e): e is [string, string] => typeof e[1] === "string")) : {};
    return {
      prompt: typeof v.prompt === "string" ? v.prompt : "",
      seed: Number.isInteger(v.seed) && (v.seed as number) >= 0 ? (v.seed as number) : randomSeed(),
      ...(Object.keys(words).length ? { words } : {}),
    };
  } catch {
    return { prompt: "", seed: randomSeed() };
  }
}

/** Settings key for a character's or persona's look. */
export const lookKey = (id: string) => `imageLook:${id}`;

/** Turns a keyword like "veryangry" or "slightly_happy" into words for the picture prompt. */
export function expressionWords(keyword: string): string {
  return keyword
    .replace(/[_-]+/g, " ")
    .replace(/^very(?=\w)/, "very ")
    .replace(/^slightly(?=\w)/, "slightly ")
    .replace(/^(a ?little|bit)(?=\w)/, "$1 ")
    .trim();
}

/**
 * The prompt for one picture: style, the character's look, then the expression.
 * The main portrait asks for a calm, neutral face, so variants have a plain
 * starting point.
 */
export function portraitPrompt(o: { style: string; look: string; name: string; expression?: string }): string {
  const face = o.expression?.trim() ? `${expressionWords(o.expression)} expression, ${expressionWords(o.expression)} face` : "neutral expression, calm face";
  const look = o.look.trim() || `a character named ${o.name}`;
  return [o.style.trim(), look, face].filter(Boolean).join(", ");
}

/** Added to every sprite: a full figure on a plain background, so it can stand in front of a scene. */
export const SPRITE_STYLE = "full body, standing, whole figure in frame, plain white background, simple background";

export const SPRITE_NEGATIVE = `${DEFAULT_NEGATIVE}, cropped, close-up, portrait, cut off feet, busy background, scenery`;

/**
 * The prompt for a sprite: the app-wide style without its portrait-only tags,
 * the sprite style, the character's look, then the expression.
 */
export function spritePrompt(o: { style: string; look: string; name: string; expression?: string }): string {
  const face = o.expression?.trim() ? `${expressionWords(o.expression)} expression, ${expressionWords(o.expression)} pose` : "neutral expression, relaxed pose";
  const look = o.look.trim() || `a character named ${o.name}`;
  return [withoutPortraitTags(o.style), SPRITE_STYLE, look, face].filter(Boolean).join(", ");
}

/** Added to every picture of a place, after the app-wide style with its portrait-only tags taken out. */
export const PLACE_STYLE = "scenery, wide shot, no people, detailed background, atmospheric lighting";

export const PLACE_NEGATIVE = "lowres, blurry, watermark, text, signature, people, person, character, portrait";

/** A place's variant may move further from its main image than an expression from a portrait: a landmark is new scenery. */
export const PLACE_VARIANT_STRENGTH = 0.7;

/** Tags of the app-wide style that only make sense for a portrait. */
const PORTRAIT_ONLY = /^(portrait|head and shoulders|looking at viewer|simple background|detailed face|close-?up|upper body|bust)$/i;

/** The app-wide style with its portrait-only tags taken out, so "anime style" carries over to places and sprites. */
function withoutPortraitTags(style: string): string {
  return style
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t && !PORTRAIT_ONLY.test(t))
    .join(", ");
}

/**
 * The prompt for a picture of a place: the app-wide style without its
 * portrait-only tags (so "anime style" carries over), the place's style, its
 * look, then the variant ("great tree") brought to the front of the view.
 */
export function placePrompt(o: { style: string; look: string; name: string; variant?: string }): string {
  const style = withoutPortraitTags(o.style);
  const look = o.look.trim() || o.name;
  const variant = o.variant?.trim() ? `${o.variant.trim()} in the foreground, ${o.variant.trim()}` : "";
  return [style, PLACE_STYLE, look, variant].filter(Boolean).join(", ");
}

export interface ImageRequest {
  prompt: string;
  negativePrompt?: string;
  seed: number;
  /** A starting picture (data: URL or bare base64); makes this an img2img request. */
  initImage?: string;
  /** How far to move from the starting picture, 0 to 1. */
  strength?: number;
}

/** The JSON body Draw Things expects. Only fields we choose are sent, so the app's own settings fill the rest. */
export function requestBody(r: ImageRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    prompt: r.prompt,
    negative_prompt: r.negativePrompt ?? DEFAULT_NEGATIVE,
    seed: r.seed,
    batch_size: 1,
    batch_count: 1,
  };
  if (r.initImage) {
    body.init_images = [stripDataUrl(r.initImage)];
    body.strength = r.strength ?? VARIANT_STRENGTH;
    // Automatic1111's name for the same thing, for servers that read that instead.
    body.denoising_strength = body.strength;
  }
  return body;
}

const stripDataUrl = (s: string) => s.replace(/^data:[^,]*,/, "");

const trimUrl = (url: string) => url.trim().replace(/\/+$/, "");

/** Turns a failed request into words a player can act on. */
function reachError(url: string, err: unknown): Error {
  const text = err instanceof Error ? err.message : String(err);
  if (/abort/i.test(text)) return new Error("Stopped.");
  if (/not allowed|scope|forbidden url/i.test(text))
    return new Error(imageUrlNotLocal(url));
  return new Error(
    `Couldn't reach Draw Things at ${url}. In Draw Things, open Settings, turn on API Server, choose HTTP, and check the port (usually 7860).`,
  );
}

export interface ImageServerInfo {
  /** The model the server says it is using, when it says. */
  model: string | null;
}

/**
 * Checks that a picture server answers. Draw Things answers GET / with its
 * current settings as JSON (including the model); Automatic1111 and Forge
 * answer /sdapi/v1/options.
 */
export async function testImageServer(fetch: FetchLike, baseUrl: string): Promise<ImageServerInfo> {
  const url = trimUrl(baseUrl);
  if (!/^https?:\/\//i.test(url)) throw new Error("The address should start with http://, like http://127.0.0.1:7860.");
  if (!isLocalUrl(url)) throw new Error(imageUrlNotLocal(url));
  let res: Response;
  try {
    res = await fetch(`${url}/`, { method: "GET" });
  } catch (err) {
    throw reachError(url, err);
  }
  const fromJson = async (r: Response): Promise<ImageServerInfo | null> => {
    if (!r.ok) return null;
    try {
      const v = (await r.json()) as Record<string, unknown>;
      if (!v || typeof v !== "object") return null;
      const model = v.model ?? v.sd_model_checkpoint;
      return { model: typeof model === "string" && model ? model : null };
    } catch {
      return null;
    }
  };
  const info = await fromJson(res);
  if (info) return info;
  try {
    const alt = await fromJson(await fetch(`${url}/sdapi/v1/options`, { method: "GET" }));
    if (alt) return alt;
  } catch {
    // Fall through to the message below.
  }
  throw new Error(`Something answered at ${url}, but not a picture API. In Draw Things, set API Server to HTTP (not gRPC).`);
}

/**
 * Makes one picture and returns it as a PNG data: URL. Drawing can take a
 * minute or more, so pass a signal to let the player stop waiting.
 */
export async function generateImage(fetch: FetchLike, baseUrl: string, r: ImageRequest, signal?: AbortSignal): Promise<string> {
  const url = trimUrl(baseUrl);
  const path = r.initImage ? "/sdapi/v1/img2img" : "/sdapi/v1/txt2img";
  let res: Response;
  try {
    res = await fetch(`${url}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody(r)),
      signal,
    });
  } catch (err) {
    throw reachError(url, err);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200).trim();
    throw new Error(`Draw Things couldn't make the picture (HTTP ${res.status})${detail ? `: ${detail}` : "."} Check that a model is loaded in Draw Things.`);
  }
  let images: unknown;
  try {
    images = ((await res.json()) as { images?: unknown }).images;
  } catch {
    throw new Error("Draw Things answered, but not with a picture.");
  }
  const first = Array.isArray(images) ? images.find((i): i is string => typeof i === "string" && i.length > 0) : undefined;
  if (!first) throw new Error("Draw Things answered without a picture. Check that a model is loaded in Draw Things.");
  return first.startsWith("data:") ? first : `data:image/png;base64,${first}`;
}

/** Asks the text model to pull a character's looks out of their card, as short picture tags. */
export function lookTurns(src: { name: string; description: string; personality?: string }, subject: "character" | "place" = "character"): ChatTurn[] {
  if (subject === "place") return placeLookTurns(src);
  const system = [
    "You write prompts for an image generator.",
    "From a roleplay character card, list only what the character visibly looks like: sex and apparent age, build, skin, hair (colour, length, style), eyes, face, distinctive marks, and usual clothing.",
    "Leave out personality, backstory, names, moods, poses, setting and anything not visible.",
    `Answer with one line of short comma-separated tags, at most ${LOOK_LIMIT} characters, like: young woman, slim, pale skin, long silver hair, green eyes, freckles, black leather coat.`,
    "No preamble, no heading, no quotes. If the card says nothing about looks, make sensible guesses that fit the card.",
  ].join(" ");
  const parts = [
    `Name: ${src.name}`,
    `Description:\n${src.description.trim().slice(0, 4000)}`,
    src.personality?.trim() ? `Personality:\n${src.personality.trim().slice(0, 1000)}` : "",
  ].filter(Boolean);
  return [
    { role: "system", content: system },
    { role: "user", content: parts.join("\n\n") },
  ];
}

/** Asks the text model to pull a place's looks out of its location card, as short picture tags. */
function placeLookTurns(src: { name: string; description: string }): ChatTurn[] {
  const system = [
    "You write prompts for an image generator.",
    "From a roleplay location card, list only what the place visibly looks like: the kind of place, landscape or architecture, plants, materials, colours, light, weather and time of day, and notable features.",
    "Leave out people, history, names, sounds, smells and anything not visible.",
    `Answer with one line of short comma-separated tags, at most ${LOOK_LIMIT} characters, like: ancient pine forest, mossy ground, tall dark trees, mist between trunks, shafts of morning light.`,
    "No preamble, no heading, no quotes. If the card says little about looks, make sensible guesses that fit the card.",
  ].join(" ");
  return [
    { role: "system", content: system },
    { role: "user", content: `Place: ${src.name}\n\nDescription:\n${src.description.trim().slice(0, 4000)}` },
  ];
}

/** Tidies the model's answer to lookTurns into one line of tags. */
export function cleanLook(text: string): string {
  let t = text.trim();
  t = t.replace(/^```\w*\s*|```$/g, "").trim();
  t = t.replace(/^(appearance|tags|prompt|look)\s*:\s*/i, "");
  t = t
    .split("\n")
    .map((l) => l.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter(Boolean)
    .join(", ");
  t = t.replace(/^["']|["']$/g, "").replace(/\s*,\s*/g, ", ").replace(/(, )+/g, ", ").replace(/[.\s,]+$/, "");
  return t.length > LOOK_LIMIT ? t.slice(0, t.lastIndexOf(",", LOOK_LIMIT) > 0 ? t.lastIndexOf(",", LOOK_LIMIT) : LOOK_LIMIT) : t;
}

/** Without a model, a rough look: the first sentence or two of the description. */
export function fallbackLook(description: string): string {
  return shortenAtSentence(description.replace(/\{\{\s*(char|user)\s*\}\}/gi, "").replace(/\s+/g, " "), 200);
}
