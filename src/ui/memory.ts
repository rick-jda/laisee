import { useMemo, useRef } from "react";
import type { BuiltPrompt } from "../core/promptBuilder";
import { useStore } from "./store";

export interface MemoryView {
  /** The prompt the story would send if the model replied now. */
  prompt: BuiltPrompt;
  /**
   * Id of the oldest chat message the model would still see, or null when it
   * sees all of them. Messages above it are out of the model's view, apart
   * from what the chronicle recalls.
   */
  firstInMemoryId: string | null;
  /** True when no chat message fits at all. */
  noneInMemory: boolean;
}

/**
 * Where the model's memory of the chat starts, worked out from the prompt the
 * open story would send now. While a reply streams it keeps the last answer,
 * so the line doesn't jump with every token.
 */
export function useMemoryView(): MemoryView | null {
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const cards = useStore((s) => s.cards);
  const storyCardIds = useStore((s) => s.storyCardIds);
  const chronicle = useStore((s) => s.chronicle);
  const recap = useStore((s) => s.recap);
  const thoughtsOn = useStore((s) => s.thoughtsOn);
  const profiles = useStore((s) => s.profiles);
  const activeProfileId = useStore((s) => s.activeProfileId);
  const characters = useStore((s) => s.characters);
  const personas = useStore((s) => s.personas);
  const stories = useStore((s) => s.stories);
  const activeStoryId = useStore((s) => s.activeStoryId);
  const last = useRef<MemoryView | null>(null);

  return useMemo(() => {
    if (streamingId && last.current) return last.current;
    const prompt = useStore.getState().previewPrompt();
    if (!prompt) return (last.current = null);
    const sent = messages.filter((m) => m.id !== streamingId);
    const idx = prompt.firstIncludedIndex;
    const view: MemoryView = {
      prompt,
      firstInMemoryId: idx > 0 && idx < sent.length ? sent[idx]!.id : null,
      noneInMemory: sent.length > 0 && idx >= sent.length,
    };
    return (last.current = view);
    // Everything previewPrompt reads is listed, so the view follows any change to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, streamingId, cards, storyCardIds, chronicle, recap, thoughtsOn, profiles, activeProfileId, characters, personas, stories, activeStoryId]);
}

/** 8192 → "8k", 6140 → "6.1k", 512 → "512". */
export function shortTokens(n: number): string {
  if (n < 1000) return String(Math.max(0, Math.round(n)));
  if (n % 1024 === 0) return `${n / 1024}k`;
  const k = n / 1000;
  return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, "")}k`;
}

/** Splits a prompt's token use into setup (everything but the chat), chat history and reply room. */
export function usageParts(p: BuiltPrompt): { setup: number; history: number; reply: number; free: number } {
  const history = p.sections.find((s) => s.name.startsWith("Chat history"))?.tokens ?? 0;
  const setup = p.totalTokens - history;
  const reply = p.replyTokens;
  return { setup, history, reply, free: Math.max(0, p.contextSize - setup - history - reply) };
}
