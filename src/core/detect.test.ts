import { describe, expect, it } from "vitest";
import { detectBackends } from "./detect";
import type { FetchLike } from "./types";

describe("detectBackends", () => {
  it("reports servers that answer, including ones that want an API key", async () => {
    const fakeFetch: FetchLike = async (url) => {
      if (url.startsWith("http://127.0.0.1:11434/")) {
        return new Response(JSON.stringify({ data: [{ id: "llama3.1:8b" }] }));
      }
      if (url.startsWith("http://127.0.0.1:1234/")) return new Response("Unauthorized", { status: 401 });
      if (url.startsWith("http://127.0.0.1:5001/")) return new Response("busy", { status: 503 });
      throw new TypeError("connection refused");
    };
    const found = await detectBackends(fakeFetch);
    expect(found.map((b) => [b.kind, b.models, b.needsKey])).toEqual([
      ["ollama", ["llama3.1:8b"], false],
      ["lmstudio", [], true],
    ]);
  });

  it("gives up on servers that hang", async () => {
    const hang: FetchLike = (_url, init) =>
      new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(new DOMException("t", "AbortError"))));
    const started = Date.now();
    expect(await detectBackends(hang, 50)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
