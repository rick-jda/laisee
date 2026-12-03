import { describe, expect, it } from "vitest";
import { CardFormatError, exportCharacterPng, importCharacterFile, parseCardJson, toCardV2 } from "./characterCard";
import { base64ToUtf8, bytesToDataUrl, readTextChunks, utf8ToBase64, writeTextChunks } from "./png";
import type { Character, NarrativeCard } from "./types";

// A 1x1 transparent PNG.
const TINY_PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

const v2 = {
  spec: "chara_card_v2",
  spec_version: "2.0",
  data: {
    name: "Mira",
    description: "Runs a tavern. Café regular. 日本語も話す。",
    personality: "Wry",
    scenario: "A storm",
    first_mes: "You're late.",
    mes_example: "<START>",
    creator_notes: "notes",
    system_prompt: "",
    post_history_instructions: "",
    alternate_greetings: ["Back again?", ""],
    tags: ["fantasy"],
    creator: "someone",
    character_version: "1.2",
    extensions: { depth_prompt: { prompt: "x", depth: 4 } },
    character_book: {
      name: "Gull lore",
      entries: [
        { keys: ["guild"], content: "The guild rules.", enabled: true, insertion_order: 5, constant: false, comment: "Guild" },
        { keys: [], content: "Always true.", enabled: true, insertion_order: 1, constant: true },
        { keys: ["old"], content: "Disabled.", enabled: false, insertion_order: 0 },
      ],
    },
  },
};

const pngWith = (key: string, json: unknown) => writeTextChunks(TINY_PNG, { [key]: utf8ToBase64(JSON.stringify(json)) });

describe("importCharacterFile", () => {
  it("reads a V2 PNG card, its avatar and its lorebook", () => {
    const r = importCharacterFile(pngWith("chara", v2));
    expect(r.spec).toBe("v2");
    expect(r.character).toMatchObject({
      name: "Mira",
      description: "Runs a tavern. Café regular. 日本語も話す。",
      firstMessage: "You're late.",
      alternateGreetings: ["Back again?"],
      tags: ["fantasy"],
    });
    expect(r.character.avatar.startsWith("data:image/png;base64,")).toBe(true);
    expect(r.lore.map((l) => [l.title, l.activation, l.keywords, l.priority])).toEqual([
      ["Guild", "keyword", ["guild"], 5],
      ["Lore 2", "always", [], 1],
      ["old", "off", ["old"], 0],
    ]);
  });

  it("prefers the V3 chunk when both are present", () => {
    const png = writeTextChunks(TINY_PNG, {
      chara: utf8ToBase64(JSON.stringify(v2)),
      ccv3: utf8ToBase64(JSON.stringify({ ...v2, spec: "chara_card_v3", data: { ...v2.data, name: "Mira v3" } })),
    });
    const r = importCharacterFile(png);
    expect(r.spec).toBe("v3");
    expect(r.character.name).toBe("Mira v3");
  });

  it("reads V1 JSON", () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ name: "Old", description: "d", first_mes: "hi", mes_example: "" }));
    const r = importCharacterFile(bytes);
    expect(r.spec).toBe("v1");
    expect(r.character).toMatchObject({ name: "Old", firstMessage: "hi" });
  });

  it("explains files that aren't cards", () => {
    expect(() => importCharacterFile(TINY_PNG)).toThrow(CardFormatError);
    expect(() => importCharacterFile(new TextEncoder().encode("hello"))).toThrow(/isn't a PNG, JSON or CharX/);
    expect(() => parseCardJson({ spec: "chara_card_v2", data: { description: "no name" } })).toThrow(/no name/);
  });
});

describe("export", () => {
  const roundTrip = () => {
    const imported = importCharacterFile(pngWith("chara", v2));
    const character: Character = { id: "c", ...imported.character, personality: "Edited" };
    const lore: NarrativeCard[] = imported.lore.map((l, i) => ({ id: `l${i}`, ...l }));
    return { character, lore };
  };

  it("keeps fields LAISEE doesn't edit and writes edits back", () => {
    const { character, lore } = roundTrip();
    const card = toCardV2(character, lore) as { data: Record<string, unknown> };
    expect(card.data.personality).toBe("Edited");
    expect(card.data.extensions).toEqual(v2.data.extensions);
    expect((card.data.character_book as { name: string; entries: unknown[] }).name).toBe("Gull lore");
    expect((card.data.character_book as { entries: unknown[] }).entries).toHaveLength(3);
  });

  it("writes a PNG that imports back to the same character", () => {
    const { character, lore } = roundTrip();
    const png = exportCharacterPng(character, lore);
    expect(readTextChunks(png).size).toBe(1);
    const again = importCharacterFile(png);
    expect(again.character.personality).toBe("Edited");
    expect(again.character.description).toBe(character.description);
    expect(again.lore.map((l) => l.title)).toEqual(["Guild", "Lore 2", "old"]);
    expect(base64ToUtf8(readTextChunks(png).get("chara")!)).toContain("日本語");
  });

  it("refuses a PNG export without a PNG avatar", () => {
    const { character } = roundTrip();
    expect(() => exportCharacterPng({ ...character, avatar: "" }, [])).toThrow(/PNG avatar/);
    expect(bytesToDataUrl(TINY_PNG)).toMatch(/^data:image\/png;base64,/);
  });
});
