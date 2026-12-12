import { afterEach, describe, expect, it } from "vitest";
import { startServer } from "../../test/mockServer";
import type { ConnectionProfile } from "../types";
import { streamChat } from "./index";
import { ollamaRoot } from "./ollama";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

const profile = (baseUrl: string, kind: ConnectionProfile["kind"] = "ollama"): ConnectionProfile => ({
  id: "p",
  name: "Test",
  kind,
  baseUrl,
  model: "llama3.2",
  contextSize: 16384,
  maxTokens: 300,
  temperature: 0.7,
});

async function collect(gen: AsyncGenerator<string>): Promise<string> {
  let s = "";
  for await (const t of gen) s += t;
  return s;
}

describe("Ollama native chat", () => {
  it("sends the context size and reads the line-by-line stream", async () => {
    let sent: { model: string; options: Record<string, number>; stream: boolean } | null = null;
    const srv = await startServer((req, body, res) => {
      expect(req.url).toBe("/api/chat");
      sent = JSON.parse(body);
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      // Split a line across writes to check the line reader.
      res.write('{"message":{"content":"Hel"},"done":false}\n{"message":{"con');
      res.write('tent":"lo."},"done":false}\n');
      res.end('{"message":{"content":""},"done":true}\n');
    });
    close = srv.close;
    const text = await collect(streamChat(profile(srv.url), [{ role: "user", content: "Hi" }], { fetch }));
    expect(text).toBe("Hello.");
    expect(sent).toMatchObject({ model: "llama3.2", stream: true, options: { num_ctx: 16384, num_predict: 300, temperature: 0.7 } });
  });

  it("puts samplers in the native options, without DRY", async () => {
    let sent: { options: Record<string, unknown> } | null = null;
    const srv = await startServer((_req, body, res) => {
      sent = JSON.parse(body);
      res.end('{"message":{"content":"ok"},"done":true}\n');
    });
    close = srv.close;
    await collect(streamChat({ ...profile(srv.url), samplers: { minP: 0.05, repPen: 1.1, dryMultiplier: 0.8 } }, [], { fetch }));
    expect(sent!.options).toEqual({ num_ctx: 16384, num_predict: 300, temperature: 0.7, min_p: 0.05, repeat_penalty: 1.1 });
  });

  it("sends the API key to a proxied Ollama", async () => {
    let auth: string | undefined;
    const srv = await startServer((req, _body, res) => {
      auth = req.headers.authorization;
      res.end('{"message":{"content":"ok"},"done":true}\n');
    });
    close = srv.close;
    await collect(streamChat({ ...profile(srv.url), apiKey: "proxy-key" }, [], { fetch }));
    expect(auth).toBe("Bearer proxy-key");
  });

  it("asks for JSON when requested", async () => {
    let sent: Record<string, unknown> = {};
    const srv = await startServer((_req, body, res) => {
      sent = JSON.parse(body);
      res.end('{"message":{"content":"{}"},"done":true}\n');
    });
    close = srv.close;
    await collect(streamChat(profile(srv.url), [], { fetch, json: true }));
    expect(sent.format).toBe("json");
    await collect(streamChat(profile(srv.url), [], { fetch }));
    expect(sent.format).toBeUndefined();
  });

  it("reports errors from the stream", async () => {
    const srv = await startServer((_req, _body, res) => {
      res.writeHead(200);
      res.end('{"error":"model \\"llama3.2\\" not found, try pulling it first"}\n');
    });
    close = srv.close;
    await expect(collect(streamChat(profile(srv.url), [], { fetch }))).rejects.toThrow(/try pulling it first/);
  });

  it("uses the OpenAI-style API for other servers", async () => {
    let path = "";
    const srv = await startServer((req, _body, res) => {
      path = req.url ?? "";
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n');
    });
    close = srv.close;
    expect(await collect(streamChat(profile(srv.url, "lmstudio"), [], { fetch }))).toBe("ok");
    expect(path).toBe("/v1/chat/completions");
  });

  it("finds the server root from the /v1 address", () => {
    expect(ollamaRoot("http://127.0.0.1:11434/v1/")).toBe("http://127.0.0.1:11434");
    expect(ollamaRoot("http://localhost:11434")).toBe("http://localhost:11434");
  });
});

describe("Ollama native truncation signal", () => {
  it("reports a reply Ollama cut at max tokens", async () => {
    const srv = await startServer((_req, _body, res) => {
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      res.write('{"message":{"content":"Half a"},"done":false}\n');
      res.end('{"message":{"content":""},"done":true,"done_reason":"length"}\n');
    });
    close = srv.close;
    const truncated = { value: false };
    const text = await collect(streamChat(profile(srv.url), [{ role: "user", content: "Hi" }], { fetch, truncatedOut: truncated }));
    expect(text).toBe("Half a");
    expect(truncated.value).toBe(true);
  });
});
