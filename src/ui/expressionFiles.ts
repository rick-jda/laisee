import { bytesToDataUrl } from "../core/cards/png";
import type { Expression } from "../core/cards/types";
import { imageType, isZip, readZip } from "../core/cards/zip";
import { expressionKeyword, expressionNameFromFile, MAX_EXPRESSIONS } from "../core/expressions";

/** Longest side of a stored expression image, in pixels. Portraits show at 96 px at most. */
const MAX_SIDE = 512;
/** Longest side of a stored location picture: the Scene pane shows it about 270 px wide, twice that on a Retina screen. */
export const PLACE_SIDE = 1024;
/** Longest side of a stored sprite: a full-body picture stands up to the whole height of the Visual Novel stage. */
export const SPRITE_SIDE = 1400;
const MAX_BYTES = 8 * 1024 * 1024;

export interface AddResult {
  next: Expression[];
  /** Keywords whose image was replaced because a file had the same name. */
  replaced: string[];
  added: number;
  problems: string[];
}

/**
 * Adds image files (or zips of them) to a character's expressions. Each file's
 * name becomes its keyword; a file whose keyword already exists replaces that
 * expression's image.
 */
export async function addImageFiles(list: Expression[], files: File[], characterName: string, maxSide = MAX_SIDE): Promise<AddResult> {
  const next = [...list];
  const replaced: string[] = [];
  const problems: string[] = [];
  let added = 0;
  let full = 0;
  const tooBig: string[] = [];
  const images = await expandZips(files);
  if (!images.length) return { next, replaced, added, problems: ["No PNG, JPEG, WebP or GIF images found there."] };
  for (const file of images) {
    if (file.size > MAX_BYTES) {
      tooBig.push(file.name);
      continue;
    }
    const name = expressionNameFromFile(file.name, characterName);
    const same = name ? next.findIndex((e) => expressionKeyword(e.name) === name) : -1;
    if (same < 0 && next.length >= MAX_EXPRESSIONS) {
      full++;
      continue;
    }
    const image = await shrink(file, maxSide);
    if (same >= 0) {
      next[same] = { ...next[same]!, image };
      replaced.push(name);
    } else {
      next.push({ name, image });
      added++;
    }
  }
  if (tooBig.length) problems.push(`Skipped ${tooBig.join(", ")}: over 8 MB.`);
  if (full) problems.push(`There can be up to ${MAX_EXPRESSIONS} pictures besides the main one, so ${full} ${full === 1 ? "image was" : "images were"} left out.`);
  return { next, replaced, added, problems };
}

/** One image file as a stored image, for replacing a single expression's picture. */
export async function imageFromFile(file: File, maxSide = MAX_SIDE): Promise<string> {
  if (!imageType(file.name) && !file.type.startsWith("image/")) throw new Error(`${file.name} isn't a PNG, JPEG, WebP or GIF image.`);
  if (file.size > MAX_BYTES) throw new Error(`${file.name} is over 8 MB.`);
  return shrink(file, maxSide);
}

/**
 * One image file as a main portrait. Kept at full size, as the character and
 * persona editors keep it, because card export writes it out as the card's picture.
 */
export async function portraitFromFile(file: File): Promise<string> {
  const type = file.type || imageType(file.name);
  if (!/^image\/(png|jpeg|webp)$/.test(type)) throw new Error(`${file.name} isn't a PNG, JPEG or WebP image.`);
  if (file.size > MAX_BYTES) throw new Error(`${file.name} is over 8 MB. Pick a smaller one.`);
  return bytesToDataUrl(new Uint8Array(await file.arrayBuffer()), type);
}

/**
 * Swaps any zip for the images inside it, named after their files. Mac zips'
 * hidden __MACOSX copies are left out.
 */
async function expandZips(files: File[]): Promise<File[]> {
  const out: File[] = [];
  for (const file of files) {
    const looksZip = /\.zip$/i.test(file.name) || file.type === "application/zip";
    if (!looksZip) {
      if (imageType(file.name) || file.type.startsWith("image/")) out.push(file);
      continue;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isZip(bytes)) throw new Error(`${file.name} isn't a zip file.`);
    for (const entry of readZip(bytes)) {
      const base = entry.name.split("/").pop() ?? "";
      const type = imageType(base);
      if (!type || base.startsWith(".") || entry.name.startsWith("__MACOSX/")) continue;
      out.push(new File([(await entry.read()) as BlobPart], base, { type }));
    }
  }
  return out;
}

/** Scales an image down to maxSide so the library stays small. Falls back to the file as-is. */
async function shrink(file: File, maxSide: number): Promise<string> {
  const original = () => file.arrayBuffer().then((b) => bytesToDataUrl(new Uint8Array(b), file.type || imageType(file.name) || "image/png"));
  if (file.type === "image/gif") return original();
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale === 1) {
      bitmap.close();
      return original();
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    // WebP keeps transparency and stays small; browsers without it fall back to PNG.
    return canvas.toDataURL("image/webp", 0.9);
  } catch {
    return original();
  }
}
