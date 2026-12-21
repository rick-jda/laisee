import type { NarrativeCard } from "./cards/types";
import { matchesKeywords } from "./keywords";
import { parseEventsState, type EventsState } from "./randomEvents";

/**
 * Narrative Arc and Tropes cards: where each arc stands in a story, which
 * tropes are in play, and the prompt lines for both.
 *
 * An arc is an ordered list of beats. The story is always at one of them;
 * the prompt names it and the next one, as a direction to steer toward rather
 * than an order. The player moves on with "Beat reached" (the chronicle may
 * only suggest it), and "Hold on current beat" keeps the story where it is.
 *
 * A trope with no target is a light touch: its name and a few words go in a
 * short list sent with every reply, and the model uses it when it fits. A
 * trope aimed at cards (a character, a location, an arc's beat, a genre) is
 * sent in full only while all of them match, or while the player pins it.
 */

/** One beat of a Narrative Arc. */
export interface ArcBeat {
  id: string;
  text: string;
}

/** What a trope is aimed at: a character or card id, and for an arc, optionally one of its beats. */
export interface TropeTarget {
  id: string;
  /** For an arc target: the beat it applies in; none is any beat of the arc. */
  beat?: string;
}

/** Where one arc stands in a story. */
export interface ArcProgress {
  /** The current beat's id; a missing or deleted one means the first beat. */
  beat?: string;
  /** Hold on current beat: the prompt says to stay here instead of moving on. */
  hold?: boolean;
}

/** A trope's state in a story. */
export interface TropeProgress {
  /** How far a tracked trope has come, kept by the chronicle pass. */
  progress?: string;
  /** Pinned in the Scene pane: sent in full whatever its targets. */
  pinned?: boolean;
}

/** The chronicle thinks an arc's next beat has happened; the player decides. */
export interface BeatSuggestion {
  arc: string;
  beat: string;
}

/** A story's arcs and tropes (stories.plot). */
export interface PlotState {
  arcs?: Record<string, ArcProgress>;
  tropes?: Record<string, TropeProgress>;
  suggest?: BeatSuggestion;
  /** Random Event cards: which reply each happened with, the one asked for next, the quiet gap (see core/randomEvents). */
  events?: EventsState;
}

/** How long a tracked trope's progress note may be. */
export const PROGRESS_LIMIT = 200;
/** How long one beat may be. */
export const BEAT_LIMIT = 500;
/** A new arc starts with two empty beats. */
export const DEFAULT_BEATS = 2;

export function newBeat(id: string, text = ""): ArcBeat {
  return { id, text };
}

/** Reads stories.plot; anything unusable is dropped. */
export function parsePlot(raw: string | null | undefined): PlotState {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw) as unknown;
    if (!o || typeof o !== "object") return {};
    const p = o as Record<string, unknown>;
    const out: PlotState = {};
    const arcs = record(p.arcs, (v) => ({
      ...(typeof v.beat === "string" && v.beat ? { beat: v.beat } : {}),
      ...(v.hold === true ? { hold: true } : {}),
    }));
    const tropes = record(p.tropes, (v) => ({
      ...(typeof v.progress === "string" && v.progress.trim() ? { progress: v.progress.trim().slice(0, PROGRESS_LIMIT) } : {}),
      ...(v.pinned === true ? { pinned: true } : {}),
    }));
    if (Object.keys(arcs).length) out.arcs = arcs;
    if (Object.keys(tropes).length) out.tropes = tropes;
    const s = p.suggest as Record<string, unknown> | undefined;
    if (s && typeof s.arc === "string" && typeof s.beat === "string") out.suggest = { arc: s.arc, beat: s.beat };
    const events = parseEventsState(p.events);
    if (Object.keys(events).length) out.events = events;
    return out;
  } catch {
    return {};
  }
}

export function plotJson(p: PlotState): string {
  const clean = parsePlot(JSON.stringify(p));
  return Object.keys(clean).length ? JSON.stringify(clean) : "";
}

