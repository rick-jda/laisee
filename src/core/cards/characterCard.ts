import { sideBasisOf, sideSource } from "../side";
import { base64ToUtf8, bytesToDataUrl, dataUrlToBytes, isPng, readTextChunks, utf8ToBase64, writeTextChunks } from "./png";
import type { Character, Expression, NarrativeCard } from "./types";
import { cleanAlso, expressionKeyword } from "../expressions";
import { imageType, isZip, readZip } from "./zip";

/**
 * Import and export for Character Card V1, V2 and V3 (the formats card sites
 * and SillyTavern use), as PNG with embedded data, as plain JSON, or as a
 * CharX zip (V3's bundle of card JSON and images).
 *
 * V3 cards can carry expression images in `data.assets` (type "emotion").
 * Their `uri` says where the image is: a data: URL, "__asset:N" for a PNG
 * text chunk named "chara-ext-asset_:N" (RisuAI's convention), or
 * "embeded://path" for a file inside a CharX zip. Images on the web are
 * skipped, since LAISEE doesn't download anything.
 */

export interface ImportedCharacter {
  character: Omit<Character, "id">;
  /** Entries from the card's embedded lorebook, as lore cards without ids. */
  lore: Omit<NarrativeCard, "id">[];
  spec: "v1" | "v2" | "v3";
  /** Expression images the card listed but LAISEE couldn't load (on the web, or missing from the file). */
  skippedExpressions?: number;
}

export class CardFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CardFormatError";
  }
}

/** Reads a character from a PNG or JSON file's bytes. */
export function importCharacterFile(bytes: Uint8Array): ImportedCharacter {
  if (isPng(bytes)) {
    const text = readTextChunks(bytes);
    // V3 cards carry both chunks; the ccv3 one is newer and wins.
    const payload = text.get("ccv3") ?? text.get("chara");
    if (!payload) throw new CardFormatError("This PNG has no character card data in it.");
    let json: unknown;
    try {
      json = JSON.parse(base64ToUtf8(payload));
    } catch {
      throw new CardFormatError("The character data in this PNG is damaged.");
    }
    const result = parseCardJson(json);
    result.character.avatar = bytesToDataUrl(bytes);
    return withExpressions(result, (uri) => {
      const n = /^__asset:(\d+)$/.exec(uri)?.[1];
      const b64 = n === undefined ? undefined : (text.get(`chara-ext-asset_:${n}`) ?? text.get(`chara-ext-asset_${n}`));
      return b64 ? b64.trim() : null;
    });
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new CardFormatError("This file isn't a PNG, JSON or CharX character card.");
  }
  return withExpressions(parseCardJson(json), () => null);
}

/** Like importCharacterFile, and also reads CharX zips. */
export async function readCharacterFile(bytes: Uint8Array): Promise<ImportedCharacter> {
  if (!isZip(bytes)) return importCharacterFile(bytes);
  let entries;
  try {
    entries = readZip(bytes);
  } catch {
    throw new CardFormatError("This CharX file is damaged.");
  }
  const cardEntry = entries.find((e) => e.name.toLowerCase() === "card.json");
  if (!cardEntry) throw new CardFormatError("This zip has no card.json, so it isn't a CharX character card.");
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(await cardEntry.read()));
  } catch {
    throw new CardFormatError("The card.json in this CharX file is damaged.");
  }
  const result = parseCardJson(json);
  // Read every embedded image the card points at, up front, so the rest can stay synchronous.
  const files = new Map<string, string>();
  const assets = isObject(json) && isObject(json.data) && Array.isArray(json.data.assets) ? json.data.assets.filter(isObject) : [];
  for (const a of assets) {
    const path = embeddedPath(str(a.uri));
    const entry = path ? entries.find((e) => e.name === path) : undefined;
    if (!entry || files.has(path!)) continue;
    const mime = imageType(entry.name) || imageType(str(a.ext));
    if (!mime) continue;
    try {
      files.set(path!, bytesToDataUrl(await entry.read(), mime));
    } catch {
      // Left out and counted as skipped below.
    }
  }
  // The main portrait: the icon named "main", else the first icon.
  const icons = assets.filter((a) => a.type === "icon");
  const icon = icons.find((a) => a.name === "main") ?? icons[0];
  const iconPath = icon ? embeddedPath(str(icon.uri)) : null;
  if (iconPath && files.has(iconPath)) result.character.avatar = files.get(iconPath)!;
  return withExpressions(result, (uri) => {
    const path = embeddedPath(uri);
    return path ? (files.get(path) ?? null) : null;
  });
}

function embeddedPath(uri: string): string | null {
  // "embeded" is the spec's own spelling; accept the dictionary one too.
  const m = /^embedd?ed:\/\/(.+)$/i.exec(uri);
  return m ? m[1]!.replace(/^\/+/, "") : null;
}

