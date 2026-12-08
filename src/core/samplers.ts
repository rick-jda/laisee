import type { BackendKind } from "./types";

/**
 * Sampler settings beyond temperature and reply length. A value left out
 * (undefined) is never sent, so the server uses its own default for it.
 */
export interface Samplers {
  /** Drops tokens less likely than this share of the top token. 0.05 is a common pick. */
  minP?: number;
  topP?: number;
  topK?: number;
  /** Repetition penalty; 1 means off. */
  repPen?: number;
  /** How many recent tokens the repetition penalty looks at. */
  repPenRange?: number;
  /** DRY ("Don't Repeat Yourself") strength; 0 means off. */
  dryMultiplier?: number;
  dryBase?: number;
  dryAllowedLength?: number;
  /** XTC ("Exclude Top Choices"): chance per token, 0 means off. */
  xtcProbability?: number;
  xtcThreshold?: number;
  /** Text that ends the reply as soon as the model writes it. */
  stop?: string[];
}

export type SamplerKey = Exclude<keyof Samplers, "stop">;

/** A named set of sampler values, temperature included. */
export interface SamplerPreset {
  id: string;
  name: string;
  temperature: number;
  samplers: Samplers;
  /** Comes with the app: can be picked but not changed or deleted. */
  builtIn?: boolean;
}

/**
 * Defaults for new connections and ones saved before samplers existed:
 * a light min-p cut and DRY against looping phrases, which suits most
 * roleplay models. Repetition penalty stays off because DRY does that job
 * without dulling common words, and XTC stays off because it trades
 * coherence for variety.
 */
export const DEFAULT_SAMPLERS: Samplers = { minP: 0.05, dryMultiplier: 0.8, dryBase: 1.75, dryAllowedLength: 2 };
export const DEFAULT_TEMPERATURE = 0.8;

export const BUILT_IN_PRESETS: SamplerPreset[] = [
  { id: "balanced", name: "Balanced", temperature: DEFAULT_TEMPERATURE, samplers: DEFAULT_SAMPLERS, builtIn: true },
  {
    id: "creative",
    name: "Creative",
    temperature: 1.0,
    samplers: { minP: 0.05, dryMultiplier: 0.8, dryBase: 1.75, dryAllowedLength: 2, xtcProbability: 0.5, xtcThreshold: 0.1 },
    builtIn: true,
  },
  {
    id: "focused",
    name: "Focused",
    temperature: 0.6,
    samplers: { minP: 0.1, repPen: 1.05, repPenRange: 1024 },
    builtIn: true,
  },
  { id: "server", name: "Server defaults", temperature: DEFAULT_TEMPERATURE, samplers: {}, builtIn: true },
];

/** Which settings each kind of server reads. Others are left out of its requests. */
const SUPPORT: Record<BackendKind, readonly (keyof Samplers)[]> = {
  // Ollama's native options have no DRY or XTC.
  ollama: ["minP", "topP", "topK", "repPen", "repPenRange", "stop"],
  // LM Studio's OpenAI-style endpoint lists top_p, top_k, repeat_penalty and stop.
  lmstudio: ["topP", "topK", "repPen", "stop"],
  koboldcpp: ["minP", "topP", "topK", "repPen", "repPenRange", "dryMultiplier", "dryBase", "dryAllowedLength", "xtcProbability", "xtcThreshold", "stop"],
  llamacpp: ["minP", "topP", "topK", "repPen", "repPenRange", "dryMultiplier", "dryBase", "dryAllowedLength", "xtcProbability", "xtcThreshold", "stop"],
  // Unknown servers get the widely shared names (vLLM, TabbyAPI, llama.cpp and others read them).
  custom: ["minP", "topP", "topK", "repPen", "dryMultiplier", "dryBase", "dryAllowedLength", "xtcProbability", "xtcThreshold", "stop"],
};

export function supports(kind: BackendKind, key: keyof Samplers): boolean {
  return SUPPORT[kind].includes(key);
}

/** The settings a server can use, with unset ones and ones it can't read dropped. */
export function usable(kind: BackendKind, s: Samplers | undefined): Samplers {
  const out: Samplers = {};
  for (const key of SUPPORT[kind]) {
    const v = s?.[key];
    if (v === undefined || (typeof v === "number" && !Number.isFinite(v))) continue;
    if (key === "stop") {
      const list = (v as string[]).filter((x) => x.length > 0);
      if (list.length) out.stop = list;
    } else (out as Record<string, number>)[key] = v as number;
  }
  return out;
}

