import type { Character, Persona } from "./cards/types";
import type { ChronicleEntry } from "./chronicle";
import { fillMacros } from "./macros";
import { isEmptySheet, sheetLines, type SheetLines } from "./sceneSheet";
import { visibleText } from "./thoughts";

/** What a transcript needs; shaped like the app's own records. */
export interface StoryExportInput {
  story: { title: string; createdAt: number };
  messages: { role: string; swipes: string[]; activeSwipe: number; createdAt: number; images?: string[] }[];
  chronicle: ChronicleEntry[];
  /** The branch's running recap of older events, if one was written. */
  recap?: string | null;
  /** The branch's "Right now" sheet, pinned lines included. */
  sheet?: SheetLines | null;
  character: Character | null;
  persona: Persona | null;
}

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
