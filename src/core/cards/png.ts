/** Just enough PNG handling to read and write the text chunks character cards live in. */

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export function isPng(bytes: Uint8Array): boolean {
  return SIGNATURE.every((b, i) => bytes[i] === b);
}

interface Chunk {
  type: string;
  data: Uint8Array;
}

function* chunks(bytes: Uint8Array): Generator<Chunk> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const length = view.getUint32(pos);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    const end = pos + 12 + length;
    if (end > bytes.length) throw new Error("This PNG file is cut short.");
    yield { type, data: bytes.subarray(pos + 8, pos + 8 + length) };
    pos = end;
    if (type === "IEND") return;
  }
}

/** Returns every tEXt chunk as keyword → text (Latin-1, as the PNG spec defines it). */
export function readTextChunks(bytes: Uint8Array): Map<string, string> {
  if (!isPng(bytes)) throw new Error("This isn't a PNG file.");
  const out = new Map<string, string>();
  for (const { type, data } of chunks(bytes)) {
    if (type !== "tEXt") continue;
    const sep = data.indexOf(0);
    if (sep < 0) continue;
    const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join("");
    out.set(latin1(data.subarray(0, sep)), latin1(data.subarray(sep + 1)));
  }
  return out;
}

/**
 * Returns a copy of the PNG with the given tEXt chunks set: any existing chunk
 * with the same keyword is removed, and the new ones go just before IEND.
 * Text must be Latin-1; card data is base64, so it always is.
 */
export function writeTextChunks(bytes: Uint8Array, entries: Record<string, string>): Uint8Array {
  if (!isPng(bytes)) throw new Error("This isn't a PNG file.");
  const keep: Uint8Array[] = [bytes.subarray(0, 8)];
  let iend: Uint8Array | null = null;
  for (const chunk of chunks(bytes)) {
    if (chunk.type === "tEXt") {
      const sep = chunk.data.indexOf(0);
      const key = String.fromCharCode(...chunk.data.subarray(0, Math.max(sep, 0)));
      if (key in entries) continue;
    }
    const encoded = encodeChunk(chunk.type, chunk.data);
    if (chunk.type === "IEND") iend = encoded;
    else keep.push(encoded);
  }
  for (const [key, text] of Object.entries(entries)) {
    const data = new Uint8Array(key.length + 1 + text.length);
    for (let i = 0; i < key.length; i++) data[i] = key.charCodeAt(i);
    for (let i = 0; i < text.length; i++) data[key.length + 1 + i] = text.charCodeAt(i) & 0xff;
    keep.push(encodeChunk("tEXt", data));
  }
  keep.push(iend ?? encodeChunk("IEND", new Uint8Array(0)));
  const total = keep.reduce((n, b) => n + b.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const b of keep) {
    out.set(b, pos);
    pos += b.length;
  }
  return out;
}

function encodeChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

let table: Uint32Array | undefined;
function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = table[(crc ^ b) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** UTF-8 safe base64, since card JSON is often full of non-Latin text. */
export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToUtf8(b64: string): string {
  const bin = atob(b64.trim());
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function bytesToDataUrl(bytes: Uint8Array, mime = "image/png"): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

export function dataUrlToBytes(url: string): Uint8Array {
  const comma = url.indexOf(",");
  const bin = atob(url.slice(comma + 1));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
