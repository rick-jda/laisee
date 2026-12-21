import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, memoryDb } from "../test/sqlite";
import { newId, Repo } from "./repo";
import { withFired, withQueued } from "../core/randomEvents";

const sql = (file: string) => readFileSync(new URL(`../../src-tauri/migrations/${file}`, import.meta.url), "utf8");

describe("Random Event cards in the database", () => {
  it("keeps every card's arc, trope and story links through the migration", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    for (const f of MIGRATIONS.slice(0, MIGRATIONS.indexOf("0031_random_events.sql"))) db.exec(sql(f));
    db.exec(`
      INSERT INTO characters (id, name, created_at, updated_at) VALUES ('ch', 'Mira', 1, 1);
      INSERT INTO stories (id, title, created_at, updated_at) VALUES ('s', 'Heist', 1, 1);
      INSERT INTO narrative_cards (id, type, title, content, activation, created_at, updated_at) VALUES ('loc', 'location', 'Harbor', 'Docks', 'current', 1, 1);
      INSERT INTO narrative_cards (id, type, title, content, activation, created_at, updated_at) VALUES ('g', 'genre', 'Noir', 'Rain', 'current', 1, 1);
      INSERT INTO narrative_cards (id, type, title, activation, created_at, updated_at, beats) VALUES ('a', 'arc', 'Arc', 'always', 1, 1, '[{"id":"b1","text":"Job."}]');
      INSERT INTO narrative_cards (id, type, title, activation, created_at, updated_at, targets, track) VALUES ('t', 'trope', 'Trope', 'always', 1, 1, '[{"id":"ch"}]', 1);
      INSERT INTO story_cards VALUES ('s', 'loc'), ('s', 'g'), ('s', 'a');
      INSERT INTO character_cards VALUES ('ch', 'g');
      UPDATE stories SET current_location_id = 'loc', current_genre_id = 'g' WHERE id = 's';
    `);
    db.exec(sql("0031_random_events.sql"));
    expect(db.prepare("SELECT card_id FROM story_cards ORDER BY card_id").all().map((r) => r.card_id)).toEqual(["a", "g", "loc"]);
    expect(db.prepare("SELECT card_id FROM character_cards").all()).toEqual([{ card_id: "g" }]);
    expect(db.prepare("SELECT current_location_id, current_genre_id FROM stories").get()).toEqual({ current_location_id: "loc", current_genre_id: "g" });
    expect(db.prepare("SELECT beats FROM narrative_cards WHERE id = 'a'").get()).toEqual({ beats: '[{"id":"b1","text":"Job."}]' });
    expect(db.prepare("SELECT targets, track, event FROM narrative_cards WHERE id = 't'").get()).toEqual({ targets: '[{"id":"ch"}]', track: 1, event: "" });
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'keep_%' OR name = 'narrative_cards_new'").all()).toEqual([]);
    db.exec("INSERT INTO narrative_cards (id, type, title, activation, created_at, updated_at) VALUES ('e', 'event', 'Ambush', 'always', 1, 1)");
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("saves an event's settings and a story's events state", async () => {
    let t = 0;
    const r = new Repo(memoryDb(), () => ++t);
    const story = await r.createStory("Road");
    const event = {
      id: newId(),
      type: "event" as const,
      title: "Bandit ambush",
      content: "Bandits attack.",
      activation: "always" as const,
      keywords: [],
      priority: 0,
      event: { chance: 45, locations: ["loc"], involved: ["ch"], repeatable: true },
    };
    await r.saveCard(event);
    expect((await r.listCards()).find((c) => c.id === event.id)).toMatchObject({ event: event.event });
    const plot = { events: withQueued(withFired({ gap: 5 }, "m1", event.id), event.id) };
    await r.updateStory(story.id, { plot });
    expect((await r.listStories())[0]!.plot).toEqual(plot);
  });
});
