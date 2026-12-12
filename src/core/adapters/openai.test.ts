import { afterEach, describe, expect, it } from "vitest";
import { startServer, streamReply } from "../../test/mockServer";
import { BackendError, type ConnectionProfile } from "../types";
import { listModels, streamChat } from "./openai";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

const profile = (baseUrl: string): ConnectionProfile => ({
  id: "p",
  name: "Test",
  kind: "ollama",
  baseUrl,
  model: "test-model",
  contextSize: 4096,
  maxTokens: 200,
  temperature: 0.7,
});

async function collect(gen: AsyncGenerator<string>): Promise<string> {
  let s = "";
  for await (const t of gen) s += t;
  return s;
}

describe("listModels", () => {
  it("returns model ids", async () => {
    const srv = await startServer((req, _b, res) => {
      expect(req.url).toBe("/v1/models");
      res.end(JSON.stringify({ data: [{ id: "llama3" }, { id: "mistral" }] }));
    });
    close = srv.close;
    expect(await listModels(srv.url + "/", fetch)).toEqual(["llama3", "mistral"]);
  });

  it("sends the API key as a Bearer token", async () => {
    let auth: string | undefined;
    const srv = await startServer((req, _b, res) => {
      auth = req.headers.authorization;
      res.end(JSON.stringify({ data: [{ id: "llama3" }] }));
    });
    close = srv.close;
    await listModels(srv.url, fetch, { apiKey: "  sk-local-123 " });
    expect(auth).toBe("Bearer sk-local-123");
    await listModels(srv.url, fetch);
    expect(auth).toBeUndefined();
    await listModels(srv.url, fetch, { apiKey: "   " });
    expect(auth).toBeUndefined();
  });

  it("says when the server needs an API key or turns it down", async () => {
    const srv = await startServer((req, _b, res) => {
      res.writeHead(req.headers.authorization ? 403 : 401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "Unauthorized" } }));
    });
    close = srv.close;
    const missing = await listModels(srv.url, fetch).catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(BackendError);
    expect((missing as BackendError).status).toBe(401);
    expect((missing as BackendError).message).toMatch(/needs an API key \(401\)/);
    const wrong = await listModels(srv.url, fetch, { apiKey: "secret-key" }).catch((e: unknown) => e);
    expect((wrong as BackendError).status).toBe(403);
    expect((wrong as BackendError).message).toMatch(/turned down the API key \(403\)/);
    expect((wrong as BackendError).message).not.toContain("secret-key");
  });

  it("explains an unreachable server", async () => {
    await expect(listModels("http://127.0.0.1:9/v1", fetch)).rejects.toThrow(/Is the model server running/);
  });
});

describe("streamChat", () => {
  it("sends the request and streams the reply", async () => {
    let sent: Record<string, unknown> = {};
    const srv = await startServer((req, body, res) => {
      expect(req.url).toBe("/v1/chat/completions");
      sent = JSON.parse(body);
      streamReply(res, ["The ", "tavern ", "is quiet."]);
    });
    close = srv.close;
    const text = await collect(streamChat(profile(srv.url), [{ role: "user", content: "Hi" }], { fetch }));
    expect(text).toBe("The tavern is quiet.");
    expect(sent).toMatchObject({
      model: "test-model",
      stream: true,
      max_tokens: 200,
      temperature: 0.7,
      messages: [{ role: "user", content: "Hi" }],
    });
  });

  it("adds the samplers the server reads, leaving unset ones out", async () => {
    let sent: Record<string, unknown> = {};
    const srv = await startServer((_req, body, res) => {
      sent = JSON.parse(body);
      streamReply(res, ["ok"]);
    });
    close = srv.close;
    const p = { ...profile(srv.url), kind: "llamacpp" as const, samplers: { minP: 0.05, dryMultiplier: 0.8, stop: ["User:"] } };
    await collect(streamChat(p, [], { fetch }));
    expect(sent).toMatchObject({ min_p: 0.05, dry_multiplier: 0.8, stop: ["User:"] });
    expect(sent).not.toHaveProperty("top_p");
    expect(sent).not.toHaveProperty("repeat_penalty");
  });

  it("sends the API key with chat requests", async () => {
    let auth: string | undefined;
    const srv = await startServer((req, _b, res) => {
      auth = req.headers.authorization;
      streamReply(res, ["ok"]);
    });
    close = srv.close;
    await collect(streamChat({ ...profile(srv.url), apiKey: "k1" }, [], { fetch }));
    expect(auth).toBe("Bearer k1");
  });

  it("reports HTTP errors with the server's message", async () => {
    const srv = await startServer((_r, _b, res) => {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "model 'nope' not found" } }));
    });
    close = srv.close;
    const err = await collect(streamChat(profile(srv.url), [], { fetch })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BackendError);
    expect((err as BackendError).message).toContain("model 'nope' not found");
    expect((err as BackendError).status).toBe(404);
  });

  it("reports errors sent mid-stream", async () => {
    const srv = await startServer((_r, _b, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hel" } }] })}\n\n`);
      res.end(`data: ${JSON.stringify({ error: "out of memory" })}\n\n`);
    });
    close = srv.close;
    await expect(collect(streamChat(profile(srv.url), [], { fetch }))).rejects.toThrow("out of memory");
  });

  it("stops when aborted", async () => {
    const srv = await startServer((_r, _b, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "first" } }] })}\n\n`);
      // Never finishes on its own.
    });
    close = srv.close;
    const controller = new AbortController();
    const seen: string[] = [];
    const run = (async () => {
      for await (const t of streamChat(profile(srv.url), [], { fetch, signal: controller.signal })) {
        seen.push(t);
        controller.abort();
      }
    })();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(seen).toEqual(["first"]);
  });
});

describe("streamChat truncation signal", () => {
  it("reports a reply the server cut at max tokens, and not one that finished", async () => {
    let n = 0;
    const srv = await startServer((_req, _body, res) => {
      const first = n++ === 0;
      streamReply(res, [first ? "Half a" : "Done."], first ? "length" : "stop");
    });
    close = srv.close;
    const cut = { value: false };
    expect(await collect(streamChat(profile(srv.url), [], { fetch, truncatedOut: cut }))).toBe("Half a");
    expect(cut.value).toBe(true);
    const finished = { value: false };
    expect(await collect(streamChat(profile(srv.url), [], { fetch, truncatedOut: finished }))).toBe("Done.");
    expect(finished.value).toBe(false);
  });
});
