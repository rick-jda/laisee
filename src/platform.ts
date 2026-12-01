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
