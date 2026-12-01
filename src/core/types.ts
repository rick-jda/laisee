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
}

export type Role = "system" | "user" | "assistant";

/** One message as sent to a model. */
export interface ChatTurn {
  role: Role;
  content: string;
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
