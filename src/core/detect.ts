import { listModels } from "./adapters/openai";
import { KNOWN_BACKENDS, type BackendInfo } from "./backends";
import type { FetchLike } from "./types";

export interface DetectedBackend extends BackendInfo {
  models: string[];
}

/**
 * Looks for local model servers on their default ports, all at once.
 * A server counts as found when it answers the model list request in time.
 */
export async function detectBackends(fetchFn: FetchLike, timeoutMs = 1500): Promise<DetectedBackend[]> {
  const results = await Promise.all(
    KNOWN_BACKENDS.map(async (backend) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const models = await listModels(backend.defaultUrl, fetchFn, controller.signal);
        return { ...backend, models };
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return results.filter((r): r is DetectedBackend => r !== null);
}
