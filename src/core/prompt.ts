import type { ChatTurn, Role } from "./types";

export const DEFAULT_SYSTEM_PROMPT =
  "You are a creative roleplay partner. Stay in character, write vivid replies, and never speak for the user.";

/**
 * The built-in storyteller prompt for a story with several main characters.
 * None of them leads, so no card's own prompt speaks for the whole story;
 * each card's prompt goes in its own section instead.
 */
export const SEVERAL_MAINS_PROMPT =
  "You are the storyteller of a roleplay with several main characters: {{char}}. None of them leads. Give each one a voice true to their own card, let them act on their own wants, and let them talk to each other as well as to {{user}}. Write vivid replies, and never speak or act for {{user}}.";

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
