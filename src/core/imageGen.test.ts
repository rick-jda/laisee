import { describe, expect, it } from "vitest";
import {
  DEFAULT_NEGATIVE,
  cleanLook,
  expressionWords,
  generateImage,
  lookTurns,
  parseLook,
  readImageUrl,
  PLACE_STYLE,
  placePrompt,
  portraitPrompt,
  requestBody,
  testImageServer,
} from "./imageGen";
import type { FetchLike } from "./types";

type Call = { url: string; init?: RequestInit };

/** A pretend Draw Things API server. */
function mockServer(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  return { fetch, calls };
}

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

describe("testImageServer", () => {
  it("reads Draw Things' current model from GET /", async () => {
    const { fetch, calls } = mockServer(() => json({ model: "flux_1_schnell_q8p.ckpt", steps: 8, width: 512 }));
    await expect(testImageServer(fetch, "http://127.0.0.1:7860/")).resolves.toEqual({ model: "flux_1_schnell_q8p.ckpt" });
    expect(calls[0]!.url).toBe("http://127.0.0.1:7860/");
  });

  it("falls back to the Automatic1111 options endpoint", async () => {
    const { fetch } = mockServer((url) => (url.endsWith("/sdapi/v1/options") ? json({ sd_model_checkpoint: "sdxl.safetensors" }) : new Response("<html>", { status: 404 })));
    await expect(testImageServer(fetch, "http://localhost:7860")).resolves.toEqual({ model: "sdxl.safetensors" });
  });

  it("explains how to turn on the server when nothing answers", async () => {
    const { fetch } = mockServer(() => {
      throw new TypeError("error sending request: connection refused");
    });
    await expect(testImageServer(fetch, "http://127.0.0.1:7860")).rejects.toThrow(/turn on API Server/);
  });

  it("says so when the address isn't on this computer", async () => {
    const { fetch } = mockServer(() => {
      throw new Error("url not allowed on the configured scope: http://192.168.1.5:7860/");
    });
    await expect(testImageServer(fetch, "http://192.168.1.5:7860")).rejects.toThrow(/only reach picture servers on this computer/);
  });

  it("refuses an address off this computer before trying it", async () => {
    let called = false;
    const { fetch } = mockServer(() => {
      called = true;
      return json({});
    });
    await expect(testImageServer(fetch, "http://192.168.1.5:7860")).rejects.toThrow(/only reach picture servers on this computer/);
    expect(called).toBe(false);
  });

  it("asks for HTTP when something else answers", async () => {
    const { fetch } = mockServer(() => new Response("not json", { status: 200 }));
    await expect(testImageServer(fetch, "http://127.0.0.1:7860")).rejects.toThrow(/HTTP \(not gRPC\)/);
  });

  it("wants an http address", async () => {
    const { fetch } = mockServer(() => json({}));
    await expect(testImageServer(fetch, "127.0.0.1:7860")).rejects.toThrow(/http:\/\//);
  });
});

describe("readImageUrl", () => {
  it("keeps a local address and falls back to the default otherwise", () => {
    expect(readImageUrl(" http://localhost:7861 ")).toBe("http://localhost:7861");
    expect(readImageUrl("http://192.168.1.5:7860")).toBe("http://127.0.0.1:7860");
    expect(readImageUrl("")).toBe("http://127.0.0.1:7860");
    expect(readImageUrl(null)).toBe("http://127.0.0.1:7860");
  });
});

describe("generateImage", () => {
  it("posts a text-to-image request and returns a PNG data URL", async () => {
    const { fetch, calls } = mockServer(() => json({ images: ["iVBORw0KGgo="] }));
    const img = await generateImage(fetch, "http://127.0.0.1:7860", { prompt: "portrait, red hair", seed: 42 });
    expect(img).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(calls[0]!.url).toBe("http://127.0.0.1:7860/sdapi/v1/txt2img");
    expect(calls[0]!.init?.method).toBe("POST");
    const body = JSON.parse(String(calls[0]!.init?.body));
    expect(body).toMatchObject({ prompt: "portrait, red hair", seed: 42, negative_prompt: DEFAULT_NEGATIVE });
    // Model, size and steps come from the Draw Things app.
    expect(body).not.toHaveProperty("width");
    expect(body).not.toHaveProperty("steps");
    expect(body).not.toHaveProperty("model");
  });

  it("uses image-to-image when there is a starting picture", async () => {
    const { fetch, calls } = mockServer(() => json({ images: ["AAAA"] }));
    await generateImage(fetch, "http://127.0.0.1:7860", { prompt: "p", seed: 1, initImage: "data:image/png;base64,QUJD", strength: 0.5 });
    expect(calls[0]!.url).toBe("http://127.0.0.1:7860/sdapi/v1/img2img");
    const body = JSON.parse(String(calls[0]!.init?.body));
    expect(body.init_images).toEqual(["QUJD"]);
    expect(body.strength).toBe(0.5);
    expect(body.denoising_strength).toBe(0.5);
  });

  it("reports a server error with its text", async () => {
    const { fetch } = mockServer(() => new Response("No model loaded", { status: 500 }));
    await expect(generateImage(fetch, "http://127.0.0.1:7860", { prompt: "p", seed: 1 })).rejects.toThrow(/HTTP 500\): No model loaded/);
  });

  it("reports an answer with no picture", async () => {
    const { fetch } = mockServer(() => json({ images: [] }));
    await expect(generateImage(fetch, "http://127.0.0.1:7860", { prompt: "p", seed: 1 })).rejects.toThrow(/without a picture/);
  });

  it("passes the stop signal on", async () => {
    const ctl = new AbortController();
    const { fetch, calls } = mockServer(() => json({ images: ["AAAA"] }));
    await generateImage(fetch, "http://127.0.0.1:7860", { prompt: "p", seed: 1 }, ctl.signal);
    expect(calls[0]!.init?.signal).toBe(ctl.signal);
  });
});