/**
 * Turns a V3 card's emotion assets into expressions. `local` resolves a uri
 * that points inside the file: a data: URL, bare base64, or null when missing.
 * Converted assets are dropped from the kept original data, since export
 * writes them back from the expressions.
 */
function withExpressions(result: ImportedCharacter, local: (uri: string) => string | null): ImportedCharacter {
  const assets = Array.isArray(result.character.sourceData.assets) ? (result.character.sourceData.assets as unknown[]) : [];
  const expressions: Expression[] = [];
  const kept: unknown[] = [];
  let skipped = 0;
  for (const a of assets) {
    if (!isObject(a) || a.type !== "emotion") {
      kept.push(a);
      continue;
    }
    const uri = str(a.uri).trim();
    const name = expressionKeyword(str(a.name) || uri.replace(/^.*[/:]/, "").replace(/\.[a-z0-9]+$/i, ""));
    let image: string | null = uri.startsWith("data:image/") ? uri : local(uri);
    if (image && !image.startsWith("data:")) image = `data:${imageType(str(a.ext)) || "image/png"};base64,${image}`;
    if (!image || !name) {
      skipped++;
      kept.push(a);
      continue;
    }
    const also = cleanAlso(Array.isArray(a.laisee_also) ? a.laisee_also.map(str) : [], name);
    expressions.push(also.length ? { name, image, also } : { name, image });
  }
  if (assets.length) result.character.sourceData = { ...result.character.sourceData, assets: kept };
  result.character.expressions = expressions;
  if (skipped) result.skippedExpressions = skipped;
  return result;
}

export function parseCardJson(json: unknown): ImportedCharacter {
  if (!isObject(json)) throw new CardFormatError("This isn't a character card.");
  const spec = json.spec === "chara_card_v3" ? "v3" : json.spec === "chara_card_v2" ? "v2" : "v1";
  const data = spec === "v1" ? json : json.data;
  if (!isObject(data)) throw new CardFormatError("This character card has no data section.");
  const name = str(data.name) || str(data.char_name);
  if (!name) throw new CardFormatError("This character card has no name.");

  const character: Omit<Character, "id"> = {
    name,
    description: str(data.description) || str(data.char_persona),
    personality: str(data.personality),
    scenario: str(data.scenario) || str(data.world_scenario),
    firstMessage: str(data.first_mes) || str(data.char_greeting),
    alternateGreetings: strList(data.alternate_greetings),
    exampleDialogue: str(data.mes_example) || str(data.example_dialogue),
    systemPrompt: str(data.system_prompt),
    postHistoryInstructions: str(data.post_history_instructions),
    creatorNotes: str(data.creator_notes),
    creator: str(data.creator),
    characterVersion: str(data.character_version),
    tags: strList(data.tags),
    avatar: "",
    sourceData: { ...data },
  };
  // LAISEE's own Side Character Mode text travels in its extension field; other apps ignore it.
  const ext = isObject(data.extensions) && isObject(data.extensions.laisee) ? data.extensions.laisee : {};
  const side = str(ext.side).trim();
  if (side) {
    character.side = side;
    character.sideBasis = sideBasisOf(sideSource({ ...character, id: "" }));
  }
  return { character, lore: loreFrom(data.character_book), spec };
}

function loreFrom(book: unknown): Omit<NarrativeCard, "id">[] {
  if (!isObject(book) || !Array.isArray(book.entries)) return [];
  return book.entries.filter(isObject).map((e, i) => {
    const keys = strList(e.keys);
    const title = str(e.name) || str(e.comment) || keys[0] || `Lore ${i + 1}`;
    const enabled = e.enabled !== false;
    return {
      type: "lore" as const,
      title,
      content: str(e.content),
      activation: !enabled ? ("off" as const) : e.constant === true ? ("always" as const) : ("keyword" as const),
      keywords: keys,
      priority: num(e.priority) ?? num(e.insertion_order) ?? 0,
    };
  });
}

/** The card's extensions with LAISEE's side version in extensions.laisee.side, or without it when there's none. */
function withSideExtension(extensions: Record<string, unknown>, side: string | undefined): Record<string, unknown> {
  const own = isObject(extensions.laisee) ? { ...extensions.laisee } : {};
  if (side?.trim()) own.side = side.trim();
  else delete own.side;
  const { laisee: _old, ...rest } = extensions;
  return Object.keys(own).length ? { ...rest, laisee: own } : rest;
}

/**
 * Builds a V2 card's JSON. Fields LAISEE doesn't edit are carried over from the
 * imported original. Lore cards are written back as the embedded lorebook.
 */
