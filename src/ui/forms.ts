import { DEFAULT_FORM, formTargetsFor, formsNow, type FormMap, type FormTarget } from "../core/forms";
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
