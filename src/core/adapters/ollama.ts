import { normalizeBaseUrl } from "../backends";
import { ollamaMessages } from "../pictures";
import { ollamaSamplerOptions } from "../samplers";
import { BackendError, type ChatTurn, type ConnectionProfile } from "../types";
import { authHeaders, errorText, request, type StreamOptions } from "./openai";

/**
 * Ollama's own chat API. Ollama's OpenAI-style endpoint ignores the context
 * size a client asks for and quietly cuts long prompts to its default window,
 * which drops the character and cards from long stories. The native API
 * takes the context size per request, so LAISEE uses it for Ollama.
 */
export async function* streamOllamaChat(
  profile: ConnectionProfile,
  turns: ChatTurn[],
  { fetch: fetchFn, signal, json, truncatedOut }: StreamOptions,
): AsyncGenerator<string> {
  const res = await request(fetchFn, `${ollamaRoot(profile.baseUrl)}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(profile.apiKey) },
    body: JSON.stringify({
      model: profile.model,
      messages: ollamaMessages(turns),
      stream: true,
      ...(json ? { format: "json" } : {}),
      options: {
        num_ctx: profile.contextSize,
        num_predict: profile.maxTokens,
        temperature: profile.temperature,
        ...ollamaSamplerOptions(profile.samplers),
      },
    }),
    signal,
  });
  if (!res.body) throw new BackendError("The server sent no reply body.");

  for await (const line of readLines(res.body)) {
    let chunk: { message?: { content?: string }; error?: unknown; done?: boolean; done_reason?: string };
    try {
      chunk = JSON.parse(line);
    } catch {
      continue;
    }
    if (chunk.error) throw new BackendError(errorText(chunk.error));
    if (chunk.message?.content) yield chunk.message.content;
    if (chunk.done) {
      if (chunk.done_reason === "length" && truncatedOut) truncatedOut.value = true;
      return;
    }
  }
}

/** "http://127.0.0.1:11434/v1" → "http://127.0.0.1:11434". */
export function ollamaRoot(baseUrl: string): string {
  return normalizeBaseUrl(baseUrl).replace(/\/v1$/, "");
}

async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) yield line;
      }
    }
    const rest = (buffer + decoder.decode()).trim();
    if (rest) yield rest;
  } finally {
    reader.releaseLock();
  }
}