export function toCardV2(character: Character, lore: NarrativeCard[]): Record<string, unknown> {
  const original = character.sourceData;
  const originalBook = isObject(original.character_book) ? original.character_book : {};
  const data: Record<string, unknown> = {
    ...original,
    name: character.name,
    description: character.description,
    personality: character.personality,
    scenario: character.scenario,
    first_mes: character.firstMessage,
    mes_example: character.exampleDialogue,
    creator_notes: character.creatorNotes,
    system_prompt: character.systemPrompt,
    post_history_instructions: character.postHistoryInstructions,
    alternate_greetings: character.alternateGreetings,
    tags: character.tags,
    creator: character.creator,
    character_version: character.characterVersion,
    extensions: withSideExtension(isObject(original.extensions) ? original.extensions : {}, character.side),
  };
  if (lore.length) {
    data.character_book = {
      ...originalBook,
      entries: lore.map((c, i) => ({
        keys: c.keywords,
        // Other apps have no arcs, so an arc goes out as its beats in order.
        content: c.type === "arc" ? (c.beats ?? []).filter((b) => b.text.trim()).map((b, n) => `${n + 1}. ${b.text.trim()}`).join("\n") || c.content : c.content,
        extensions: {},
        enabled: c.activation !== "off",
        insertion_order: c.priority,
        name: c.title,
        comment: c.title,
        // A genre card is the story's frame, so other apps get it as an always-on entry.
        constant: c.activation === "always" || (c.type === "genre" && c.activation === "current"),
        id: i,
      })),
    };
  } else {
    delete data.character_book;
  }
  return { spec: "chara_card_v2", spec_version: "2.0", data };
}

/**
 * Builds a V3 card's JSON: the V2 fields plus the character's expressions as
 * emotion assets. `uriFor` says where each image goes; by default it is
 * written inline as a data: URL.
 */
export function toCardV3(character: Character, lore: NarrativeCard[], uriFor: (e: Expression, index: number) => string = (e) => e.image): Record<string, unknown> {
  const data = { ...(toCardV2(character, lore).data as Record<string, unknown>) };
  // Keep the original's other assets (backgrounds and so on) only where they still resolve outside their old file.
  const others = (Array.isArray(data.assets) ? data.assets : []).filter(
    (a): a is Record<string, unknown> => isObject(a) && a.type !== "emotion" && a.type !== "icon" && /^(data:|https?:)/.test(str(a.uri)),
  );
  const expressions = (character.expressions ?? []).filter((e) => expressionKeyword(e.name) && e.image.startsWith("data:"));
  data.assets = [
    { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
    ...expressions.map((e, i) => {
      const name = expressionKeyword(e.name);
      const also = cleanAlso(e.also ?? [], name);
      // Other apps ignore the extra field; LAISEE reads it back on import.
      return { type: "emotion", uri: uriFor(e, i), name, ext: extOf(e.image), ...(also.length ? { laisee_also: also } : {}) };
    }),
    ...others,
  ];
  if (!Array.isArray(data.group_only_greetings)) data.group_only_greetings = [];
  return { spec: "chara_card_v3", spec_version: "3.0", data };
}

/** True when export should write V3, so expressions survive. */
export function needsV3(character: Character): boolean {
  return (character.expressions ?? []).some((e) => expressionKeyword(e.name) && e.image.startsWith("data:"));
}

/** A card's JSON for a .json export: V3 when the character has expressions, V2 otherwise. */
export function toCardJson(character: Character, lore: NarrativeCard[]): Record<string, unknown> {
  return needsV3(character) ? toCardV3(character, lore) : toCardV2(character, lore);
}

/**
 * A PNG card: the avatar image with the card's JSON embedded. Always carries
 * V2 data, which every app reads. A character with expressions also gets V3
 * data with each image in its own chunk.
 */
export function exportCharacterPng(character: Character, lore: NarrativeCard[]): Uint8Array {
  if (!character.avatar.startsWith("data:image/png")) {
    throw new CardFormatError("A PNG card needs a PNG avatar. Add one, or export as JSON.");
  }
  const chunks: Record<string, string> = { chara: utf8ToBase64(JSON.stringify(toCardV2(character, lore))) };
  if (needsV3(character)) {
    chunks.ccv3 = utf8ToBase64(JSON.stringify(toCardV3(character, lore, (_, i) => `__asset:${i}`)));
    (character.expressions ?? [])
      .filter((e) => expressionKeyword(e.name) && e.image.startsWith("data:"))
      .forEach((e, i) => {
        chunks[`chara-ext-asset_:${i}`] = e.image.slice(e.image.indexOf(",") + 1);
      });
  }
  return writeTextChunks(dataUrlToBytes(character.avatar), chunks);
}

function extOf(dataUrl: string): string {
  const mime = /^data:image\/([a-z0-9.+-]+)/i.exec(dataUrl)?.[1]?.toLowerCase() ?? "png";
  return mime === "jpeg" ? "jpg" : mime.replace(/\+.*$/, "");
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
}
function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}
