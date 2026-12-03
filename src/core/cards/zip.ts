/**
 * Just enough zip reading for CharX character cards and zipped expression
 * packs: stored and deflated entries, no encryption, no zip64. Inflating uses
 * the platform's DecompressionStream, so there is no extra dependency.
 */

export interface ZipEntry {
  /** Path inside the zip, with forward slashes. */
  name: string;
  /** Reads and, if needed, inflates the entry. */
  read(): Promise<Uint8Array>;
}

export function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** Lists the files in a zip (folders left out). Throws on a damaged or unsupported zip. */
export function readZip(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-central-directory record sits in the last 22 bytes plus up to 64 KB of comment.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("This zip file is damaged.");
  const count = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) throw new Error("This zip file is damaged.");
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const size = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const local = view.getUint32(pos + 42, true);
    const rawName = bytes.subarray(pos + 46, pos + 46 + nameLen);
    const name = (flags & 0x800 ? new TextDecoder() : new TextDecoder("latin1")).decode(rawName).replace(/\\/g, "/");
    pos += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    entries.push({
      name,
      async read() {
        if (flags & 1) throw new Error(`${name} is encrypted.`);
        if (view.getUint32(local, true) !== 0x04034b50) throw new Error("This zip file is damaged.");
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const data = bytes.subarray(start, start + size);
        if (method === 0) return data;
        if (method === 8) return inflate(data);
        throw new Error(`${name} uses a zip compression LAISEE can't read.`);
      },
    });
  }
  return entries;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

/** The image type for a file name or extension, or "" when it isn't an image LAISEE shows. */
export function imageType(nameOrExt: string): string {
  const ext = nameOrExt.toLowerCase().replace(/^.*\./, "");
  return IMAGE_TYPES[ext] ?? "";
}
