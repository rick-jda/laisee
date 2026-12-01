/**
 * Character limits per field and card type, sized to what each one typically
 * needs, so always-sent material can't crowd chat history out of the context.
 * Token figures assume about 4 characters per token.
 */
export const LIMITS = {
  "character.description": 4000,
  "character.personality": 1000,
  "character.scenario": 1500,
  "character.systemPrompt": 1500,
  "character.firstMessage": 3000,
  "character.exampleDialogue": 3000,
  "character.postHistoryInstructions": 800,
  persona: 1500,
  premise: 2000,
  npc: 1500,
  location: 1200,
  lore: 1000,
  custom: 1000,
  item: 600,
  rule: 500,
  chronicle: 300,
  authorNote: 800,
} as const;

export type LimitKey = keyof typeof LIMITS;

export type LimitState = "ok" | "near" | "over";

/** "near" from 90% of the limit, matching the editor's amber counter. */
export function limitState(text: string, key: LimitKey): LimitState {
  const max = LIMITS[key];
  if (text.length > max) return "over";
  if (text.length >= max * 0.9) return "near";
  return "ok";
}

/** Share of the context window that always-sent material may use before the app warns. */
export const ALWAYS_ON_WARNING_SHARE = 0.4;