/** Extra fields for an OpenAI-style /chat/completions body. */
export function openAiSamplerFields(kind: BackendKind, s: Samplers | undefined): Record<string, unknown> {
  const u = usable(kind, s);
  const out: Record<string, unknown> = {};
  if (u.topP !== undefined) out.top_p = u.topP;
  if (u.topK !== undefined) out.top_k = u.topK;
  if (u.minP !== undefined) out.min_p = u.minP;
  if (u.repPen !== undefined) {
    // LM Studio and llama.cpp document repeat_penalty; KoboldCpp, vLLM and others read repetition_penalty.
    if (kind === "lmstudio" || kind === "llamacpp") out.repeat_penalty = u.repPen;
    else out.repetition_penalty = u.repPen;
  }
  if (u.repPenRange !== undefined) {
    if (kind === "koboldcpp") out.rep_pen_range = u.repPenRange;
    else out.repeat_last_n = u.repPenRange;
  }
  if (u.dryMultiplier !== undefined) out.dry_multiplier = u.dryMultiplier;
  if (u.dryBase !== undefined) out.dry_base = u.dryBase;
  if (u.dryAllowedLength !== undefined) out.dry_allowed_length = u.dryAllowedLength;
  if (u.xtcProbability !== undefined) out.xtc_probability = u.xtcProbability;
  if (u.xtcThreshold !== undefined) out.xtc_threshold = u.xtcThreshold;
  if (u.stop) out.stop = u.stop;
  return out;
}

/** Extra entries for Ollama's native options object. */
export function ollamaSamplerOptions(s: Samplers | undefined): Record<string, unknown> {
  const u = usable("ollama", s);
  const out: Record<string, unknown> = {};
  if (u.topP !== undefined) out.top_p = u.topP;
  if (u.topK !== undefined) out.top_k = u.topK;
  if (u.minP !== undefined) out.min_p = u.minP;
  if (u.repPen !== undefined) out.repeat_penalty = u.repPen;
  if (u.repPenRange !== undefined) out.repeat_last_n = u.repPenRange;
  if (u.stop) out.stop = u.stop;
  return out;
}

/** True when two sampler sets (and temperatures) say the same thing. */
export function sameSettings(a: { temperature: number; samplers?: Samplers }, b: { temperature: number; samplers?: Samplers }): boolean {
  return a.temperature === b.temperature && JSON.stringify(canonical(a.samplers)) === JSON.stringify(canonical(b.samplers));
}

function canonical(s: Samplers | undefined): [string, unknown][] {
  return Object.entries(s ?? {})
    .filter(([k, v]) => v !== undefined && !(k === "stop" && (v as string[]).length === 0))
    .sort(([x], [y]) => x.localeCompare(y));
}

/** Reads saved samplers, keeping only known keys with sane values. */
export function parseSamplers(json: string | null | undefined): { samplers: Samplers; preset?: string } | null {
  if (!json) return null;
  try {
    const raw = JSON.parse(json) as Record<string, unknown>;
    const samplers: Samplers = {};
    const nums: SamplerKey[] = ["minP", "topP", "topK", "repPen", "repPenRange", "dryMultiplier", "dryBase", "dryAllowedLength", "xtcProbability", "xtcThreshold"];
    for (const k of nums) if (typeof raw[k] === "number" && Number.isFinite(raw[k])) samplers[k] = raw[k] as number;
    if (Array.isArray(raw.stop)) samplers.stop = raw.stop.filter((x): x is string => typeof x === "string");
    return { samplers, ...(typeof raw.preset === "string" ? { preset: raw.preset } : {}) };
  } catch {
    return null;
  }
}

export function serializeSamplers(samplers: Samplers | undefined, preset?: string): string {
  return JSON.stringify({ ...(samplers ?? {}), ...(preset ? { preset } : {}) });
}

/** Saved user presets, from the settings table. */
export function parsePresets(json: string | null | undefined): SamplerPreset[] {
  if (!json) return [];
  try {
    const raw = JSON.parse(json) as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((p: Record<string, unknown>) => {
      if (typeof p?.id !== "string" || typeof p.name !== "string") return [];
      const temperature = typeof p.temperature === "number" ? p.temperature : DEFAULT_TEMPERATURE;
      const samplers = parseSamplers(JSON.stringify(p.samplers ?? {}))?.samplers ?? {};
      return [{ id: p.id, name: p.name, temperature, samplers }];
    });
  } catch {
    return [];
  }
}

/** Turns the Stop words box (one per line, \n for a line break) into a list. */
export function parseStopText(text: string): string[] {
  return text
    .split("\n")
    .filter((l) => l.trim().length > 0)
    .map((l) => l.replace(/\\n/g, "\n"));
}

export function stopText(stop: string[] | undefined): string {
  return (stop ?? []).map((s) => s.replace(/\n/g, "\\n")).join("\n");
}
