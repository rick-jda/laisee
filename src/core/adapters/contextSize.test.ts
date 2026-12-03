import { describe, expect, it } from "vitest";
import type { FetchLike } from "../types";
import { contextAdvice, readContextSize } from "./contextSize";

/** A fake server answering JSON by path. */
function server(routes: Record<string, unknown>): FetchLike & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (url: string) => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (!(path in routes)) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(routes[path]), { status: 200 });
  }) as FetchLike & { calls: string[] };
  fn.calls = calls;
  return fn;
}

const profile = (kind: "ollama" | "llamacpp" | "koboldcpp" | "lmstudio" | "custom", model = "m") => ({
  kind,
  baseUrl: "http://127.0.0.1:1234/v1",
  model,
});

describe("readContextSize", () => {
  it("reads Ollama's trained maximum, and notes that LAISEE sets the window", async () => {
    const f = server({ "/api/show": { model_info: { "general.architecture": "llama", "llama.context_length": 131072 } } });
    expect(await readContextSize(profile("ollama"), f)).toEqual({ max: 131072, setByApp: true });
  });

  it("reads llama.cpp's running window and trained maximum", async () => {
    const f = server({
      "/props": { default_generation_settings: { n_ctx: 4096 } },
      "/v1/models": { data: [{ id: "m", meta: { n_ctx_train: 32768 } }] },
    });
    expect(await readContextSize(profile("llamacpp"), f)).toEqual({ loaded: 4096, max: 32768 });
  });

  it("reads KoboldCpp's --contextsize", async () => {
    const f = server({ "/api/extra/true_max_context_length": { value: 8192 } });
    expect(await readContextSize(profile("koboldcpp"), f)).toEqual({ loaded: 8192 });
  });

  it("reads LM Studio's loaded instance for the chosen model", async () => {
    const f = server({
      "/api/v1/models": {
        models: [
          { key: "other", max_context_length: 8192, loaded_instances: [] },
          { key: "qwen", max_context_length: 262144, loaded_instances: [{ id: "qwen", config: { context_length: 16384 } }] },
        ],
      },
    });
    expect(await readContextSize(profile("lmstudio", "qwen"), f)).toEqual({ loaded: 16384, max: 262144 });
    expect(await readContextSize(profile("lmstudio", "other"), f)).toEqual({ loaded: undefined, max: 8192 });
  });

  it("returns null when the server doesn't say, or can't be reached", async () => {
    expect(await readContextSize(profile("koboldcpp"), server({}))).toBeNull();
    const down: FetchLike = async () => {
      throw new Error("refused");
    };
    expect(await readContextSize(profile("llamacpp"), down)).toBeNull();
    expect(await readContextSize(profile("custom"), down)).toBeNull();
  });
});

describe("contextAdvice", () => {
  it("warns when the setting is above what the server runs with, and suggests its value", () => {
    expect(contextAdvice(8192, { loaded: 4096 })).toMatchObject({ level: "high", suggest: 4096 });
    expect(contextAdvice(4096, { loaded: 16384 })).toMatchObject({ level: "low", suggest: 16384 });
    expect(contextAdvice(4096, { loaded: 4096 })).toMatchObject({ level: "ok" });
  });

  it("for Ollama only warns above the trained maximum", () => {
    expect(contextAdvice(8192, { max: 131072, setByApp: true })?.level).toBe("ok");
    expect(contextAdvice(65536, { max: 32768, setByApp: true })).toMatchObject({ level: "high", suggest: 32768 });
  });

  it("says nothing without a server answer", () => {
    expect(contextAdvice(8192, null)).toBeNull();
  });
});
