import type { DynamicShot, Expression } from "./cards/types";
import { MAX_SHOTS } from "./dynamicShots";
import { expressionKeyword, MAX_EXPRESSIONS } from "./expressions";

/**
 * "Import from another form": copying expressions, sprites or Dynamic Shots
 * from a character's default form or one of its Forms into another. Copies
 * become the target's own; nothing stays linked.
 */

/** What an import did: the new list, how many were added or replaced, and how many didn't fit. */
export interface ImportResult<T> {
  next: T[];
  added: number;
  replaced: number;
  skipped: number;
}

/**
 * Pictures (expressions or sprites) copied into a list: one with a keyword the
 * list already has replaces that picture (keeping its place), others are added
 * at the end, up to MAX_EXPRESSIONS. Framing, lighting and "also matches" words
 * come along with each picture.
 */
export function importPictures(target: Expression[], picked: Expression[]): ImportResult<Expression> {
  const next = target.map((e) => ({ ...e }));
  let added = 0;
  let replaced = 0;
  let skipped = 0;
  for (const p of picked) {
    const k = expressionKeyword(p.name);
    if (!k || !p.image) continue;
    const copy: Expression = { ...p, name: k, ...(p.also ? { also: [...p.also] } : {}) };
    const at = next.findIndex((e) => expressionKeyword(e.name) === k);
    if (at >= 0) {
      next[at] = copy;
      replaced++;
    } else if (next.length < MAX_EXPRESSIONS) {
      next.push(copy);
      added++;
    } else skipped++;
  }
  return { next, added, replaced, skipped };
}

/**
 * Shots copied into a list, each with a new id (so the copy and the original
 * are separate shots with their own cooldowns), up to MAX_SHOTS. A shot the
 * list already holds a copy of with the same picture and name isn't added twice.
 */
export function importShots(target: DynamicShot[], picked: DynamicShot[], makeId: () => string): ImportResult<DynamicShot> {
  const next = [...target];
  let added = 0;
  let skipped = 0;
  for (const s of picked) {
    if (next.some((t) => t.image === s.image && t.name === s.name)) continue;
    if (next.length >= MAX_SHOTS) {
      skipped++;
      continue;
    }
    next.push({ ...s, id: makeId(), keywords: [...s.keywords], ...(s.focus ? { focus: { ...s.focus } } : {}) });
    added++;
  }
  return { next, added, replaced: 0, skipped };
}

/** The notice after an import: "Imported 3 sprites, replaced 1." */
export function importNotice(r: ImportResult<unknown>, word: string, extra?: string): string {
  const plural = (n: number) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const parts = [r.added ? `imported ${plural(r.added)}` : "", r.replaced ? `replaced ${plural(r.replaced)} with the same keyword` : "", extra ?? ""].filter(Boolean);
  const head = parts.length ? parts.join(", ") : `nothing new to import (those ${word}s are already here)`;
  const tail = r.skipped ? ` ${r.skipped} didn't fit: that's the most a form can hold.` : "";
  return `${head.replace(/^./, (c) => c.toUpperCase())}.${tail}`;
}
