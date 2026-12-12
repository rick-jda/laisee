import { describe, expect, it } from "vitest";
import type { ImportedCharacter } from "../core/cards/characterCard";
import { castCards, playerText } from "../core/storyCast";
import { memoryDb } from "../test/sqlite";
import { messageForms, Repo } from "./repo";

const setup = () => {
  let t = 0;
  const db = memoryDb();
  return { db, r: new Repo(db, () => ++t) };
};

const mira: ImportedCharacter = {
  spec: "v2",
  character: {
    name: "Mira Vell",
    description: "{{char}} keeps the lighthouse.",
    personality: "Dry.",
    scenario: "",
    firstMessage: "",
    alternateGreetings: [],
    exampleDialogue: "",
    systemPrompt: "",
    postHistoryInstructions: "",
    creatorNotes: "",
    creator: "",
    characterVersion: "",
    tags: [],
    avatar: "",
    sourceData: {},
  },
  lore: [],
};

describe("moving personas and NPC cards into Characters", () => {
  it("makes personas characters with the same id, and stories play as them", async () => {
    const { db, r } = setup();
    await db.execute(
      "INSERT INTO personas (id, name, description, avatar, expressions, created_at, sprite, sprites, sprite_frame, shots) VALUES ('p1', 'Ash', '{{user}} is a courier with a debt.', 'data:image/png;base64,AA', '[]', 1, '', '[]', '', '[]')",
    );
    const story = await r.createStory("Run");
    await db.execute("UPDATE stories SET persona_id = 'p1' WHERE id = $1", [story.id]);
    expect(await r.unifyCharacters()).toEqual({ personas: 1, npcs: 0 });
    const ash = await r.getCharacter("p1");
    expect(ash).toMatchObject({ name: "Ash", description: "{{char}} is a courier with a debt.", side: "{{char}} is a courier with a debt.", avatar: "data:image/png;base64,AA" });
    expect((await r.listStories())[0]!.personaId).toBe("p1");
    // The player's text is the persona's text, as before.
    expect(playerText(ash!)).toBe("{{user}} is a courier with a debt.");
    // Running again changes nothing, and a deleted one stays deleted on later runs.
    expect(await r.unifyCharacters()).toEqual({ personas: 0, npcs: 0 });
    await r.deleteCharacter("p1");
    expect((await r.listStories())[0]!.personaId).toBeNull();
    await r.unifyCharacters(false);
    expect(await r.getCharacter("p1")).toBeNull();
  });

  it("gives a linked NPC's text to its character's side version, and moves its moods and Forms", async () => {
    const { db, r } = setup();
    const c = await r.importCharacter(mira);
    const story = await r.createStory("Storm");
    const npc = { id: "n1", type: "npc" as const, title: "Mira Vell", content: "Mira, a dry lighthouse keeper.", activation: "always" as const, keywords: ["Mira Vell", "Mira", "lamp"], priority: 3, link: { kind: "character" as const, id: c.id, basis: "" } };
    await r.saveCard(npc);
    await r.setStoryCard(story.id, "n1", true);
    await r.updateStory(story.id, { moods: { n1: "angry" }, forms: { n1: "f1" } });
    await r.addMessage(story.id, "assistant", "Hi", null, "", { n1: "f1" });
    expect(await r.unifyCharacters()).toEqual({ personas: 0, npcs: 1 });
    expect((await r.getCharacter(c.id))!.side).toBe("Mira, a dry lighthouse keeper.");
    expect(await r.listCast(story.id)).toEqual([{ characterId: c.id, activation: "always", keywords: ["lamp"], priority: 3 }]);
    const s = (await r.listStories())[0]!;
    expect(s.moods).toEqual({ [c.id]: "angry" });
    expect(s.forms).toEqual({ [c.id]: "f1" });
    expect(messageForms((await r.listMessages(story.id))[0]!)).toEqual({ [c.id]: "f1" });
    // The card is gone from the library, kept in the backup table.
    expect(await r.listCards()).toEqual([]);
    expect(await db.select<{ id: string; story_ids: string }[]>("SELECT id, story_ids FROM npc_cards_before_characters")).toEqual([{ id: "n1", story_ids: JSON.stringify([story.id]) }]);
  });

  it("backs an NPC card up once when a run cut short starts again", async () => {
    const { db, r } = setup();
    await r.saveCard({ id: "n2", type: "npc", title: "Bram", content: "A ferryman.", activation: "keyword", keywords: ["Bram"], priority: 0 });
    // A run that backed the card up and stopped before deleting it.
    await db.execute("INSERT INTO npc_cards_before_characters (id, type, title, content, story_ids) SELECT id, type, title, content, '[]' FROM narrative_cards WHERE id = 'n2'");
    expect(await r.unifyCharacters()).toEqual({ personas: 0, npcs: 1 });
    expect(await db.select<{ id: string }[]>("SELECT id FROM npc_cards_before_characters")).toEqual([{ id: "n2" }]);
  });

  it("keeps a character's own side version over a linked NPC's text", async () => {
    const { r } = setup();
    const c = await r.importCharacter(mira);
    await r.saveCharacter({ ...c, side: "My own side text." });
    await r.saveCard({ id: "n1", type: "npc", title: "Mira Vell", content: "Trimmed.", activation: "keyword", keywords: [], priority: 0, link: { kind: "character", id: c.id, basis: "" } });
    await r.unifyCharacters();
    expect((await r.getCharacter(c.id))!.side).toBe("My own side text.");
  });

  it("makes a plain NPC card (or a separate copy) a character of its own, pictures and all", async () => {
    const { r } = setup();
    const wren = await r.importCharacter({ ...mira, character: { ...mira.character, name: "Wren" } });
    const story = await r.createStory("Docks", { characterId: wren.id });
    await r.saveCard({ id: "n2", type: "npc", title: "Tamsin Hale", content: "A smuggler fond of {{char}}.", activation: "keyword", keywords: ["Tamsin Hale", "Tamsin"], priority: 0, avatar: "data:image/png;base64,BB", sprite: "data:image/png;base64,CC" });
    await r.setStoryCard(story.id, "n2", true);
    await r.updateStory(story.id, { moods: { n2: "smug" } });
    await r.unifyCharacters();
    expect(await r.getCharacter("n2")).toMatchObject({ name: "Tamsin Hale", description: "A smuggler fond of Wren.", side: "A smuggler fond of Wren.", avatar: "data:image/png;base64,BB", sprite: "data:image/png;base64,CC", tags: ["npc"] });
    const cast = await r.listCast(story.id);
    expect(cast).toEqual([{ characterId: "n2", activation: "keyword", keywords: [], priority: 0 }]);
    // Same id, so the saved mood still applies.
    expect((await r.listStories())[0]!.moods).toEqual({ n2: "smug" });
    const [card] = castCards(cast, await r.listCharacters());
    expect(card).toMatchObject({ id: "n2", type: "npc", title: "Tamsin Hale", content: "A smuggler fond of Wren.", keywords: ["Tamsin Hale", "Tamsin"], cast: true, link: { kind: "character", id: "n2" } });
  });

  it("takes a character out of every story's cast when they're deleted", async () => {
    const { r } = setup();
    const c = await r.importCharacter(mira);
    const story = await r.createStory("Storm", { personaId: c.id });
    await r.saveCastEntry(story.id, { characterId: c.id, activation: "keyword", keywords: [], priority: 0 });
    await r.deleteCharacter(c.id);
    expect(await r.listCast(story.id)).toEqual([]);
  });

  it("keeps a main role and adds a new main's greetings to the opening", async () => {
    const { r } = setup();
    const a = await r.importCharacter({ ...mira, character: { ...mira.character, name: "Ana", firstMessage: "{{char}} waves.", alternateGreetings: [] } });
    const b = await r.importCharacter({ ...mira, character: { ...mira.character, name: "Ben", firstMessage: "{{char}} nods.", alternateGreetings: ["{{char}} yawns."] } });
    const story = await r.createStory("Two", { characterId: a.id });
    await r.saveCastEntry(story.id, { characterId: b.id, role: "main", activation: "always", keywords: [], priority: 0 });
    expect(await r.listCast(story.id)).toEqual([{ characterId: b.id, role: "main", activation: "always", keywords: [], priority: 0 }]);
    expect(await r.addMainGreetings(story.id, "Ana", b)).toBe(true);
    const [opening] = await r.listMessages(story.id);
    expect(opening!.swipes).toEqual(["Ana waves.", "Ben nods.", "Ben yawns."]);
    // Once the story has moved on, the opening stays as it is.
    await r.addMessage(story.id, "user", "Hi", opening!.id);
    expect(await r.addMainGreetings(story.id, "Ana", b)).toBe(false);
  });
});
