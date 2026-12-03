import { describe, expect, it } from "vitest";
import { memoryDb } from "../test/sqlite";
import { Repo } from "../db/repo";
import { NARRATOR_ID, NARRATOR_SYSTEM_PROMPT, PREVIOUS_NARRATOR_SYSTEM_PROMPTS, narratorCharacter, narratorFirst, storyCharacter } from "./narrator";
import { buildPrompt } from "./promptBuilder";
import { starterCharacter } from "./starter";

const repo = () => {
  let t = 1000;
  return new Repo(memoryDb(), () => ++t);
};

describe("Narrator", () => {
  it("is added once and keeps the player's edits", async () => {
    const r = repo();
    await r.ensureNarrator();
    const n = await r.getCharacter(NARRATOR_ID);
    expect(n?.name).toBe("Narrator");
    await r.saveCharacter({ ...n!, name: "Game Master", personality: "Grim." });
    await r.ensureNarrator();
    const chars = await r.listCharacters();
    expect(chars.filter((c) => c.id === NARRATOR_ID)).toHaveLength(1);
    expect(chars.find((c) => c.id === NARRATOR_ID)?.name).toBe("Game Master");
  });

  it("picks up the new built-in prompt only if it was never edited", async () => {
    const r = repo();
    await r.ensureNarrator();
    const n = await r.getCharacter(NARRATOR_ID);
    await r.saveCharacter({ ...n!, systemPrompt: PREVIOUS_NARRATOR_SYSTEM_PROMPTS[0]! });
    await r.ensureNarrator();
    expect((await r.getCharacter(NARRATOR_ID))?.systemPrompt).toBe(NARRATOR_SYSTEM_PROMPT);

    await r.saveCharacter({ ...n!, systemPrompt: "My own narrator." });
    await r.ensureNarrator();
    expect((await r.getCharacter(NARRATOR_ID))?.systemPrompt).toBe("My own narrator.");
  });

  it("can't be deleted", async () => {
    const r = repo();
    await r.ensureNarrator();
    await expect(r.deleteCharacter(NARRATOR_ID)).rejects.toThrow(/can't be deleted/);
    expect(await r.getCharacter(NARRATOR_ID)).not.toBeNull();
  });

  it("starts an empty story with no greeting or cards", async () => {
    const r = repo();
    await r.ensureNarrator();
    const story = await r.createStory("New story", { characterId: NARRATOR_ID });
    expect(story.characterId).toBe(NARRATOR_ID);
    expect(await r.listMessages(story.id)).toEqual([]);
    expect(await r.storyCardIds(story.id)).toEqual([]);
  });

  it("speaks for stories with no character, or whose character was deleted", async () => {
    const r = repo();
    await r.ensureNarrator();
    const wren = await r.importCharacter(starterCharacter());
    const story = await r.createStory("With Wren", { characterId: wren.id });
    let chars = await r.listCharacters();
    expect(storyCharacter(story.characterId, chars)?.id).toBe(wren.id);
    expect(storyCharacter(null, chars)?.id).toBe(NARRATOR_ID);

    await r.deleteCharacter(wren.id);
    chars = await r.listCharacters();
    const [after] = await r.listStories();
    expect(after?.characterId).toBeNull();
    expect(storyCharacter(after!.characterId, chars)?.id).toBe(NARRATOR_ID);
  });

  it("leaves stories with a character alone", async () => {
    const r = repo();
    await r.ensureNarrator();
    const wren = await r.importCharacter(starterCharacter());
    const story = await r.createStory("With Wren", { characterId: wren.id });
    expect(storyCharacter(story.characterId, await r.listCharacters())?.name).toBe("Wren");
    expect((await r.listMessages(story.id)).length).toBe(1);
  });

  it("sends its own narrator system prompt, with the player's name filled in", () => {
    const built = buildPrompt({
      character: narratorCharacter(),
      persona: { id: "p", name: "Ash", description: "A courier." },
      cards: [],
      currentLocationId: null,
      history: [{ role: "user", content: "I step off the train." }],
      authorNote: "",
      contextSize: 8192,
      maxTokens: 400,
    });
    const system = built.turns[0]!.content;
    expect(system).toMatch(/^You are the narrator/);
    expect(system).toContain("Ash is the main character");
    expect(system).toContain("## Narrator");
    expect(system).not.toContain("{{");
  });

  it("is listed first", () => {
    const n = narratorCharacter();
    const other = { ...n, id: "x", name: "Aaron" };
    expect(narratorFirst([other, n]).map((c) => c.id)).toEqual([NARRATOR_ID, "x"]);
  });
});
