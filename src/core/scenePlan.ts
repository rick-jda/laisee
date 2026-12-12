/**
 * Scene plans: the mode's planning pass — the design's "sketch before
 * writing", placed at scene boundaries instead of per turn (per-turn planning
 * doubles the latency of a mode whose point is watching, and refining a bad
 * sketch polishes the structure rather than fixing it).
 *
 * One planning call fires when a scene starts or the location shifts. It
 * drafts the rough arc under the heat setting — escalation curve, key beats,
 * a wind-down point — and the draft lands as the story's always-sent plan
 * card, steering every later turn through the card pipeline and giving the
 * staging check one of its criteria. The pass is background by design: it
 * never blocks the scene, and a failed or skipped plan just means the scene
 * proceeds on its directives alone, which is the mode's standing fallback.
 */

import type { ChatTurn } from "./types";

/**
 * The plan card's title, and therefore how the story's plan is found: the
 * attached card with this title. A convention, not a column — the mode's
 * zero-migrations promise keeps the schema out of it.
 */
export const SCENE_PLAN_TITLE = "Scene plan";

/** The longest plan kept: an arc in a few sentences, not a novella. */
const MAX_PLAN = 800;

export interface ScenePlanInput {
  charName: string;
  /** The location the scene stands in, when it has one. */
  locationTitle?: string;
  /** The heat level's directive line — the arc is drafted under it. */
  heatLine: string;
  /** Why the plan is being written: the scene is starting, or it just moved. */
  reason: "opening" | "move";
  /** The scene's recent exchange, rendered oldest first, capped by the caller. */
  recent: string;
}

/**
 * The planning pass's prompt. The plan is deliberately not the story: a few
 * sentences the later turns steer by, drafted under the heat and placed
 * either at the start (plan from what the scene carries) or after a move
 * (earlier beats are history).
 */
export function scenePlanTurns(input: ScenePlanInput): ChatTurn[] {
  const { charName, locationTitle, heatLine, reason, recent } = input;
  const reasonLine =
    reason === "move"
      ? "The scene has just moved to a new place: earlier beats are history; plan the new scene's arc from here."
      : "The scene is just starting: plan from the exchange below and the premise it carries.";
  const locationLine = locationTitle?.trim() ? `The scene stands in: ${locationTitle.trim()}.` : "";
  const system = [
    "## Scene plan",
    `You draft the rough arc of a scene in an interactive story between ${charName} and the player. ${reasonLine}`,
    "The plan is not the story: it is a few sentences the later turns steer by — where the scene escalates toward, the key beats it should pass through, and a wind-down point. Draft it under the scene's heat.",
    heatLine.trim(),
    locationLine,
    "Write plain prose — no headings, no bullets, no quotes around it, nothing else.",
  ]
    .filter(Boolean)
    .join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: `The scene so far, oldest first:\n"""\n${recent}\n"""\nWrite the plan.` },
  ];
}

/**
 * Tidies what the planning pass wrote into a card's content: reasoning
 * blocks and stray formatting out, the length capped at a sentence boundary
 * when it can. Empty in, empty out — a pass with nothing to say lands no
 * card at all.
 */
export function tidyScenePlan(raw: string): string {
  let t = (raw ?? "").trim();
  if (!t) return "";
  // The last sentence end within the cap, when there is one: a plan cut
  // mid-sentence teaches the scene a half-thought.
  if (t.length > MAX_PLAN) {
    const within = t.slice(0, MAX_PLAN);
    const at = Math.max(within.lastIndexOf(". "), within.lastIndexOf("! "), within.lastIndexOf("? "));
    t = at > MAX_PLAN * 0.5 ? within.slice(0, at + 1) : `${within.slice(0, MAX_PLAN - 1).trimEnd()}…`;
  }
  return t.replace(/\n{3,}/g, "\n\n").trim();
}