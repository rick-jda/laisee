import { useMemo } from "react";
import type { Persona } from "../core/cards/types";
import { DEFAULT_FORM, formTargetsFor, formsNow, type FormMap, type FormTarget } from "../core/forms";
import { playerInForm } from "../core/storyCast";
import { isNarrator, storyCharacter } from "../core/narrator";
import { messageForms, type Message } from "../db/repo";
import { useStore } from "./store";

/**
 * Everyone in the open story with Forms, and the Form each is in now: the
 * player's pick, else the newest one saved with a reply, else the default.
 * Both are empty when nobody in the story has Forms.
 */
export function useStoryForms(): { targets: FormTarget[]; now: FormMap } {
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const characters = useStore((s) => s.characters);
  const cards = useStore((s) => s.cards);
  const storyCardIds = useStore((s) => s.storyCardIds);
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  if (!story) return { targets: [], now: {} };
  const attached = new Set(storyCardIds);
  const targets = formTargetsFor(
    storyCharacter(story.characterId, characters),
    cards.filter((c) => attached.has(c.id)),
    characters,
    isNarrator,
    story.personaId ? (characters.find((c) => c.id === story.personaId) ?? null) : null,
  );
  if (!targets.length) return { targets, now: {} };
  const shown = messages.filter((m) => m.id !== streamingId);
  return { targets, now: formsNow(shown.map(messageForms), story.forms, targets) };
}

/**
 * The Form someone was in for one message: the one saved with it, else the
 * newest saved before it, else the default.
 */
export function formAt(messages: Message[], index: number, id: string): string {
  for (let i = index; i >= 0; i--) {
    const f = messageForms(messages[i]!)?.[id];
    if (f) return f;
  }
  return DEFAULT_FORM;
}

/**
 * formAt for every message at once, in one pass: entry i is the Form `id` was
 * in at message i. For lists redrawn often, such as while a reply streams in.
 */
export function formsTimeline(messages: Message[], id: string): string[] {
  const out: string[] = [];
  let form = DEFAULT_FORM;
  for (const m of messages) {
    form = messageForms(m)?.[id] || form;
    out.push(form);
  }
  return out;
}

/** The newest message from one side, scanning back from the end. */
export function lastOfRole(messages: Message[], role: Message["role"]): Message | undefined {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i]!.role === role) return messages[i];
  return undefined;
}

/**
 * The character the player plays, as the chat and the stage show them: in
 * the Form they're in now (at(i) gives the Form for message i instead), or
 * as they are when they have no Forms. player is null when nobody is played.
 */
export function usePlayerForms(): { player: Persona | null; target: FormTarget | null; at: (messages: Message[], index: number) => Persona | null } {
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const persona = useStore((s) => s.personas.find((p) => p.id === story?.personaId)) ?? null;
  const { targets, now } = useStoryForms();
  const target = persona ? (targets.find((t) => t.player && t.id === persona.id) ?? null) : null;
  const formNow = target ? now[target.id] : undefined;
  const character = target?.character;
  // Kept the same object while nothing changes, so the stage doesn't redraw for nothing.
  const player = useMemo(() => (character ? playerInForm(character, formNow) : persona), [character, formNow, persona]);
  if (!persona || !target) return { player: persona, target: null, at: () => persona };
  return { player, target, at: (messages, index) => playerInForm(target.character, formAt(messages, index, target.id)) };
}
