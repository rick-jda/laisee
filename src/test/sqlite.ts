import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Db } from "../db/types";

/** Keep in step with the list in src-tauri/src/lib.rs. */
export const MIGRATIONS = ["0001_init.sql", "0002_characters_and_cards.sql", "0003_chronicle.sql", "0004_tone_and_mood.sql", "0005_rename_to_laisee.sql", "0006_expressions.sql", "0007_persona_portraits.sql", "0008_linked_npcs.sql", "0009_sprites.sql", "0010_thoughts_focus.sql", "0011_forms.sql", "0012_sprite_lighting.sql", "0013_sprite_framing.sql", "0014_dynamic_shots.sql", "0015_genre_cards.sql", "0016_side_character_mode.sql", "0017_unified_characters.sql", "0018_chronicle_branches.sql", "0019_chronicle_upkeep.sql", "0020_samplers.sql", "0021_core_sprites.sql", "0022_campaign_details.sql", "0023_card_campaign_details.sql", "0024_sequels.sql", "0025_point_of_view.sql", "0026_title_cards.sql", "0027_sequel_parts.sql", "0028_arcs_and_tropes.sql", "0029_lookup_indexes.sql", "0030_scene_sheets.sql", "0031_random_events.sql"];

/** An in-memory SQLite database with LAISEE's migrations applied, for tests. */
export function memoryDb(): Db {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of MIGRATIONS) {
    db.exec(readFileSync(new URL(`../../src-tauri/migrations/${file}`, import.meta.url), "utf8"));
  }
  // The app writes $1, $2…; node:sqlite binds numbered ?1, ?2… positionally.
  const prep = (sql: string) => db.prepare(sql.replace(/\$(\d+)/g, "?$1"));
  return {
    async select<T>(sql: string, params: unknown[] = []) {
      return prep(sql).all(...(params as never[])) as T;
    },
    async execute(sql: string, params: unknown[] = []) {
      return prep(sql).run(...(params as never[]));
    },
    async transaction(statements: string[]) {
      db.exec("BEGIN");
      try {
        for (const sql of statements) prep(sql).run();
        db.exec("COMMIT");
      } catch (err) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // The failed statement already ended the transaction.
        }
        throw err;
      }
    },
  };
}
