import type { VisionSupport } from "../pictures";
import type { ConnectionProfile, FetchLike } from "../types";
import { ollamaRoot } from "./ollama";
import { authHeaders } from "./openai";

/**
 * Asks the connection's server whether its model can see pictures. True or
 * false when the server says, null when it doesn't or can't be reached.
 * Never throws.
 *
 * - Ollama: POST /api/show lists "vision" among the model's capabilities.
 * - LM Studio: GET /api/v1/models gives each model's capabilities.vision.
 * - llama.cpp: GET /props gives modalities.vision, true when started with --mmproj.
 * - KoboldCpp: GET /api/extra/version gives vision, true with an mmproj loaded.
 * - Custom: tries llama.cpp's and KoboldCpp's, which need no model name.
 */
export async function readVision(
  profile: Pick<ConnectionProfile, "kind" | "baseUrl" | "model" | "apiKey">,
  fetchFn: FetchLike,
  signal?: AbortSignal,
): Promise<VisionSupport> {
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

  switch (profile.kind) {
    case "ollama": {
      if (!profile.model) return null;
      const show = await get("/api/show", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: profile.model }),
      });
      return ollamaVision(show);
    }
    case "lmstudio":
      return lmStudioVision(await get("/api/v1/models"), profile.model);
    case "llamacpp":
      return llamaCppVision(await get("/props"));
    case "koboldcpp":
      return koboldVision(await get("/api/extra/version"));
    default: {
      const llama = llamaCppVision(await get("/props"));
      if (llama !== null) return llama;
      return koboldVision(await get("/api/extra/version"));
    }
  }
}

/** Ollama's /api/show: capabilities is a list such as ["completion", "vision"]. */
export function ollamaVision(show: unknown): VisionSupport {
  const caps = (show as { capabilities?: unknown } | null)?.capabilities;
  if (Array.isArray(caps)) return caps.includes("vision");
  // Older Ollama has no capabilities list; a vision projector shows in its details.
  const families = (show as { details?: { families?: unknown } } | null)?.details?.families;
  if (Array.isArray(families) && families.some((f) => f === "clip" || f === "mllama")) return true;
  return null;
}

/** LM Studio's /api/v1/models: the model's capabilities.vision. */
export function lmStudioVision(list: unknown, model: string): VisionSupport {
  const models = (list as { models?: unknown[]; data?: unknown[] } | null)?.models ?? (list as { data?: unknown[] } | null)?.data;
  if (!Array.isArray(models)) return null;
  type Entry = { key?: unknown; id?: unknown; type?: unknown; capabilities?: { vision?: unknown }; loaded_instances?: { id?: unknown }[] };
  const entries = models as Entry[];
  const loaded = (e: Entry) => (Array.isArray(e.loaded_instances) ? e.loaded_instances : []);
  const entry =
    entries.find((e) => e.key === model || e.id === model || loaded(e).some((i) => i.id === model)) ??
    (entries.filter((e) => loaded(e).length).length === 1 ? entries.find((e) => loaded(e).length) : undefined);
  if (!entry) return null;
  if (typeof entry.capabilities?.vision === "boolean") return entry.capabilities.vision;
  // The older /api/v0 list marks vision models with type "vlm".
  if (entry.type === "vlm") return true;
  if (entry.type === "llm") return false;
  return null;
}

/** llama.cpp's /props: modalities.vision. */
export function llamaCppVision(props: unknown): VisionSupport {
  const vision = (props as { modalities?: { vision?: unknown } } | null)?.modalities?.vision;
  return typeof vision === "boolean" ? vision : null;
}

/** KoboldCpp's /api/extra/version: vision. */
export function koboldVision(version: unknown): VisionSupport {
  const v = version as { result?: unknown; vision?: unknown } | null;
  return typeof v?.vision === "boolean" ? v.vision : null;
}
