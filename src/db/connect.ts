import { invoke } from "@tauri-apps/api/core";
import Database from "@tauri-apps/plugin-sql";
import type { Db } from "./types";

/** Must match the database name the Rust side registers migrations for. */
export const DB_URL = "sqlite:laisee.db";

/**
 * Foreign keys are enforced: the plugin builds its pool with sqlx, which runs
 * PRAGMA foreign_keys = ON on every connection (src-tauri/src/db.rs sets it
 * explicitly for its own pool). The test database (src/test/sqlite.ts) turns
 * them on too, so ON DELETE rules behave the same in tests and in the app.
 */
export async function openDatabase(): Promise<Db> {
  const db = await Database.load(DB_URL);
  return {
    select: db.select.bind(db),
    execute: db.execute.bind(db),
    // The plugin has no transactions (see src-tauri/src/db.rs): the Rust
    // command runs the batch on one dedicated connection.
    transaction: async (statements: string[]) => {
      await invoke("db_transaction", { statements: statements.map((sql) => ({ sql })) });
    },
  };
}
