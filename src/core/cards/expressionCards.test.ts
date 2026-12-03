import { describe, expect, it } from "vitest";
import { exportCharacterPng, importCharacterFile, readCharacterFile, toCardJson, toCardV3 } from "./characterCard";
import { base64ToUtf8, bytesToDataUrl, readTextChunks } from "./png";
import type { Character } from "./types";
import { readZip } from "./zip";

const TINY_PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);
const PNG_URL = bytesToDataUrl(TINY_PNG);

const v3 = (assets: unknown[]) => ({
  spec: "chara_card_v3",
  spec_version: "3.0",
  data: { name: "Mira", description: "Runs a tavern.", assets },
});

/** A zip with the given files, stored or deflated. CRCs are left at 0; the reader doesn't check them. */
async function makeZip(files: Record<string, Uint8Array>, deflate = false): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, raw] of Object.entries(files)) {
    const data = deflate
      ? new Uint8Array(await new Response(new Blob([raw as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer())
      : raw;
    const n = enc.encode(name);
    const local = new Uint8Array(30 + n.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, deflate ? 8 : 0, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, n.length, true);
    local.set(n, 30);
    local.set(data, 30 + n.length);
    const central = new Uint8Array(46 + n.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(8, 0x800, true);
    cv.setUint16(10, deflate ? 8 : 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, n.length, true);
    cv.setUint32(42, offset, true);
    central.set(n, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const cdSize = centrals.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, end];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

describe("importing expressions", () => {
  it("reads emotion assets with data: URLs from V3 JSON, and counts web images as skipped", () => {
    const card = v3([
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
      { type: "emotion", uri: PNG_URL, name: "joy", ext: "png" },
      { type: "emotion", uri: "https://example.com/anger.png", name: "anger", ext: "png" },
      { type: "background", uri: "https://example.com/bg.png", name: "bg", ext: "png" },
    ]);
    const r = importCharacterFile(new TextEncoder().encode(JSON.stringify(card)));
    expect(r.character.expressions).toEqual([{ name: "joy", image: PNG_URL }]);
    expect(r.skippedExpressions).toBe(1);
    // The loaded one isn't stored twice; the rest stay for export.
    expect((r.character.sourceData.assets as { name: string }[]).map((a) => a.name)).toEqual(["main", "anger", "bg"]);
  });

  it("reads a CharX zip: card, portrait and expressions, stored or deflated", async () => {
    for (const deflate of [false, true]) {
      const card = v3([
        { type: "icon", uri: "embeded://assets/icon/main.png", name: "main", ext: "png" },
        { type: "emotion", uri: "embeded://assets/emotion/smug.png", name: "smug", ext: "png" },
        { type: "emotion", uri: "embeded://assets/emotion/missing.png", name: "missing", ext: "png" },
      ]);
      const zip = await makeZip(
        {
          "card.json": new TextEncoder().encode(JSON.stringify(card)),
          "assets/icon/main.png": TINY_PNG,
          "assets/emotion/smug.png": TINY_PNG,
        },
        deflate,
      );
      expect(readZip(zip).map((e) => e.name)).toEqual(["card.json", "assets/icon/main.png", "assets/emotion/smug.png"]);
      const r = await readCharacterFile(zip);
      expect(r.character.name).toBe("Mira");
      expect(r.character.avatar).toBe(PNG_URL);
      expect(r.character.expressions).toEqual([{ name: "smug", image: PNG_URL }]);
      expect(r.skippedExpressions).toBe(1);
    }
  });

  it("explains a zip that isn't a card", async () => {
    const zip = await makeZip({ "joy.png": TINY_PNG });
    await expect(readCharacterFile(zip)).rejects.toThrow(/no card.json/);
  });
});

describe("exporting expressions", () => {
  const mira: Character = {
    id: "c",
    name: "Mira",
    description: "Runs a tavern.",
    personality: "",
    scenario: "",
    firstMessage: "Hi",
    alternateGreetings: [],
    exampleDialogue: "",
    systemPrompt: "",
    postHistoryInstructions: "",
    creatorNotes: "",
    creator: "",
    characterVersion: "",
    tags: [],
    avatar: PNG_URL,
    expressions: [
      { name: "smug", image: PNG_URL },
      { name: "angry", image: "data:image/webp;base64,UklGRg==" },
    ],
    sourceData: {},
  };

  it("writes a PNG with V2 for every app and V3 with each image in its own chunk", () => {
    const png = exportCharacterPng(mira, []);
    const chunks = readTextChunks(png);
    expect(JSON.parse(base64ToUtf8(chunks.get("chara")!)).spec).toBe("chara_card_v2");
    const card = JSON.parse(base64ToUtf8(chunks.get("ccv3")!));
    expect(card.data.assets).toEqual([
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
      { type: "emotion", uri: "__asset:0", name: "smug", ext: "png" },
      { type: "emotion", uri: "__asset:1", name: "angry", ext: "webp" },
    ]);
    expect(chunks.get("chara-ext-asset_:1")).toBe("UklGRg==");
    // And it comes back the same.
    expect(importCharacterFile(png).character.expressions).toEqual(mira.expressions);
  });

  it("writes JSON as V3 with inline images only when there are expressions", () => {
    expect(toCardJson(mira, []).spec).toBe("chara_card_v3");
    expect(toCardJson({ ...mira, expressions: [] }, []).spec).toBe("chara_card_v2");
    const back = importCharacterFile(new TextEncoder().encode(JSON.stringify(toCardV3(mira, []))));
    expect(back.character.expressions).toEqual(mira.expressions);
  });

  it("keeps \"also matches\" words through export and import", () => {
    const withAlso: Character = { ...mira, expressions: [{ name: "smug", image: PNG_URL, also: ["smirking", "cocky"] }] };
    const card = toCardV3(withAlso, []) as { data: { assets: Record<string, unknown>[] } };
    expect(card.data.assets[1]).toMatchObject({ name: "smug", laisee_also: ["smirking", "cocky"] });
    expect(importCharacterFile(new TextEncoder().encode(JSON.stringify(card))).character.expressions).toEqual(withAlso.expressions);
    expect(importCharacterFile(exportCharacterPng(withAlso, [])).character.expressions).toEqual(withAlso.expressions);
  });

  it("leaves the V2 chunk alone when there are no expressions", () => {
    const png = exportCharacterPng({ ...mira, expressions: [] }, []);
    expect([...readTextChunks(png).keys()]).toEqual(["chara"]);
  });
});
