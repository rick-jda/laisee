import type { NarrativeCard } from "./cards/types";
import type { Role } from "./types";

/**
 * Random Event cards: a setpiece, scene or other event the player would like
 * to happen at some point, left to chance instead of steered toward.
 *
 * The roll happens once for each new reply (a reply to the player's turn, a
 * Continue that moves the scene on, or a Theater turn), never for a reroll:
 * a reroll keeps the event its reply was rolled with, so rerolling can't be
 * used to fish for one or to lose one by accident ("Reroll without it" in the
 * Scene pane drops it on purpose). Each event has its own chance; when several
 * come up at once one of them is picked, so a reply never carries two. After
 * an event, a few quiet replies must pass before the next can happen (the
 * story's "gap", 3 by default).
 *
 * Which reply each event happened with is kept by message id in the story's
 * plot state, so branches and deleted replies sort themselves out: only the
 * replies on the branch on show count, for the gap and for an event that
 * can't repeat.
 */

/** A Random Event card's settings (narrative_cards.event). */
export interface EventSettings {
  /** Chance of happening on each eligible reply, in percent. */
  chance: number;
  /** Location cards it may happen at; none is anywhere. */
  locations: string[];
  /** Characters it involves, by id. */
  involved: string[];
  /** Whether it can happen again once it has. */
  repeatable: boolean;
}

/** A story's Random Event state (part of stories.plot, see core/plot). */
export interface EventsState {
  /** The event each reply was rolled with, by message id. */
  fired?: Record<string, string>;
  /** "Next reply": an event the player asked for, used by the next reply or reroll whatever its chance. */
  queued?: string;
  /** Quiet replies needed after an event before another can happen. */
  gap?: number;
}

export const DEFAULT_CHANCE = 30;
export const DEFAULT_GAP = 3;
export const MAX_GAP = 50;

export const DEFAULT_EVENT: EventSettings = { chance: DEFAULT_CHANCE, locations: [], involved: [], repeatable: false };

/** A card's settings, with the defaults for anything missing. */
export function eventSettings(card: Pick<NarrativeCard, "event">): EventSettings {
  return card.event ?? DEFAULT_EVENT;
}

export function clampChance(n: number): number {
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : DEFAULT_CHANCE;
}

export function clampGap(n: number): number {
  return Number.isFinite(n) ? Math.min(MAX_GAP, Math.max(0, Math.round(n))) : DEFAULT_GAP;
}

/** Reads narrative_cards.event; anything unusable falls back to the defaults. */
export function parseEventSettings(raw: string | null | undefined): EventSettings {
  if (!raw) return { ...DEFAULT_EVENT };
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (!o || typeof o !== "object") return { ...DEFAULT_EVENT };
    const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && !!x))] : []);
    return {
      chance: typeof o.chance === "number" ? clampChance(o.chance) : DEFAULT_CHANCE,
      locations: ids(o.locations),
      involved: ids(o.involved),
      repeatable: o.repeatable === true,
    };
  } catch {
    return { ...DEFAULT_EVENT };
  }
}

export function eventSettingsJson(s: EventSettings | undefined): string {
  const e = s ?? DEFAULT_EVENT;
  return JSON.stringify({ chance: clampChance(e.chance), locations: [...new Set(e.locations.filter(Boolean))], involved: [...new Set(e.involved.filter(Boolean))], repeatable: e.repeatable });
}

/** Reads the events part of stories.plot; anything unusable is dropped. */
export function parseEventsState(v: unknown): EventsState {
  if (!v || typeof v !== "object") return {};
  const o = v as Record<string, unknown>;
  const out: EventsState = {};
  if (o.fired && typeof o.fired === "object") {
    const fired: Record<string, string> = {};
    for (const [k, x] of Object.entries(o.fired as Record<string, unknown>)) if (k && typeof x === "string" && x) fired[k] = x;
    if (Object.keys(fired).length) out.fired = fired;
  }
  if (typeof o.queued === "string" && o.queued) out.queued = o.queued;
  if (typeof o.gap === "number" && Number.isFinite(o.gap)) out.gap = clampGap(o.gap);
  return out;
}

/** What the roll needs to know about the story as it stands. */
export interface EventScene {
  events: EventsState;
  /** The messages on the branch on show, oldest first, not counting the reply being written. */
  branch: { id: string; role: Role }[];
  /** The story's current location card, if any. */
  locationId: string | null;
}

export type EventStatus =
  /** Can happen with the next reply, at its chance. */
  | "ready"
  /** The story isn't at one of its locations. */
  | "elsewhere"
  /** It has happened on this branch and isn't repeatable. */
  | "done"
  /** Another event happened too recently. */
  | "resting"
  /** The player asked for it with the next reply. */
  | "queued";

