import { useMemo } from "react";
import type { NarrativeCard } from "../core/cards/types";
import { locationPicture, type LocationPicture } from "../core/locationImages";
import { rawMessageText } from "../db/repo";
import { useStore } from "./store";

/** The open story's current location card, if it has one. */
export function useCurrentLocation(): NarrativeCard | null {
  return useStore((s) => {
    const story = s.stories.find((x) => x.id === s.activeStoryId);
    return (story?.currentLocationId && s.cards.find((c) => c.id === story.currentLocationId && c.type === "location")) || null;
  });
}

/** The picture a location shows right now in the open story (see core/locationImages). */
export function useLocationPicture(card: NarrativeCard | null): LocationPicture | null {
  const messages = useStore((s) => s.messages);
  const look = useStore((s) => s.sceneLook);
  return useMemo(
    () => (card ? locationPicture(card, messages.map((m) => ({ createdAt: m.createdAt, raw: rawMessageText(m) })), look) : null),
    [card, messages, look],
  );
}
