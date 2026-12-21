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
  // A Random Event is sent only with the reply it happens in.
  event: 600,
  npc: 1500,
  location: 1200,
  lore: 1000,
  custom: 1000,
  item: 600,
  rule: 500,
  chronicle: 300,
  // The "Right now" sheet (core/sceneSheet), all its lines together; sent with every reply.
  sheet: 300,
  authorNote: 800,
} as const;

export type LimitKey = keyof typeof DESKTOP_LIMITS;

/**
 * Compact limits for small models and small context windows: small local
 * models on desktop now, and the planned iOS port later. Starting figures from
 * future_features.md, to tune against real play.
 */
const COMPACT_LIMITS: Record<LimitKey, number> = {
  "character.description": 1200,
  "character.personality": 400,
  "character.scenario": 600,
  "character.systemPrompt": 600,
  "character.firstMessage": 1200,
  "character.exampleDialogue": 800,
  "character.postHistoryInstructions": 300,
  "character.side": 500,
  "character.campaignDetails": 500,
  persona: 500,
  premise: 800,
  genre: 400,
  arc: 300,
  trope: 400,
  event: 300,
  npc: 500,
  location: 500,
  lore: 400,
  custom: 400,
  item: 250,
  rule: 250,
  chronicle: 160,
  sheet: 200,
  authorNote: 300,
};

/** What a story may have attached at once under a profile; none is no cap. */
export type StoryCaps = Partial<Record<"premise" | "rule" | "location" | "side" | "item" | "lore" | "custom", number>>;

/**
 * Everything that sizes a story for a platform: per-field limits and how the
 * context window is shared out. Standard is the desktop default; Compact is
 * for small models (picked in Settings, and the default for the iOS port).
 */
export interface LimitsProfile {
  name: LimitsProfileName;
  limits: Record<LimitKey, number>;
  /** Most of the context that keyword-triggered cards may take. */
  triggeredShare: number;
  /** Most of the context that recalled chronicle entries may take. */
  chronicleShare: number;
  /** Share of the context that always-sent material may use before the app warns. */
  alwaysOnWarningShare: number;
  /** How many recent messages are searched for keywords. */
  scanDepth: number;
  /** Most tokens a reply may take, below the connection's own setting; none keeps the connection's. */
  replyCap?: number;
  /** Whether characters' example dialogue is sent. */
  exampleDialogue: boolean;
  /** Most cards of each kind attached to one story; the Scene pane says which to detach. */
  caps: StoryCaps;
}

export const LIMITS_PROFILE_NAMES = ["standard", "compact"] as const;
export type LimitsProfileName = (typeof LIMITS_PROFILE_NAMES)[number];

export const DESKTOP_PROFILE: LimitsProfile = {
  name: "standard",
  limits: DESKTOP_LIMITS,
  triggeredShare: 0.25,
  chronicleShare: 0.15,
  alwaysOnWarningShare: 0.4,
  scanDepth: 4,
  exampleDialogue: true,
  caps: {},
};

export const COMPACT_PROFILE: LimitsProfile = {
  name: "compact",
  limits: COMPACT_LIMITS,
  triggeredShare: 0.2,
  chronicleShare: 0.1,
  alwaysOnWarningShare: 0.35,
  scanDepth: 2,
  replyCap: 250,
  exampleDialogue: false,
  caps: { premise: 1, rule: 3, location: 5, side: 6, item: 6, lore: 10, custom: 8 },
};

export const LIMITS_PROFILES: Record<LimitsProfileName, LimitsProfile> = { standard: DESKTOP_PROFILE, compact: COMPACT_PROFILE };

let active: LimitsProfile = DESKTOP_PROFILE;

/**
 * The active profile's limits. One object whose values follow the active
 * profile, so code that reads `LIMITS.x` when it runs gets the current figure.
 */
export const LIMITS: Record<LimitKey, number> = { ...DESKTOP_LIMITS };

/** The profile in use now. */
export function limitsProfile(): LimitsProfile {
  return active;
}

/** Switch profiles: limits read from now on are the new profile's. */
export function setLimitsProfile(name: LimitsProfileName): void {
  active = LIMITS_PROFILES[name] ?? DESKTOP_PROFILE;
  Object.assign(LIMITS, active.limits);
}

/** The reply length to ask for: the connection's, cut to the profile's cap. */
export function replyTokens(maxTokens: number, profile: LimitsProfile = active): number {
  return profile.replyCap ? Math.min(maxTokens, profile.replyCap) : maxTokens;
}

export type LimitState = "ok" | "near" | "over";

/** "near" from 90% of the limit, matching the editor's amber counter. */
export function limitState(text: string, key: LimitKey): LimitState {
  const max = LIMITS[key];
  if (text.length > max) return "over";
  if (text.length >= max * 0.9) return "near";
  return "ok";
}

const CAP_LABELS: Record<keyof StoryCaps, [string, string]> = {
  premise: ["premise", "premises"],
  rule: ["rule", "rules"],
  location: ["location", "locations"],
  side: ["side character", "side characters"],
  item: ["item", "items"],
  lore: ["lore card", "lore cards"],
  custom: ["custom card", "custom cards"],
};

export interface CapOver {
  kind: keyof StoryCaps;
  count: number;
  cap: number;
  /** "8 lore cards attached; Compact allows 6." */
  text: string;
}

/** The kinds of card a story has more of than the profile allows. */
export function overCaps(counts: Partial<Record<keyof StoryCaps, number>>, profile: LimitsProfile = active): CapOver[] {
  const out: CapOver[] = [];
  for (const kind of Object.keys(CAP_LABELS) as (keyof StoryCaps)[]) {
    const cap = profile.caps[kind];
    const count = counts[kind] ?? 0;
    if (cap === undefined || count <= cap) continue;
    const [one, many] = CAP_LABELS[kind];
    out.push({ kind, count, cap, text: `${count} ${count === 1 ? one : many} attached; ${cap} allowed.` });
  }
  return out;
}