function record<T extends object>(v: unknown, map: (v: Record<string, unknown>) => T): Record<string, T> {
  const out: Record<string, T> = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (!x || typeof x !== "object") continue;
    const m = map(x as Record<string, unknown>);
    if (Object.keys(m).length) out[k] = m;
  }
  return out;
}

/** An arc's beats that have something written in them. */
export function filledBeats(card: Pick<NarrativeCard, "beats">): ArcBeat[] {
  return (card.beats ?? []).filter((b) => b.text.trim());
}

/** Where an arc stands: its current beat (counting only filled beats), the next one, and whether it's held. */
export function arcPosition(card: Pick<NarrativeCard, "id" | "beats">, plot: PlotState) {
  const beats = filledBeats(card);
  const state = plot.arcs?.[card.id] ?? {};
  const found = beats.findIndex((b) => b.id === state.beat);
  const index = beats.length ? Math.max(0, found) : -1;
  return {
    beats,
    index,
    current: beats[index] ?? null,
    next: beats[index + 1] ?? null,
    hold: Boolean(state.hold),
  };
}

/** The plot with one arc moved to a beat (and any suggestion about that arc cleared). */
export function withBeat(plot: PlotState, arcId: string, beat: string): PlotState {
  const arcs = { ...plot.arcs, [arcId]: { ...plot.arcs?.[arcId], beat } };
  const { suggest, ...rest } = plot;
  return { ...rest, arcs, ...(suggest && suggest.arc !== arcId ? { suggest } : {}) };
}

export function withHold(plot: PlotState, arcId: string, hold: boolean): PlotState {
  const cur = { ...plot.arcs?.[arcId] };
  if (hold) cur.hold = true;
  else delete cur.hold;
  const { suggest, ...rest } = plot;
  // Held, the arc isn't moving, so a pending suggestion for it goes.
  return { ...rest, arcs: { ...plot.arcs, [arcId]: cur }, ...(suggest && !(hold && suggest.arc === arcId) ? { suggest } : {}) };
}

export function withTrope(plot: PlotState, tropeId: string, patch: Partial<TropeProgress>): PlotState {
  const cur: TropeProgress = { ...plot.tropes?.[tropeId], ...patch };
  if (!cur.pinned) delete cur.pinned;
  if (!cur.progress?.trim()) delete cur.progress;
  return { ...plot, tropes: { ...plot.tropes, [tropeId]: cur } };
}

export function withoutSuggestion(plot: PlotState): PlotState {
  const { suggest: _, ...rest } = plot;
  return rest;
}

export const ARC_STEER =
  "Steer toward the next beat over the coming scenes. Let the player's detours and side scenes play out first; build to it naturally and never force it in a single reply.";
export const ARC_FINAL = "This is the arc's last beat: work toward it gently, without forcing it.";
export const ARC_HOLD = "Stay in this beat: let scenes play out here and don't move the story on to what comes after it.";

/** An arc's prompt section: the current beat and the next as a gentle direction, or the current one only while held. */
export function arcSection(card: Pick<NarrativeCard, "id" | "title" | "beats">, plot: PlotState): string {
  const { beats, index, current, next, hold } = arcPosition(card, plot);
  if (!current) return "";
  const of = `beat ${index + 1} of ${beats.length}`;
  const lines = [`## Story arc: ${card.title.trim() || "Untitled"}`, `Where the story is now (${of}): ${current.text.trim()}`];
  if (hold) lines.push(ARC_HOLD);
  else if (next) lines.push(`Next beat: ${next.text.trim()}`, ARC_STEER);
  else lines.push(ARC_FINAL);
  return lines.join("\n");
}