describe("prompts", () => {
  it("builds style, look, then the expression", () => {
    expect(portraitPrompt({ style: "portrait", look: "red hair, green eyes", name: "Wren", expression: "veryangry" })).toBe(
      "portrait, red hair, green eyes, very angry expression, very angry face",
    );
  });

  it("asks for a neutral face for the main portrait", () => {
    expect(portraitPrompt({ style: "portrait", look: "red hair", name: "Wren" })).toBe("portrait, red hair, neutral expression, calm face");
  });

  it("names the character when there is no look yet", () => {
    expect(portraitPrompt({ style: "", look: " ", name: "Wren" })).toBe("a character named Wren, neutral expression, calm face");
  });

  it("splits joined keywords into words", () => {
    expect(expressionWords("slightlyhappy")).toBe("slightly happy");
    expect(expressionWords("deep_sorrow")).toBe("deep sorrow");
    expect(expressionWords("smug")).toBe("smug");
  });

  it("leaves the model and size out of the request body", () => {
    expect(Object.keys(requestBody({ prompt: "p", seed: 3 })).sort()).toEqual(["batch_count", "batch_size", "negative_prompt", "prompt", "seed"]);
  });
});

describe("looks", () => {
  it("keeps a stored look and seed", () => {
    expect(parseLook('{"prompt":"red hair","seed":7}')).toEqual({ prompt: "red hair", seed: 7 });
  });

  it("makes a seed for a new look", () => {
    const l = parseLook(null);
    expect(l.prompt).toBe("");
    expect(Number.isInteger(l.seed)).toBe(true);
  });

  it("tidies the model's tags", () => {
    expect(cleanLook("Appearance: young woman, long red hair,  green eyes.")).toBe("young woman, long red hair, green eyes");
    expect(cleanLook("- tall man\n- scar over left eye\n- grey cloak")).toBe("tall man, scar over left eye, grey cloak");
    expect(cleanLook('"short black hair, freckles"')).toBe("short black hair, freckles");
  });

  it("keeps long tag lists under the limit at a comma", () => {
    const long = Array.from({ length: 100 }, (_, i) => `tag${i}`).join(", ");
    const out = cleanLook(long);
    expect(out.length).toBeLessThanOrEqual(400);
    expect(out.endsWith(",")).toBe(false);
  });

  it("sends the card to the model", () => {
    const turns = lookTurns({ name: "Wren", description: "A fox-eared ranger with copper hair." });
    expect(turns[0]!.role).toBe("system");
    expect(turns[1]!.content).toContain("copper hair");
  });
});

describe("pictures of places", () => {
  it("keeps the style but drops its portrait-only tags", () => {
    const p = placePrompt({ style: "anime style, portrait, head and shoulders, looking at viewer, soft lighting", look: "pine forest, mist", name: "Forest" });
    expect(p).toBe(`anime style, soft lighting, ${PLACE_STYLE}, pine forest, mist`);
  });

  it("brings a variant to the front, and falls back to the name with no look", () => {
    expect(placePrompt({ style: "", look: "", name: "Forest", variant: "great tree" })).toBe(`${PLACE_STYLE}, Forest, great tree in the foreground, great tree`);
  });

  it("asks the model for a place's looks", () => {
    const turns = lookTurns({ name: "Forest", description: "Old pines." }, "place");
    expect(turns[0]!.content).toContain("location card");
    expect(turns[1]!.content).toContain("Place: Forest");
  });

  it("keeps a place's variant words in its look", () => {
    expect(parseLook('{"prompt":"x","seed":3,"words":{"greattree":"great tree","bad":4}}')).toEqual({ prompt: "x", seed: 3, words: { greattree: "great tree" } });
  });
});
