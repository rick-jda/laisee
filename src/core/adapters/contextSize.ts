import type { ConnectionProfile, FetchLike } from "../types";
import { ollamaRoot } from "./ollama";
import { authHeaders } from "./openai";

/** What a server says about a model's context window, in tokens. */
export interface ServerContext {
  /** The window the model is running with now. LAISEE's setting should match it. */
  loaded?: number;
  /** The most the model was trained for. */
  max?: number;
  /** True when LAISEE sets the window itself on every request (Ollama). */
  setByApp?: boolean;
}

/**
 * Asks the connection's server for the model's context size, where its API
 * reports one. Returns null when it doesn't or can't be reached; the
 * hand-set number is used then. Never throws.
 *
 * - Ollama: POST /api/show gives the trained maximum. LAISEE passes num_ctx
 *   with every request, so the setting is what the model runs with.
 * - llama.cpp: GET /props gives the running window (per slot), and
 *   /v1/models the trained maximum.
 * - KoboldCpp: GET /api/extra/true_max_context_length gives --contextsize.
 * - LM Studio: GET /api/v1/models gives each model's loaded instances with
 *   their context length, and its maximum.
 */
export async function readContextSize(
  profile: Pick<ConnectionProfile, "kind" | "baseUrl" | "model" | "apiKey">,
  fetchFn: FetchLike,
  signal?: AbortSignal,
): Promise<ServerContext | null> {
  const root = ollamaRoot(profile.baseUrl);
  const headers = authHeaders(profile.apiKey);
  const get = async (path: string, init: RequestInit = {}): Promise<unknown> => {
    try {
      const res = await fetchFn(`${root}${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string>) }, signal });
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return null;
      }
      return await res.json();
    } catch {
      return null;
    }
  };
  const done = (c: ServerContext): ServerContext | null => (c.loaded || c.max ? c : null);

  switch (profile.kind) {
    case "ollama": {
      if (!profile.model) return null;
      const show = await get("/api/show", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: profile.model }),
      });
      return done({ max: ollamaMax(show), setByApp: true });
    }
    case "llamacpp":
      return readLlamaCpp(get, profile.model);
    case "koboldcpp":
      return done({ loaded: positive((await get("/api/extra/true_max_context_length")) as { value?: unknown } | null, "value") });
    case "lmstudio":
      return done(lmStudio(await get("/api/v1/models"), profile.model));
    default: {
      // A custom server may be any of these underneath; try the ones that don't need a model name.
      const llama = await readLlamaCpp(get, profile.model);
      if (llama) return llama;
      return done({ loaded: positive((await get("/api/extra/true_max_context_length")) as { value?: unknown } | null, "value") });
    }
  }
}

async function readLlamaCpp(get: (path: string) => Promise<unknown>, model: string): Promise<ServerContext | null> {
  const props = (await get("/props")) as { default_generation_settings?: { n_ctx?: unknown }; n_ctx?: unknown } | null;
  const loaded = positive(props?.default_generation_settings ?? null, "n_ctx") ?? positive(props, "n_ctx");
  if (!loaded) return null;
  const list = (await get("/v1/models")) as { data?: { id?: unknown; meta?: { n_ctx_train?: unknown } }[] } | null;
  const entries = Array.isArray(list?.data) ? list.data : [];
  const entry = entries.find((m) => m.id === model) ?? entries[0];
  return { loaded, max: positive(entry?.meta ?? null, "n_ctx_train") };
}

/** model_info holds the trained window under "<architecture>.context_length". */
export function ollamaMax(show: unknown): number | undefined {
  const info = (show as { model_info?: Record<string, unknown> } | null)?.model_info;
  if (!info || typeof info !== "object") return undefined;
  const arch = info["general.architecture"];
  const exact = typeof arch === "string" ? positive(info, `${arch}.context_length`) : undefined;
  if (exact) return exact;
  const key = Object.keys(info).find((k) => k.endsWith(".context_length"));
  return key ? positive(info, key) : undefined;
}

/** LM Studio's /api/v1/models: the model's loaded instance and its maximum. */
export function lmStudio(list: unknown, model: string): ServerContext {
  const models = (list as { models?: unknown[]; data?: unknown[] } | null)?.models ?? (list as { data?: unknown[] } | null)?.data ?? [];
  if (!Array.isArray(models)) return {};
  type Entry = { key?: unknown; id?: unknown; max_context_length?: unknown; loaded_instances?: { id?: unknown; config?: { context_length?: unknown } }[] };
  const entries = models as Entry[];
  const instanceOf = (e: Entry) => (Array.isArray(e.loaded_instances) ? e.loaded_instances : []);
  const entry =
    entries.find((e) => e.key === model || e.id === model || instanceOf(e).some((i) => i.id === model)) ??
    // With one model loaded, that's the one requests go to.
    (entries.filter((e) => instanceOf(e).length).length === 1 ? entries.find((e) => instanceOf(e).length) : undefined);
  if (!entry) return {};
  const instance = instanceOf(entry).find((i) => i.id === model) ?? instanceOf(entry)[0];
  return { loaded: positive(instance?.config ?? null, "context_length"), max: positive(entry, "max_context_length") };
}

function positive(obj: object | null | undefined, key: string): number | undefined {
  const v = obj ? (obj as Record<string, unknown>)[key] : undefined;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined;
}

export interface ContextAdvice {
  /** "ok" matches; "low" leaves room unused; "high" means the server will cut the prompt itself. */
  level: "ok" | "low" | "high";
  text: string;
  /** The value to use instead, if any. */
  suggest?: number;
}

/** Compares the hand-set context size with what the server reports. */
export function contextAdvice(setting: number, server: ServerContext | null): ContextAdvice | null {
  if (!server) return null;
  const n = (v: number) => v.toLocaleString("en-US");
  if (server.setByApp) {
    if (server.max && setting > server.max) {
      return {
        level: "high",
        text: `This model was trained for ${n(server.max)} tokens. Above that, replies get worse or the server cuts the prompt.`,
        suggest: server.max,
      };
    }
    return { level: "ok", text: `LAISEE asks Ollama for ${n(setting)} tokens with every message.${server.max ? ` The model handles up to ${n(server.max)}.` : ""}` };
  }
  if (!server.loaded) {
    return server.max
      ? { level: "ok", text: `The model handles up to ${n(server.max)} tokens. Load it, then check again to see the size it runs with.` }
      : null;
  }
  if (setting > server.loaded) {
    return {
      level: "high",
      text: `The server runs this model with ${n(server.loaded)} tokens, less than the ${n(setting)} set here. It will cut long prompts itself, sometimes losing the character or cards.`,
      suggest: server.loaded,
    };
  }
  if (setting < server.loaded) {
    return {
      level: "low",
      text: `The server runs this model with ${n(server.loaded)} tokens. With ${n(setting)} set here, older chat is dropped sooner than it needs to be.`,
      suggest: server.loaded,
    };
  }
  return { level: "ok", text: `Matches the server (${n(server.loaded)} tokens).` };
}
