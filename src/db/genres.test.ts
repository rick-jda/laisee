import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, memoryDb } from "../test/sqlite";
import { newId, Repo } from "./repo";

const sql = (file: string) => readFileSync(new URL(`../../src-tauri/migrations/${file}`, import.meta.url), "utf8");

describe("genre cards in the database", () => {
  it("keeps every story's cards, character cards and current location through the migration", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    const before = MIGRATIONS.slice(0, MIGRATIONS.indexOf("0015_genre_cards.sql"));
    for (const f of before) db.exec(sql(f));
    db.exec(`
      INSERT INTO characters (id, name, created_at, updated_at) VALUES ('ch', 'Mira', 1, 1);
      INSERT INTO stories (id, title, created_at, updated_at) VALUES ('s', 'Heist', 1, 1);
      INSERT INTO narrative_cards (id, type, title, content, activation, created_at, updated_at, avatar, shots)
        VALUES ('loc', 'location', 'Harbor', 'Docks', 'current', 1, 1, 'data:x', '[{"id":"1"}]');
      INSERT INTO narrative_cards (id, type, title, content, activation, created_at, updated_at) VALUES ('lore', 'lore', 'Guild', 'Rules', 'keyword', 1, 1);
      INSERT INTO story_cards VALUES ('s', 'loc'), ('s', 'lore');
      INSERT INTO character_cards VALUES ('ch', 'lore');
      UPDATE stories SET current_location_id = 'loc' WHERE id = 's';
    `);
    db.exec(sql("0015_genre_cards.sql"));
    expect(db.prepare("SELECT card_id FROM story_cards ORDER BY card_id").all().map((r) => r.card_id)).toEqual(["loc", "lore"]);
    expect(db.prepare("SELECT card_id FROM character_cards").all()).toEqual([{ card_id: "lore" }]);
    expect(db.prepare("SELECT current_location_id, current_genre_id FROM stories").get()).toEqual({ current_location_id: "loc", current_genre_id: null });
    expect(db.prepare("SELECT avatar, shots FROM narrative_cards WHERE id = 'loc'").get()).toEqual({ avatar: "data:x", shots: '[{"id":"1"}]' });
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'keep_%' OR name = 'narrative_cards_new'").all()).toEqual([]);
    // The new type is accepted, and foreign keys still point at the rebuilt table.
    db.exec("INSERT INTO narrative_cards (id, type, title, activation, created_at, updated_at) VALUES ('g', 'genre', 'Noir', 'current', 1, 1)");
    db.exec("UPDATE stories SET current_genre_id = 'g'");
    db.exec("DELETE FROM narrative_cards WHERE id = 'g'");
    expect(db.prepare("SELECT current_genre_id FROM stories").get()).toEqual({ current_genre_id: null });
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("saves, tracks and clears a story's current genre", async () => {
    let t = 0;
    const r = new Repo(memoryDb(), () => ++t);
    const story = await r.createStory("Heist");
    const noir = { id: newId(), type: "genre" as const, title: "Noir", content: "Rain.", activation: "current" as const, keywords: [], priority: 0 };
    await r.saveCard(noir);
    await r.setStoryCard(story.id, noir.id, true);
    await r.updateStory(story.id, { currentGenreId: noir.id });
    expect((await r.listStories())[0]!.currentGenreId).toBe(noir.id);
    expect((await r.listCards())[0]).toMatchObject({ type: "genre", title: "Noir" });
    await r.deleteCard(noir.id);
    expect((await r.listStories())[0]!.currentGenreId).toBeNull();
  });

  it("starts a character's story in the character's genre", async () => {
    let t = 0;
    const r = new Repo(memoryDb(), () => ++t);
    const mira = await r.importCharacter({
      spec: "v2",
      character: { name: "Mira", description: "", personality: "", scenario: "", firstMessage: "", alternateGreetings: [], exampleDialogue: "", systemPrompt: "", postHistoryInstructions: "", creatorNotes: "", creator: "", characterVersion: "", tags: [], avatar: "", sourceData: {} },
      lore: [{ type: "genre", title: "Noir", content: "Rain.", activation: "current", keywords: [], priority: 0 }],
    });
    const story = await r.createStory("Tavern", { characterId: mira.id });
    const [genre] = await r.listCards();
    expect(story.currentGenreId).toBe(genre!.id);
    expect((await r.listStories())[0]!.currentGenreId).toBe(genre!.id);
  });
});
