import { base64ToUtf8, bytesToDataUrl, dataUrlToBytes, isPng, readTextChunks, utf8ToBase64, writeTextChunks } from "./png";
import type { Character, NarrativeCard } from "./types";

/**
 * Import and export for Character Card V1, V2 and V3 (the formats card sites
 * and SillyTavern use), as PNG with embedded data or as plain JSON.
 */

export interface ImportedCharacter {
  character: Omit<Character, "id">;
  /** Entries from the card's embedded lorebook, as lore cards without ids. */
  lore: Omit<NarrativeCard, "id">[];
  spec: "v1" | "v2" | "v3";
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
    return result;
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new CardFormatError("This file isn't a PNG or JSON character card.");
  }
  return parseCardJson(json);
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
    extensions: isObject(original.extensions) ? original.extensions : {},
  };
  if (lore.length) {
    data.character_book = {
      ...originalBook,
      entries: lore.map((c, i) => ({
        keys: c.keywords,
        content: c.content,
        extensions: {},
        enabled: c.activation !== "off",
        insertion_order: c.priority,
        name: c.title,
        comment: c.title,
        constant: c.activation === "always",
        id: i,
      })),
    };
  } else {
    delete data.character_book;
  }
  return { spec: "chara_card_v2", spec_version: "2.0", data };
}

/** A PNG card: the avatar image with the card's JSON embedded. */
export function exportCharacterPng(character: Character, lore: NarrativeCard[]): Uint8Array {
  if (!character.avatar.startsWith("data:image/png")) {
    throw new CardFormatError("A PNG card needs a PNG avatar. Add one, or export as JSON.");
  }
  const json = JSON.stringify(toCardV2(character, lore));
  return writeTextChunks(dataUrlToBytes(character.avatar), { chara: utf8ToBase64(json) });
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