/** The few words a light-touch trope is listed with: its text's first sentence, cut short. */
export function tropeGist(content: string, max = 90): string {
  const first = content.trim().split(/\n/)[0]!.split(/(?<=[.!?])\s/)[0]!.trim();
  if (first.length <= max) return first;
  const cut = first.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 15)).trim()}…`;
}

/** What the prompt knows about the scene, to see whether a trope's targets match. */
export interface Scene {
  /** Characters and NPC cards in this reply's prompt: Mains, the player's character, side characters sent. */
  present: Set<string>;
  /** Names of characters a target may point at, by id, for a mention in the recent chat. */
  names: Record<string, string>;
  /** The recent chat, as scanned for keywords. */
  scanText: string;
  locationId: string | null;
  genreId: string | null;
  /** Active arcs in this story, by id, with their current beat's id. */
  arcBeats: Record<string, string | null>;
}

/** Whether one target matches the scene. A target that no longer exists never matches. */
export function targetMatches(t: TropeTarget, s: Scene): boolean {
  if (t.id in s.arcBeats) return !t.beat || s.arcBeats[t.id] === t.beat;
  if (t.id === s.locationId || t.id === s.genreId) return true;
  if (s.present.has(t.id)) return true;
  const name = s.names[t.id]?.trim();
  if (!name) return false;
  const first = name.split(/\s+/)[0]!;
  return matchesKeywords(s.scanText, first.length > 2 && first !== name ? [name, first] : [name]);
}

export type TropeMode = "full" | "light" | "waiting";

/** How a trope goes in this reply: in full (targets match, or pinned), as a line in the light-touch list (no targets), or not at all. */
export function tropeMode(card: Pick<NarrativeCard, "id" | "targets">, plot: PlotState, s: Scene): TropeMode {
  if (plot.tropes?.[card.id]?.pinned) return "full";
  const targets = card.targets ?? [];
  if (!targets.length) return "light";
  return targets.every((t) => targetMatches(t, s)) ? "full" : "waiting";
}

export const TROPES_LIGHT_INTRO = "## Tropes\nConventions this story uses. Bring one in only when the scene invites it; most replies need none.";

/** A trope sent in full, with its progress so far when it's tracked. */
export function tropeSection(card: Pick<NarrativeCard, "id" | "title" | "content" | "track">, plot: PlotState): string {
  const progress = card.track ? plot.tropes?.[card.id]?.progress : "";
  return [
    `## Trope: ${card.title.trim()}`,
    card.content.trim(),
    progress ? `Where it stands now: ${progress}` : "",
    "Let it shape this scene where it fits, gradually, without announcing it.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The light-touch list: each untargeted trope's name and a few words. */
export function lightTropes(cards: Pick<NarrativeCard, "id" | "title" | "content" | "track">[], plot: PlotState): string {
  if (!cards.length) return "";
  const line = (c: (typeof cards)[number]) => {
    const progress = c.track ? plot.tropes?.[c.id]?.progress : "";
    const gist = tropeGist(c.content);
    return `- ${c.title.trim()}${gist ? `: ${gist}` : ""}${progress ? ` (so far: ${progress})` : ""}`;
  };
  return [TROPES_LIGHT_INTRO, ...cards.map(line)].join("\n");
}

/** Clears a progress note the model wrote: one line, no quotes or label, within the limit. */
export function cleanProgress(text: string): string {
  const t = text
    .replace(/\s+/g, " ")
    .replace(/^(progress|so far|where it stands( now)?)\s*:\s*/i, "")
    .replace(/^["“]|["”]$/g, "")
    .trim();
  if (t.length <= PROGRESS_LIMIT) return t;
  const cut = t.slice(0, PROGRESS_LIMIT - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 120 ? cut.lastIndexOf(" ") : cut.length).trim()}…`;
}

/** Reads narrative_cards.beats. */
export function parseBeats(raw: string | null | undefined): ArcBeat[] {
  return jsonArray(raw).flatMap((b) => (typeof b.id === "string" && b.id ? [{ id: b.id, text: typeof b.text === "string" ? b.text : "" }] : []));
}

/** Reads narrative_cards.targets. */
export function parseTargets(raw: string | null | undefined): TropeTarget[] {
  return jsonArray(raw).flatMap((t) => (typeof t.id === "string" && t.id ? [{ id: t.id, ...(typeof t.beat === "string" && t.beat ? { beat: t.beat } : {}) }] : []));
}

function jsonArray(raw: string | null | undefined): Record<string, unknown>[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : [];
  } catch {
    return [];
  }
}
