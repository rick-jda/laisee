/**
 * Character limits per field and card type, sized to what each one typically
 * needs, so always-sent material can't crowd chat history out of the context.
 * Token figures assume about 4 characters per token.
 */
const DESKTOP_LIMITS = {
  "character.description": 4000,
  "character.personality": 1000,
  "character.scenario": 1500,
  "character.systemPrompt": 1500,
  "character.firstMessage": 3000,
  "character.exampleDialogue": 3000,
  "character.postHistoryInstructions": 800,
  // Side Character Mode: the short version sent when the character is a side character.
  "character.side": 1500,
  // Campaign-Specific Details: one entry, sent only in the campaigns it names.
  "character.campaignDetails": 1500,
  persona: 1500,
  premise: 2000,
  // Sent with every reply while it is the story's genre, so kept short.
  genre: 800,
  // An arc's own text isn't sent (its beats are, each up to core/plot BEAT_LIMIT); a trope is sent in full only when aimed or pinned.
  arc: 500,
  trope: 800,
  npc: 1500,
  location: 1200,
  lore: 1000,
  custom: 1000,
  item: 600,
  rule: 500,
  chronicle: 300,
  authorNote: 800,
} as const;

export type LimitKey = keyof typeof DESKTOP_LIMITS;

/**
 * Everything that sizes a story for a platform: per-field limits and how the
 * context window is shared out. Desktop is the only profile today; a compact
 * profile for small context windows (the planned iOS port) would be another
 * value of this type. See future_features.md.
 */
export interface LimitsProfile {
  name: string;
  limits: Record<LimitKey, number>;
  /** Most of the context that keyword-triggered cards may take. */
  triggeredShare: number;
  /** Most of the context that recalled chronicle entries may take. */
  chronicleShare: number;
  /** Share of the context that always-sent material may use before the app warns. */
  alwaysOnWarningShare: number;
}

export const DESKTOP_PROFILE: LimitsProfile = {
  name: "desktop",
  limits: DESKTOP_LIMITS,
  triggeredShare: 0.25,
  chronicleShare: 0.15,
  alwaysOnWarningShare: 0.4,
};

/** The active profile's limits. */
export const LIMITS = DESKTOP_PROFILE.limits;

export type LimitState = "ok" | "near" | "over";

/** "near" from 90% of the limit, matching the editor's amber counter. */
export function limitState(text: string, key: LimitKey): LimitState {
  const max = LIMITS[key];
  if (text.length > max) return "over";
  if (text.length >= max * 0.9) return "near";
  return "ok";
}

/** Share of the context window that always-sent material may use before the app warns. */
export const ALWAYS_ON_WARNING_SHARE = DESKTOP_PROFILE.alwaysOnWarningShare;
