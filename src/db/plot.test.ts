import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, memoryDb } from "../test/sqlite";
import { newId, Repo } from "./repo";
import { withBeat, withHold } from "../core/plot";

const sql = (file: string) => readFileSync(new URL(`../../src-tauri/migrations/${file}`, import.meta.url), "utf8");

describe("arc and trope cards in the database", () => {
  it("keeps every story's cards, character cards, location and genre through the migration", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    for (const f of MIGRATIONS.slice(0, MIGRATIONS.indexOf("0028_arcs_and_tropes.sql"))) db.exec(sql(f));
    db.exec(`
      INSERT INTO characters (id, name, created_at, updated_at) VALUES ('ch', 'Mira', 1, 1);
      INSERT INTO stories (id, title, created_at, updated_at) VALUES ('s', 'Heist', 1, 1);
      INSERT INTO narrative_cards (id, type, title, content, activation, created_at, updated_at, title_card, sequel_part, campaign_details)
        VALUES ('loc', 'location', 'Harbor', 'Docks', 'current', 1, 1, '{"style":"film"}', '', '[{"x":1}]');
      INSERT INTO narrative_cards (id, type, title, content, activation, created_at, updated_at) VALUES ('g', 'genre', 'Noir', 'Rain', 'current', 1, 1);
      INSERT INTO narrative_cards (id, type, title, content, activation, created_at, updated_at, sequel_part) VALUES ('r', 'lore', 'Recap', 'So far', 'always', 1, 1, 'recap');
      INSERT INTO story_cards VALUES ('s', 'loc'), ('s', 'g'), ('s', 'r');
      INSERT INTO character_cards VALUES ('ch', 'g');
      UPDATE stories SET current_location_id = 'loc', current_genre_id = 'g' WHERE id = 's';
    `);
    db.exec(sql("0028_arcs_and_tropes.sql"));
    expect(db.prepare("SELECT card_id FROM story_cards ORDER BY card_id").all().map((r) => r.card_id)).toEqual(["g", "loc", "r"]);
    expect(db.prepare("SELECT card_id FROM character_cards").all()).toEqual([{ card_id: "g" }]);
    expect(db.prepare("SELECT current_location_id, current_genre_id, plot FROM stories").get()).toEqual({ current_location_id: "loc", current_genre_id: "g", plot: "" });
    expect(db.prepare("SELECT title_card, campaign_details FROM narrative_cards WHERE id = 'loc'").get()).toEqual({ title_card: '{"style":"film"}', campaign_details: '[{"x":1}]' });
    expect(db.prepare("SELECT sequel_part FROM narrative_cards WHERE id = 'r'").get()).toEqual({ sequel_part: "recap" });
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'keep_%' OR name = 'narrative_cards_new'").all()).toEqual([]);
    db.exec("INSERT INTO narrative_cards (id, type, title, activation, created_at, updated_at) VALUES ('a', 'arc', 'Arc', 'always', 1, 1), ('t', 'trope', 'Trope', 'always', 1, 1)");
    db.exec("DELETE FROM narrative_cards WHERE id = 'g'");
    expect(db.prepare("SELECT current_genre_id FROM stories").get()).toEqual({ current_genre_id: null });
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("saves an arc's beats, a trope's targets and tracking, and a story's place in its arcs", async () => {
    let t = 0;
    const r = new Repo(memoryDb(), () => ++t);
    const story = await r.createStory("Crown");
    expect(story.plot).toEqual({});
    const arc = { id: newId(), type: "arc" as const, title: "Crown and Heart", content: "", activation: "always" as const, keywords: [], priority: 0, beats: [{ id: "b1", text: "Job." }, { id: "b2", text: "" }] };
    const trope = { id: newId(), type: "trope" as const, title: "Ice Queen", content: "Thaws.", activation: "always" as const, keywords: [], priority: 0, targets: [{ id: arc.id, beat: "b1" }], track: true };
    await r.saveCard(arc);
    await r.saveCard(trope);
    const cards = await r.listCards();
    expect(cards.find((c) => c.id === arc.id)).toMatchObject({ beats: arc.beats });
    expect(cards.find((c) => c.id === trope.id)).toMatchObject({ targets: trope.targets, track: true });
    const plot = withHold(withBeat({}, arc.id, "b1"), arc.id, true);
    await r.updateStory(story.id, { plot });
    expect((await r.listStories())[0]!.plot).toEqual(plot);
  });
});
