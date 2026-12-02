import type { ChatTurn, ConnectionProfile } from "../types";
import { streamChat as streamOpenAiChat, type StreamOptions } from "./openai";
import { streamOllamaChat } from "./ollama";

export { isAbort, isAuthError, listModels } from "./openai";
export type { StreamOptions } from "./openai";

/** Streams a reply using the best API for the profile's server. */
export function streamChat(profile: ConnectionProfile, turns: ChatTurn[], options: StreamOptions): AsyncGenerator<string> {
  return profile.kind === "ollama" ? streamOllamaChat(profile, turns, options) : streamOpenAiChat(profile, turns, options);
}
