import { describe, expect, it } from "vitest";
import type { Character } from "./cards/types";
import { buildPrompt, type PromptInput } from "./promptBuilder";
import { dataUrlBase64, limitPictures, ollamaMessages, openAiMessages, PICTURE_TOKENS } from "./pictures";

const pic = (n: number) => `data:image/jpeg;base64,PIC${n}`;

describe("limitPictures", () => {
  it("keeps the newest pictures and turns older ones into a note", () => {
    const out = limitPictures(
      [
        { role: "user", content: "Look at this.", images: [pic(1), pic(2)] },
        { role: "assistant", content: "Nice." },
        { role: "user", content: "And these.", images: [pic(3), pic(4)] },
      ],
      { max: 3 },
    );
    expect(out[0]).toEqual({ role: "user", content: "[{{user}} showed a picture here.]\nLook at this.", images: [pic(2)] });
    expect(out[1]).toEqual({ role: "assistant", content: "Nice." });
    expect(out[2]).toEqual({ role: "user", content: "And these.", images: [pic(3), pic(4)] });
  });

  it("notes every picture when the model can't see them", () => {
    const out = limitPictures([{ role: "user", content: "", images: [pic(1)] }], { see: false });
    expect(out[0]).toEqual({ role: "user", content: "[{{user}} showed a picture here, but you can't see it.]" });
  });
});

describe("picture message formats", () => {
  const turns = [
    { role: "system", content: "Sys" },
    { role: "user", content: "What is this?", images: [pic(1)] },
  ];
  it("sends OpenAI-style content parts only for turns with pictures", () => {
    expect(openAiMessages(turns)).toEqual([
      { role: "system", content: "Sys" },
      { role: "user", content: [{ type: "text", text: "What is this?" }, { type: "image_url", image_url: { url: pic(1) } }] },
    ]);
  });
  it("sends Ollama an images list of bare base64", () => {
    expect(ollamaMessages(turns)).toEqual([
      { role: "system", content: "Sys" },
      { role: "user", content: "What is this?", images: ["PIC1"] },
    ]);
    expect(dataUrlBase64("plain")).toBe("plain");
  });
});

const character = { id: "c", name: "Mira", description: "", personality: "", scenario: "", firstMessage: "", alternateGreetings: [], exampleDialogue: "", systemPrompt: "", postHistoryInstructions: "", creatorNotes: "", creator: "", characterVersion: "", tags: [], avatar: "", sourceData: {} } as Character;
const base = (over: Partial<PromptInput> = {}): PromptInput => ({
  character,
  persona: { id: "p", name: "Ash", description: "" },
  cards: [],
  currentLocationId: null,
  history: [],
  authorNote: "",
  contextSize: 100_000,
  maxTokens: 500,
  countTokens: (s) => s.length,
  ...over,
});

describe("buildPrompt with pictures", () => {
  it("sends a message's pictures with its turn, even with no text", () => {
    const r = buildPrompt(base({ history: [{ role: "assistant", content: "Hello." }, { role: "user", content: "", images: [pic(1)] }] }));
    const last = r.turns.at(-1)!;
    expect(last.role).toBe("user");
    expect(last.images).toEqual([pic(1)]);
    expect(r.sections.some((s) => s.name.includes("1 picture"))).toBe(true);
  });

  it("names Ash in the note for a model without vision, and sends no pictures", () => {
    const r = buildPrompt(base({ pictures: false, history: [{ role: "user", content: "Look.", images: [pic(1)] }] }));
    expect(r.turns.some((t) => t.images)).toBe(false);
    expect(r.turns.at(-1)!.content).toContain("[Ash showed a picture here, but you can't see it.]");
  });

  it("counts pictures against the context, dropping old messages first", () => {
    const history = [
      { role: "user" as const, content: "Old line." },
      { role: "assistant" as const, content: "Old reply." },
      { role: "user" as const, content: "Look.", images: [pic(1)] },
    ];
    const roomy = buildPrompt(base({ history }));
    expect(roomy.historyIncluded).toBe(3);
    // Just room for the system prompt, notes and the newest message with its picture.
    const tight = buildPrompt(base({ history, contextSize: roomy.totalTokens - "Old line.".length - 1 + 500 }));
    expect(tight.historyIncluded).toBeLessThan(3);
    expect(tight.turns.at(-1)!.images).toEqual([pic(1)]);
    expect(roomy.totalTokens).toBeGreaterThan(PICTURE_TOKENS);
  });

  it("keeps pictures out of the model's own turns when impersonating", () => {
    const r = buildPrompt(base({ impersonate: "[Write Ash's next turn.]", history: [{ role: "user", content: "Look.", images: [pic(1)] }, { role: "assistant", content: "Oh!" }] }));
    expect(r.turns.some((t) => t.images)).toBe(false);
  });
});
