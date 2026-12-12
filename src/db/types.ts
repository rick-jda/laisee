/**
 * The calls the repository needs. The Tauri SQL plugin's Database matches
 * this shape for select and execute, and tests use an in-memory SQLite with
 * the same interface. Parameters are written $1, $2, … in SQL.
 */
export interface Db {
  select<T>(sql: string, params?: unknown[]): Promise<T>;
  execute(sql: string, params?: unknown[]): Promise<unknown>;
  /**
   * Runs statements as one transaction: the first failure rolls them all
   * back. Values must already be inside the SQL text, escaped by the caller
   * (see repo.ts's lit()) — the transaction path carries no parameter binds.
   */
  transaction(statements: string[]): Promise<void>;
}
