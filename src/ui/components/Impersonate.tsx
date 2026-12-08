import { useRef } from "react";
import { useStore } from "../store";

/**
 * Impersonate in the input box: the model writes the player's next turn as
 * their character, straight into the box, to edit before sending. What's
 * already typed is used as a direction and replaced by the written-out turn;
 * if nothing comes back it's put back as it was. Nothing is ever sent.
 */
export function useImpersonate(draft: string, setDraft: (text: string) => void) {
  const running = useStore((s) => s.impersonating);
  const name = useStore((s) => {
    const story = s.stories.find((x) => x.id === s.activeStoryId);
    return s.personas.find((p) => p.id === story?.personaId)?.name ?? "";
  });
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const run = async () => {
    const before = draftRef.current;
    const text = await useStore.getState().impersonate(before, setDraft);
    setDraft(text ?? before);
  };
  const title = `Write ${name ? `${name}'s` : "your"} next turn for you, to edit before sending. Anything already typed is used as a direction.`;
  return { running, run, title };
}

export type ImpersonateState = ReturnType<typeof useImpersonate>;
