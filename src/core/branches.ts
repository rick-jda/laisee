/**
 * Branching chats. Every message records the one it follows (its parent), so
 * a story's messages form a tree: forking from a message gives it a second
 * child, and each path from the first message down is a branch. The chat
 * shows one branch at a time, the one that ends at the story's saved "leaf".
 *
 * Everything worked out from the chat (stage speakers, Forms, saved moods,
 * Dynamic Shots and their cooldowns, the prompt's history) reads the branch on
 * show, so it follows the branch by itself. The location and the chronicle are
 * stored apart from the messages, so they're tied to messages here.
 */

/** The parts of a message branching needs. Messages come oldest first. */
export interface BranchMessage {
  id: string;
  parentId: string | null;
}

/**
 * Each message's parent, tidied. The first message has none. A later message
 * with no parent, or one whose parent is gone, follows the message written
 * before it: before branching, deleting a message could leave the next one
 * without a parent, and the story was one line then.
 */
export function parentsOf(all: BranchMessage[]): Map<string, string | null> {
  const ids = new Set(all.map((m) => m.id));
  const parents = new Map<string, string | null>();
  all.forEach((m, i) => {
    if (i === 0) parents.set(m.id, null);
    else parents.set(m.id, m.parentId && ids.has(m.parentId) && m.parentId !== m.id ? m.parentId : all[i - 1]!.id);
  });
  return parents;
}

/** Each message's children, oldest first ("" holds the first message). */
export function childrenOf(all: BranchMessage[]): Map<string, string[]> {
  const kids = new Map<string, string[]>();
  for (const [id, parent] of parentsOf(all)) {
    const key = parent ?? "";
    kids.set(key, [...(kids.get(key) ?? []), id]);
  }
  return kids;
}

/** The branch that ends at a message: from the first message down to it. */
export function pathTo<T extends BranchMessage>(leafId: string, all: T[]): T[] {
  const parents = parentsOf(all);
  const byId = new Map(all.map((m) => [m.id, m]));
  const path: T[] = [];
  const seen = new Set<string>();
  let id: string | null | undefined = leafId;
  while (id && byId.has(id) && !seen.has(id)) {
    seen.add(id);
    path.push(byId.get(id)!);
    id = parents.get(id);
  }
  return path.reverse();
}

/** The newest message at or under a message: where its latest branch ends. */
export function newestUnder(id: string, all: BranchMessage[]): string {
  const kids = childrenOf(all);
  const order = new Map(all.map((m, i) => [m.id, i]));
  let best = id;
  const stack = [id];
  while (stack.length) {
    const at = stack.pop()!;
    if ((order.get(at) ?? -1) > (order.get(best) ?? -1)) best = at;
    stack.push(...(kids.get(at) ?? []));
  }
  return best;
}

/** The branch on show: the one ending at the saved leaf, or else the newest one. */
export function activePath<T extends BranchMessage>(all: T[], leafId: string | null): T[] {
  if (!all.length) return [];
  const leaf = leafId && all.some((m) => m.id === leafId) ? leafId : all.at(-1)!.id;
  return pathTo(leaf, all);
}

/** Where a message stands among the branches that split off at the message before it. */
export interface BranchSpot {
  /** 0-based place among its siblings, oldest first. */
  index: number;
  count: number;
  /** The sibling messages, oldest first, this one included. */
  siblings: string[];
}

/** A message's place among its siblings; count 1 means no fork here. */
export function branchSpot(id: string, all: BranchMessage[]): BranchSpot {
  const parent = parentsOf(all).get(id);
  const siblings = childrenOf(all).get(parent ?? "") ?? [id];
  return { index: Math.max(0, siblings.indexOf(id)), count: siblings.length, siblings };
}

/** How many branches the story has: one per message with no children. */
export function branchCount(all: BranchMessage[]): number {
  const kids = childrenOf(all);
  return all.filter((m) => !kids.get(m.id)?.length).length;
}

/** Settings key for the open branch of a story (the id of its last message). */
export const branchKey = (storyId: string) => `branchLeaf:${storyId}`;

/** Settings key for where the scene was along a story's branches (see sceneAlong). */
export const branchScenesKey = (storyId: string) => `branchScenes:${storyId}`;

/**
 * Where the scene was along a story's branches: each time the location
 * changes, the message the branch ended at gets the new location ("" stands
 * for before the first message). A message id maps to a location id, or "" for
 * no location.
 */
export type BranchScenes = Record<string, string>;

export function parseBranchScenes(raw: string | null): BranchScenes {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: BranchScenes = {};
    for (const [k, v] of Object.entries(parsed)) if (typeof v === "string") out[k] = v;
    return out;
  } catch {
    return {};
  }
}

/**
 * Notes a location change at the end of a branch. The first note also keeps
 * where the scene was before, so the story's earlier branches can go back to it.
 */
export function noteScene(scenes: BranchScenes, atId: string | null, from: string | null, to: string | null): BranchScenes {
  const next = { ...scenes };
  if (!Object.keys(next).length && atId) next[""] = from ?? "";
  next[atId ?? ""] = to ?? "";
  return next;
}

/**
 * The location at the end of a branch: the latest change noted along it, and
 * the message it was noted at (null for before the first message). undefined
 * when nothing was noted along it, so the story keeps the location it has.
 */
export function sceneAlong(path: BranchMessage[], scenes: BranchScenes): { locationId: string | null; atId: string | null } | undefined {
  for (let i = path.length - 1; i >= 0; i--) {
    const v = scenes[path[i]!.id];
    if (v !== undefined) return { locationId: v || null, atId: path[i]!.id };
  }
  if (scenes[""] !== undefined) return { locationId: scenes[""] || null, atId: null };
  return undefined;
}

/** Drops notes for messages that no longer exist. */
export function pruneScenes(scenes: BranchScenes, all: BranchMessage[]): BranchScenes {
  const ids = new Set(all.map((m) => m.id));
  return Object.fromEntries(Object.entries(scenes).filter(([k]) => k === "" || ids.has(k)));
}

/** The chronicle entries that belong to a branch. */
export function chronicleAlong<E extends { turn: number; messageId?: string; swipe?: number }>(entries: E[], path: (BranchMessage & { activeSwipe?: number })[]): E[] {
  const on = new Map(path.map((m) => [m.id, m.activeSwipe]));
  // An entry tied to no message (its message was gone when branching came in) counts by its turn.
  // One tied to a version of its reply counts only while that version is on show.
  return entries.filter((e) => {
    if (!e.messageId) return e.turn <= path.length;
    if (!on.has(e.messageId)) return false;
    const shown = on.get(e.messageId);
    return e.swipe === undefined || shown === undefined || shown === e.swipe;
  });
}
