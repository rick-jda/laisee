import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MIGRATIONS } from "../test/sqlite";

const sql = (file: string) => readFileSync(new URL(`../../src-tauri/migrations/${file}`, import.meta.url), "utf8");

describe("migration 0018 (chronicle entries follow branches)", () => {
  it("ties older entries to the message at their turn", () => {
    const db = new DatabaseSync(":memory:");
    for (const f of MIGRATIONS.filter((f) => f < "0018")) db.exec(sql(f));
    db.exec(`INSERT INTO stories (id, title, created_at, updated_at) VALUES ('s', 'S', 1, 1)`);
    for (const [i, id] of ["m1", "m2", "m3", "m4"].entries()) {
      db.exec(`INSERT INTO messages (id, story_id, role, created_at) VALUES ('${id}', 's', '${i % 2 ? "assistant" : "user"}', ${10 + i})`);
    }
    db.exec(`INSERT INTO chronicle_entries (id, story_id, turn, summary, created_at) VALUES ('e2', 's', 2, 'x', 1), ('e4', 's', 4, 'y', 1), ('e9', 's', 9, 'z', 1)`);
    db.exec(sql("0018_chronicle_branches.sql"));
    const rows = db.prepare("SELECT id, message_id FROM chronicle_entries ORDER BY id").all();
    expect(rows.map((r) => ({ ...r }))).toEqual([
      { id: "e2", message_id: "m2" },
      { id: "e4", message_id: "m4" },
      { id: "e9", message_id: null },
    ]);
  });
});

describe("migration 0019 (chronicle upkeep)", () => {
  it("counts every version of every existing reply as read", () => {
    const db = new DatabaseSync(":memory:");
    for (const f of MIGRATIONS.filter((f) => f < "0019")) db.exec(sql(f));
    db.exec(`INSERT INTO stories (id, title, created_at, updated_at) VALUES ('s', 'S', 1, 1)`);
    db.exec(`INSERT INTO messages (id, story_id, role, swipes, created_at) VALUES ('u', 's', 'user', '["hi"]', 1), ('r', 's', 'assistant', '["a","b"]', 2)`);
    db.exec(sql("0019_chronicle_upkeep.sql"));
    const rows = db.prepare("SELECT message_id, swipe FROM chronicle_reads ORDER BY swipe").all();
    expect(rows.map((r) => ({ ...r }))).toEqual([
      { message_id: "r", swipe: 0 },
      { message_id: "r", swipe: 1 },
    ]);
  });
});
