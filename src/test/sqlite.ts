import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Db } from "../db/types";

/** An in-memory SQLite database with LMRP's migrations applied, for tests. */
export function memoryDb(): Db {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(readFileSync(new URL("../../src-tauri/migrations/0001_init.sql", import.meta.url), "utf8"));
  // The app writes $1, $2…; node:sqlite binds numbered ?1, ?2… positionally.
  const prep = (sql: string) => db.prepare(sql.replace(/\$(\d+)/g, "?$1"));
  return {
    async select<T>(sql: string, params: unknown[] = []) {
      return prep(sql).all(...(params as never[])) as T;
    },
    async execute(sql: string, params: unknown[] = []) {
      return prep(sql).run(...(params as never[]));
    },
  };
}
