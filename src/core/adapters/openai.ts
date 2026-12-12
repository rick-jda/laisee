import { normalizeBaseUrl } from "../backends";
import { openAiSamplerFields } from "../samplers";
import { readSse } from "../sse";
import { openAiMessages } from "../pictures";
import { BackendError, type ChatTurn, type ConnectionProfile, type FetchLike } from "../types";

/**
 * Adapter for the OpenAI-style chat API, which Ollama, LM Studio, KoboldCpp
 * and llama.cpp's server all offer under /v1.
 */

export async function listModels(
  baseUrl: string,
  fetchFn: FetchLike,
  { signal, apiKey }: { signal?: AbortSignal; apiKey?: string } = {},
): Promise<string[]> {
  const res = await request(fetchFn, `${normalizeBaseUrl(baseUrl)}/models`, { headers: authHeaders(apiKey), signal });
  const json = (await res.json()) as { data?: { id?: unknown }[] };
  if (!Array.isArray(json.data)) throw new BackendError("The server's model list was not in the expected format.");
  return json.data.map((m) => m.id).filter((id): id is string => typeof id === "string");
}

export interface StreamOptions {
  fetch: FetchLike;
  signal?: AbortSignal;
  /** Ask for a JSON answer where the server can enforce it (Ollama); others rely on the prompt. */
  json?: boolean;
  /** When given, the adapter sets it to true if the server reports the reply
   *  ended at max tokens (finish_reason / done_reason "length") rather than
   *  finishing on its own. */
  truncatedOut?: { value: boolean };
}

/** Streams the model's reply, yielding text as it arrives. */
export async function* streamChat(
  profile: ConnectionProfile,
  turns: ChatTurn[],
  { fetch: fetchFn, signal, truncatedOut }: StreamOptions,
): AsyncGenerator<string> {
  const res = await request(fetchFn, `${normalizeBaseUrl(profile.baseUrl)}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(profile.apiKey) },
    body: JSON.stringify({
      model: profile.model,
      messages: openAiMessages(turns),
      stream: true,
      max_tokens: profile.maxTokens,
      temperature: profile.temperature,
      ...openAiSamplerFields(profile.kind, profile.samplers),
    }),
    signal,
  });
  if (!res.body) throw new BackendError("The server sent no reply body.");

  for await (const data of readSse(res.body)) {
    if (data === "[DONE]") return;
    let chunk: StreamChunk;
    try {
      chunk = JSON.parse(data) as StreamChunk;
    } catch {
      continue; // Keep-alive or a stray line; not fatal.
    }
    if (chunk.error) throw new BackendError(errorText(chunk.error));
    const choice = chunk.choices?.[0];
    if (choice?.finish_reason === "length" && truncatedOut) truncatedOut.value = true;
    const text = choice?.delta?.content ?? choice?.text;
    if (text) yield text;
  }
}

interface StreamChunk {
  choices?: { delta?: { content?: string | null }; text?: string; finish_reason?: string | null }[];
  error?: unknown;
}

export async function request(fetchFn: FetchLike, url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetchFn(url, init);
  } catch (err) {
    if (isAbort(err)) throw err;
    const detail = err instanceof Error ? err.message : String(err);
    throw new BackendError(`Couldn't reach ${new URL(url).host}. Is the model server running? (${detail})`);
  }
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel().catch(() => undefined);
    const host = new URL(url).host;
    const sentKey = new Headers(init.headers).has("Authorization");
    throw new BackendError(
      sentKey
        ? `The server at ${host} turned down the API key (${res.status}). Check that it matches the key the server was started with, under API key in Settings.`
        : `The server at ${host} needs an API key (${res.status}). Add the server's key under API key in Settings.`,
      res.status,
    );
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new BackendError(`The server answered ${res.status}: ${summarize(body)}`, res.status);
  }
  return res;
}

/** The Authorization header for a connection's API key, or nothing when it has none. */
export function authHeaders(apiKey: string | undefined): Record<string, string> {
  const key = apiKey?.trim();
  return key ? { Authorization: `Bearer ${key}` } : {};
}

/** True when a server answered that it needs a (different) API key. */
export function isAuthError(err: unknown): boolean {
  return err instanceof BackendError && (err.status === 401 || err.status === 403);
}

export function isAbort(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

export function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return "The server reported an error.";
}

function summarize(body: string): string {
  try {
    const json = JSON.parse(body) as { error?: unknown };
    if (json.error) return errorText(json.error);
  } catch {
    // Not JSON; fall through to the raw text.
  }
  return body.trim().slice(0, 300) || "no details";
}
