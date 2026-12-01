import type { ChatTurn, Role } from "./types";

export const DEFAULT_SYSTEM_PROMPT =
  "You are a creative roleplay partner. Stay in character, write vivid replies, and never speak for the user.";

export interface HistoryMessage {
  role: Role;
  content: string;
}

/**
 * Builds the messages for one turn. This is the minimal version for the app
 * skeleton; the full prompt builder with cards and a token budget replaces it in step 3.
 */
export function buildTurns(systemPrompt: string, history: HistoryMessage[]): ChatTurn[] {
  const system = systemPrompt.trim() || DEFAULT_SYSTEM_PROMPT;
  return [
    { role: "system", content: system },
    ...history.filter((m) => m.content.trim() !== "").map((m) => ({ role: m.role, content: m.content })),
  ];
}
