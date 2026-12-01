import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import type { FetchLike } from "./core/types";
import { openDatabase } from "./db/connect";
import { Repo } from "./db/repo";

/**
 * Model requests go through Tauri's HTTP plugin, which runs in Rust. That
 * avoids browser CORS limits, and its scope only allows loopback addresses.
 */
export const httpFetch: FetchLike = (url, init) => tauriFetch(url, init);

let repo: Promise<Repo> | undefined;
export function getRepo(): Promise<Repo> {
  repo ??= openDatabase().then((db) => new Repo(db));
  return repo;
}

/**
 * Asks the player where to save, then writes the file there. The app can only
 * write to a place picked in this dialog. Returns false if they cancel.
 */
export async function saveFile(defaultName: string, bytes: Uint8Array, filter: { name: string; extensions: string[] }): Promise<boolean> {
  const { save } = await import("@tauri-apps/plugin-dialog");
  const { writeFile } = await import("@tauri-apps/plugin-fs");
  const path = await save({ defaultPath: defaultName, filters: [filter] });
  if (!path) return false;
  await writeFile(path, bytes);
  return true;
}
