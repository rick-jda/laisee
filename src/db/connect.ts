import Database from "@tauri-apps/plugin-sql";
import type { Db } from "./types";

/** Must match the database name the Rust side registers migrations for. */
export const DB_URL = "sqlite:laisee.db";

export async function openDatabase(): Promise<Db> {
  return Database.load(DB_URL);
}
