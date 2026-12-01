/**
 * The two calls the repository needs. The Tauri SQL plugin's Database matches
 * this shape, and tests use an in-memory SQLite with the same interface.
 * Parameters are written $1, $2, … in SQL.
 */
export interface Db {
  select<T>(sql: string, params?: unknown[]): Promise<T>;
  execute(sql: string, params?: unknown[]): Promise<unknown>;
}
