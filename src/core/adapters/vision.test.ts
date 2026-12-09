import { describe, expect, it } from "vitest";
import { koboldVision, llamaCppVision, lmStudioVision, ollamaVision, readVision } from "./vision";

describe("vision support", () => {
  it("reads Ollama's capabilities", () => {
    expect(ollamaVision({ capabilities: ["completion", "vision"] })).toBe(true);
    expect(ollamaVision({ capabilities: ["completion", "tools"] })).toBe(false);
    expect(ollamaVision({ details: { families: ["llama", "clip"] } })).toBe(true);
    expect(ollamaVision(null)).toBeNull();
  });

  it("reads LM Studio's model list", () => {
    const list = {
      models: [
        { key: "gemma-3-12b", type: "llm", capabilities: { vision: true }, loaded_instances: [{ id: "gemma-3-12b" }] },
        { key: "mistral-nemo", type: "llm", capabilities: { vision: false }, loaded_instances: [] },
      ],
    };
    expect(lmStudioVision(list, "gemma-3-12b")).toBe(true);
    expect(lmStudioVision(list, "mistral-nemo")).toBe(false);
    // With one model loaded, a name LM Studio doesn't list means that one.
    expect(lmStudioVision(list, "local-model")).toBe(true);
    expect(lmStudioVision({ data: [{ id: "qwen2-vl", type: "vlm" }] }, "qwen2-vl")).toBe(true);
  });

  it("reads llama.cpp's and KoboldCpp's flags", () => {
    expect(llamaCppVision({ modalities: { vision: true } })).toBe(true);
    expect(llamaCppVision({ n_ctx: 4096 })).toBeNull();
    expect(koboldVision({ result: "KoboldCpp", vision: false })).toBe(false);
  });

  it("asks the server and never throws", async () => {
    const fetchFn = async (url: string) =>
      url.endsWith("/api/show") ? new Response(JSON.stringify({ capabilities: ["vision"] })) : new Response("", { status: 404 });
    expect(await readVision({ kind: "ollama", baseUrl: "http://127.0.0.1:11434/v1", model: "gemma3" }, fetchFn)).toBe(true);
    const failing = async () => {
      throw new Error("down");
    };
    expect(await readVision({ kind: "llamacpp", baseUrl: "http://127.0.0.1:8080/v1", model: "" }, failing)).toBeNull();
  });
});
