import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The window may run any SQL (sql:allow-execute in src-tauri/capabilities/default.json),
 * so all SQL is kept in one place that can be checked for injection: repo.ts binds
 * every value as a $n parameter, and connect.ts only opens the database.
 */
const ALLOWED = new Set(["src/db/repo.ts", "src/db/connect.ts"]);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "test" ? [] : sources(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

describe("SQL stays in the repository", () => {
  it("only repo.ts and connect.ts touch the database", () => {
    const root = join(__dirname, "..", "..");
    const offenders = sources(join(root, "src"))
      .map((p) => relative(root, p).replaceAll("\\", "/"))
      .filter((p) => !ALLOWED.has(p))
      .filter((p) => {
        const text = readFileSync(join(root, p), "utf8");
        return /@tauri-apps\/plugin-sql|db_transaction|\bdb\.(execute|select|transaction)\(/.test(text);
      });
    expect(offenders).toEqual([]);
  });
});