/** The events that happened on this branch, newest last, with the reply each happened on. */
export function firedOnBranch(scene: Pick<EventScene, "events" | "branch">): { messageId: string; eventId: string; index: number }[] {
  const fired = scene.events.fired ?? {};
  return scene.branch.flatMap((m, index) => (fired[m.id] ? [{ messageId: m.id, eventId: fired[m.id]!, index }] : []));
}

/** Replies since the last event on this branch; none yet is as many as there are. */
export function quietReplies(scene: Pick<EventScene, "events" | "branch">): number {
  const last = firedOnBranch(scene).at(-1);
  if (!last) return Infinity;
  return scene.branch.slice(last.index + 1).filter((m) => m.role === "assistant").length;
}

/** Whether a card can happen at the story's current location. */
export function atLocation(card: Pick<NarrativeCard, "event">, locationId: string | null): boolean {
  const { locations } = eventSettings(card);
  return !locations.length || (!!locationId && locations.includes(locationId));
}

/** Where an event stands for the next reply. */
export function eventStatus(card: Pick<NarrativeCard, "id" | "event">, scene: EventScene): EventStatus {
  if (scene.events.queued === card.id) return "queued";
  const s = eventSettings(card);
  if (!s.repeatable && firedOnBranch(scene).some((f) => f.eventId === card.id)) return "done";
  if (!atLocation(card, scene.locationId)) return "elsewhere";
  if (quietReplies(scene) < (scene.events.gap ?? DEFAULT_GAP)) return "resting";
  return "ready";
}

/**
 * Rolls for the next reply: the queued event if the player asked for one;
 * otherwise each ready event at its own chance, and one of those that came up,
 * picked at random. `rng` returns a number in [0, 1).
 */
export function rollEvent(cards: Pick<NarrativeCard, "id" | "event">[], scene: EventScene, rng: () => number = Math.random): string | null {
  const queued = scene.events.queued ? cards.find((c) => c.id === scene.events.queued) : undefined;
  if (queued) return queued.id;
  const hits = cards.filter((c) => eventStatus(c, scene) === "ready" && rng() * 100 < eventSettings(c).chance);
  if (!hits.length) return null;
  return hits[Math.min(hits.length - 1, Math.floor(rng() * hits.length))]!.id;
}

/** The events state with one reply's event noted (and a queued event used up). */
export function withFired(events: EventsState, messageId: string, eventId: string): EventsState {
  const { queued, ...rest } = events;
  return { ...rest, fired: { ...events.fired, [messageId]: eventId }, ...(queued && queued !== eventId ? { queued } : {}) };
}

/** The events state with one reply's event dropped, so a reroll of it comes without one. */
export function withoutFired(events: EventsState, messageId: string): EventsState {
  const { [messageId]: _, ...fired } = events.fired ?? {};
  const { fired: __, ...rest } = events;
  return { ...rest, ...(Object.keys(fired).length ? { fired } : {}) };
}

export function withQueued(events: EventsState, eventId: string | null): EventsState {
  const { queued: _, ...rest } = events;
  return { ...rest, ...(eventId ? { queued: eventId } : {}) };
}

/** Forgets replies that no longer exist on any branch. */
export function pruneFired(events: EventsState, messageIds: Set<string>): EventsState {
  if (!events.fired) return events;
  const fired = Object.fromEntries(Object.entries(events.fired).filter(([k]) => messageIds.has(k)));
  const { fired: _, ...rest } = events;
  return { ...rest, ...(Object.keys(fired).length ? { fired } : {}) };
}

/** Someone an event involves, as the prompt names them; `about` is for someone the story hasn't met yet. */
export interface EventPerson {
  id: string;
  name: string;
  about?: string;
}

/** An event as it goes into one reply's prompt. */
export interface EventForPrompt {
  title: string;
  text: string;
  involved: EventPerson[];
}

export const EVENT_ADAPT =
  "Fit it to the scene as it stands (where everyone is, what they're doing, what just happened) so it makes sense here; shape its details (how many, how prepared, what they want) to the moment rather than copying them. Start it in this reply; it needn't be resolved in one.";

/** The line that goes with the newest message for the reply an event happens in. */
export function eventNote(e: EventForPrompt): string {
  const who = e.involved.map((p) => (p.about ? `${p.name} (new to the story: ${p.about})` : p.name));
  return [`Random event: ${e.text.trim()}`, who.length ? `It involves ${who.join(", ")}.` : "", EVENT_ADAPT].filter(Boolean).join(" ");
}
