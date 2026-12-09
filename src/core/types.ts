import type { Samplers } from "./samplers";

/** Which local server a connection profile talks to. */
export type BackendKind = "ollama" | "lmstudio" | "koboldcpp" | "llamacpp" | "custom";

export interface ConnectionProfile {
  id: string;
  name: string;
  kind: BackendKind;
  /** Base URL of the server's OpenAI-compatible API, ending in /v1. */
  baseUrl: string;
  model: string;
  /** Context window the player expects the model to have, in tokens. */
  contextSize: number;
  /** Longest reply to request, in tokens. */
  maxTokens: number;
  temperature: number;
  /** Min-p, DRY, stop words and the rest; unset ones are never sent. */
  samplers?: Samplers;
  /** The sampler preset last picked for this connection, if any. */
  presetId?: string;
  /**
   * Key for servers started with authentication (LM Studio, KoboldCpp,
   * llama.cpp or vLLM with --api-key, or a proxy in front of Ollama). Sent as
   * a Bearer token. Kept in the system keychain, never in the database, so it
   * is never part of an export or a log.
   */
  apiKey?: string;
}

export type Role = "system" | "user" | "assistant";

/** One message as sent to a model. */
export interface ChatTurn {
  role: Role;
  content: string;
  /** Pictures sent with the turn, as data URLs, for vision models. */
  images?: string[];
}

/** The subset of fetch that core needs, so the app and tests can inject their own. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** A failure reported by, or while reaching, a model server. */
export class BackendError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "BackendError";
  }
}
