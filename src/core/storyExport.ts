import type { Character, NarrativeCard, Persona } from "./cards/types";
import type { ChronicleEntry } from "./chronicle";
import { fillMacros } from "./macros";
import { isEmptySheet, sheetLines, type SheetLines } from "./sceneSheet";
import { visibleText } from "./thoughts";

/** What a story export needs; shaped like the app's own records. */
export interface StoryExportInput {
  story: {
    id: string;
    title: string;
    authorNote: string;
    currentLocationId: string | null;
    currentGenreId?: string | null;
    createdAt: number;
    tone?: string;
    moods?: Record<string, string>;
  };
  messages: { role: string; swipes: string[]; activeSwipe: number; createdAt: number; images?: string[] }[];
  chronicle: ChronicleEntry[];
  /** The branch's running recap of older events, if one was written. */
  recap?: string | null;
  /** The branch's "Right now" sheet, pinned lines included. */
  sheet?: SheetLines | null;
  cards: NarrativeCard[];
  character: Character | null;
  persona: Persona | null;
}

export const STORY_EXPORT_FORMAT = "laisee-story";
export const STORY_EXPORT_VERSION = 1;

/** A readable transcript: who said what, plus the chronicle at the end. */
export function storyToMarkdown(input: StoryExportInput): string {
  const char = input.character?.name ?? "Character";
  const user = input.persona?.name ?? "You";
  const fill = (t: string) => fillMacros(t, { char, user });
  const lines = [`# ${input.story.title}`, ""];
  const meta = [input.character && `With ${char}`, input.persona && `playing as ${user}`].filter(Boolean).join(", ");
  if (meta) lines.push(`_${meta}. Started ${new Date(input.story.createdAt).toLocaleDateString()}._`, "");
  for (const m of input.messages) {
    // Thoughts are private to the strip; the transcript reads like the chat.
    const text = visibleText(m.swipes[m.activeSwipe] ?? "").trim();
    const pictures = m.images?.length ? `_(${m.images.length === 1 ? "a picture" : `${m.images.length} pictures`})_` : "";
    if (!text && !pictures) continue;
    lines.push(`**${m.role === "user" ? user : char}:**`, "", ...(pictures ? [pictures, ""] : []), ...(text ? [fill(text), ""] : []));
  }
  if (input.recap?.trim()) lines.push("---", "", "## Story so far", "", fill(input.recap.trim()), "");
  if (!isEmptySheet(input.sheet)) lines.push("---", "", "## Right now", "", ...sheetLines(input.sheet!).map((l) => `- ${fill(l)}`), "");
  if (input.chronicle.length) {
    lines.push("---", "", "## Chronicle", "");
    for (const e of [...input.chronicle].sort((a, b) => a.turn - b.turn)) lines.push(`- Turn ${e.turn}: ${fill(e.summary)}`);
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * A full backup of one story: every message with all its versions, the
 * chronicle, and the cards attached to it. The character is referenced by
 * name; export it separately as a card to share it.
 */
export function storyToJson(input: StoryExportInput): string {
  const location = input.cards.find((c) => c.id === input.story.currentLocationId);
  const genre = input.cards.find((c) => c.id === input.story.currentGenreId);
  return JSON.stringify(
    {
      format: STORY_EXPORT_FORMAT,
      version: STORY_EXPORT_VERSION,
      title: input.story.title,
      createdAt: new Date(input.story.createdAt).toISOString(),
      character: input.character?.name ?? null,
      persona: input.persona ? { name: input.persona.name, description: input.persona.description } : null,
      authorNote: input.story.authorNote,
      tone: input.story.tone || null,
      moods: Object.fromEntries(
        Object.entries(input.story.moods ?? {}).flatMap(([id, mood]) => {
          const name = id === input.character?.id ? input.character.name : input.cards.find((c) => c.id === id)?.title;
          return name ? [[name, mood]] : [];
        }),
      ),
      currentLocation: location?.title ?? null,
      genre: genre?.title ?? null,
      messages: input.messages.map((m) => ({
        role: m.role,
        text: m.swipes[m.activeSwipe] ?? "",
        ...(m.swipes.length > 1 ? { versions: m.swipes, shown: m.activeSwipe } : {}),
        ...(m.images?.length ? { pictures: m.images } : {}),
        at: new Date(m.createdAt).toISOString(),
      })),
      chronicle: input.chronicle.map(({ turn, summary, kind, keywords, importance, pinned, cardIds }) => ({
        turn,
        summary,
        kind,
        keywords,
        importance,
        pinned,
        involves: cardIds.map((id) => input.cards.find((c) => c.id === id)?.title).filter(Boolean),
      })),
      ...(input.recap?.trim() ? { recap: input.recap.trim() } : {}),
      ...(!isEmptySheet(input.sheet) ? { rightNow: input.sheet } : {}),
      cards: input.cards.map(({ type, title, content, activation, keywords, priority, beats, targets, track, event }) => ({
        type,
        title,
        content,
        activation,
        keywords,
        priority,
        ...(type === "arc" ? { beats: (beats ?? []).map((b) => b.text) } : {}),
        // Targets by name, since ids mean nothing outside this app.
        ...(type === "trope" && targets?.length ? { targets: targets.map((t) => input.cards.find((c) => c.id === t.id)?.title ?? (t.id === input.character?.id ? input.character.name : "another card")) } : {}),
        ...(track ? { track } : {}),
        // A Random Event's settings, its locations and characters by name.
        ...(type === "event" && event
          ? {
              event: {
                chance: event.chance,
                repeatable: event.repeatable,
                locations: event.locations.map((id) => input.cards.find((c) => c.id === id)?.title ?? "another card"),
                involved: event.involved.map((id) => input.cards.find((c) => c.id === id)?.title ?? (id === input.character?.id ? input.character.name : "another character")),
              },
            }
          : {}),
      })),
    },
    null,
    2,
  );
}
