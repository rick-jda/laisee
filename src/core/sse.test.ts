import { describe, expect, it } from "vitest";
import { readSse } from "./sse";

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      chunks.forEach((s) => c.enqueue(enc.encode(s)));
      c.close();
    },
  });
}

async function collect(chunks: string[]): Promise<string[]> {
  const out: string[] = [];
  for await (const d of readSse(streamOf(chunks))) out.push(d);
  return out;
}

describe("readSse", () => {
  it("yields each event's data", async () => {
    expect(await collect(["data: a\n\ndata: b\n\n"])).toEqual(["a", "b"]);
  });

  it("joins events split across chunks, including mid-character", async () => {
    const bytes = new TextEncoder().encode("data: café\n\n");
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, 10)); // splits the two-byte "é"
        c.enqueue(bytes.slice(10));
        c.close();
      },
    });
    const out: string[] = [];
    for await (const d of readSse(body)) out.push(d);
    expect(out).toEqual(["café"]);
  });

  it("handles CRLF line endings, comments and multi-line data", async () => {
    expect(await collect([": ping\r\n\r\ndata: one\r\ndata: two\r\n\r\n"])).toEqual(["one\ntwo"]);
  });

  it("keeps a multi-line event whole when a chunk ends between \\r and \\n", async () => {
    expect(await collect(["data: one\r", "\ndata: two\r\n\r", "\n"])).toEqual(["one\ntwo"]);
  });

  it("reads lines that end in a lone \\r", async () => {
    expect(await collect(["data: a\r\rdata: b\r", "\r"])).toEqual(["a", "b"]);
  });

  it("yields a final event with no trailing blank line", async () => {
    expect(await collect(["data: last"])).toEqual(["last"]);
  });
});
