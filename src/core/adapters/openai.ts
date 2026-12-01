import { normalizeBaseUrl } from "../backends";
import { readSse } from "../sse";
import { BackendError, type ChatTurn, type ConnectionProfile, type FetchLike } from "../types";

/**
 * Adapter for the OpenAI-style chat API, which Ollama, LM Studio, KoboldCpp
 * and llama.cpp's server all offer under /v1.
 */

export async function listModels(
  baseUrl: string,
  fetchFn: FetchLike,
  signal?: AbortSignal,
): Promise<string[]> {
  const res = await request(fetchFn, `${normalizeBaseUrl(baseUrl)}/models`, { signal });
  const json = (await res.json()) as { data?: { id?: unknown }[] };
  if (!Array.isArray(json.data)) throw new BackendError("The server's model list was not in the expected format.");
  return json.data.map((m) => m.id).filter((id): id is string => typeof id === "string");
}

export interface StreamOptions {
  fetch: FetchLike;
  signal?: AbortSignal;
  /** Ask for a JSON answer where the server can enforce it (Ollama); others rely on the prompt. */
  json?: boolean;
}

/** Streams the model's reply, yielding text as it arrives. */
export async function* streamChat(
  profile: ConnectionProfile,
  turns: ChatTurn[],
  { fetch: fetchFn, signal }: StreamOptions,
): AsyncGenerator<string> {
  const res = await request(fetchFn, `${normalizeBaseUrl(profile.baseUrl)}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: profile.model,
      messages: turns,
      stream: true,
      max_tokens: profile.maxTokens,
      temperature: profile.temperature,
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
    const text = choice?.delta?.content ?? choice?.text;
    if (text) yield text;
  }
}

interface StreamChunk {
  choices?: { delta?: { content?: string | null }; text?: string }[];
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
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new BackendError(`The server answered ${res.status}: ${summarize(body)}`, res.status);
  }
  return res;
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
