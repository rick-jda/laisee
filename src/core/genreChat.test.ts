import { describe, expect, it } from "vitest";
import { LIMITS } from "./limits";
import { emptyGenreDraft, genreCardFrom, genreSystemPrompt, genreTurns, mergeGenreCards, needsSaving, readGenreDraft, splitGenreReply, withLibraryGenre } from "./genreChat";
import type { NarrativeCard } from "./cards/types";

const ids = () => {
  let n = 0;
  return () => `id${++n}`;
};

const reply = `Here's a first take.

<laisee-card>
type: genre
title: Cozy fantasy
content:
Cozy fantasy. A gentle magical world where community matters more than conquest.
Tropes: found family, small magic shops, tea and baking.
Avoid: grimdark violence.
</laisee-card>

Want it warmer?`;

describe("genre chat", () => {
  it("takes the genre card out of Lacy's reply", () => {
    const { text, cards, writing } = splitGenreReply(reply);
    expect(writing).toBe(false);
    expect(text).toBe("Here's a first take.\n\nWant it warmer?");
    expect(cards).toEqual([{ title: "Cozy fantasy", content: expect.stringContaining("Tropes: found family") }]);
  });

  it("reads a card typed as something else as a genre", () => {
    const { cards } = splitGenreReply("<laisee-card>\ntype: rule\ntitle: Grim\ncontent:\nGrim and short.\n</laisee-card>");
    expect(cards).toEqual([{ title: "Grim", content: "Grim and short." }]);
  });

  it("hides a card while it streams in", () => {
    const { text, writing } = splitGenreReply("Writing it now.\n\n<laisee-card>\ntype: genre\ntitle: Co");
    expect(writing).toBe(true);
    expect(text).toBe("Writing it now.");
  });

  it("replaces a card written again with the same title, keeping its library link", () => {
    const make = ids();
    const first = mergeGenreCards([], [{ title: "Cozy fantasy", content: "v1" }], make);
    const saved = [{ ...first[0]!, savedId: "lib1" }];
    const next = mergeGenreCards(
      saved,
      [
        { title: "cozy fantasy", content: "v2" },
        { title: "Weird west", content: "w" },
      ],
      make,
    );
    expect(next).toEqual([
      { id: "id1", title: "cozy fantasy", content: "v2", savedId: "lib1" },
      { id: "id2", title: "Weird west", content: "w" },
    ]);
  });

  it("knows when a card needs saving", () => {
    const lib = [{ id: "lib1", title: "Noir", content: "Rain." }];
    expect(needsSaving({ id: "a", title: "Noir", content: "Rain." }, lib)).toBe(true);
    expect(needsSaving({ id: "a", title: "Noir", content: "Rain.", savedId: "lib1" }, lib)).toBe(false);
    expect(needsSaving({ id: "a", title: "Noir", content: "Rain and neon.", savedId: "lib1" }, lib)).toBe(true);
    expect(needsSaving({ id: "a", title: "Noir", content: "Rain.", savedId: "gone" }, lib)).toBe(true);
  });

  it("saves as a new genre card, or updates the one it came from", () => {
    const lib: NarrativeCard[] = [{ id: "lib1", type: "genre", title: "Noir", content: "Rain.", activation: "off", keywords: [], priority: 0 }];
    expect(genreCardFrom({ id: "a", title: " Weird west ", content: "Dust." }, lib, () => "new1")).toEqual({
      id: "new1",
      type: "genre",
      title: "Weird west",
      content: "Dust.",
      activation: "current",
      keywords: [],
      priority: 0,
    });
    expect(genreCardFrom({ id: "a", title: "Noir", content: "Neon.", savedId: "lib1" }, lib, () => "x")).toEqual({ ...lib[0], content: "Neon." });
  });

  it("asks for every part of a genre, within the card limit", () => {
    const p = genreSystemPrompt([], []);
    expect(p.startsWith("You are Lacy")).toBe(true);
    for (const part of ["Tropes:", "Conventions:", "Tone and themes:", "Style:", "Pacing:", "Stakes:", "Avoid:"]) expect(p).toContain(part);
    expect(p).toContain(`at most ${LIMITS.genre} characters`);
    expect(p).toContain("No genre card has been written");
  });

  it("tells Lacy the library's genres and the cards written so far", () => {
    const p = genreSystemPrompt([{ id: "a", title: "Weird west", content: "Dust." }], ["Noir", "Horror"]);
    expect(p).toContain("already has in their library: Noir, Horror");
    expect(p).toContain("[genre] Weird west\nDust.");
  });

  it("sends the system prompt and the chat without the greeting first", () => {
    const draft = { ...emptyGenreDraft(), messages: [...emptyGenreDraft().messages, { role: "user" as const, content: "Weird west" }] };
    const turns = genreTurns(draft, [], 8192, 512);
    expect(turns.map((t) => t.role)).toEqual(["system", "user"]);
  });

  it("opens a library genre to refine it", () => {
    const d = withLibraryGenre(emptyGenreDraft(), { id: "lib1", title: "Noir", content: "Rain." }, () => "c1");
    expect(d.cards).toEqual([{ id: "c1", title: "Noir", content: "Rain.", savedId: "lib1" }]);
    expect(d.messages.at(-1)).toMatchObject({ role: "assistant" });
    expect(d.messages.at(-1)!.content).toContain("Noir");
    // Opening it again refreshes the same card.
    const again = withLibraryGenre(d, { id: "lib1", title: "Noir", content: "Neon." }, () => "c2");
    expect(again.cards).toEqual([{ id: "c1", title: "Noir", content: "Neon.", savedId: "lib1" }]);
  });

  it("falls back to a fresh chat when the saved one is damaged", () => {
    expect(readGenreDraft("{oops")).toEqual(emptyGenreDraft());
    expect(readGenreDraft(null)).toEqual(emptyGenreDraft());
  });
});

describe("genre chat turns", () => {
  it("joins Lacy's reply and the app's refine line into one turn", () => {
    const d = withLibraryGenre(
      { messages: [...emptyGenreDraft().messages, { role: "user", content: "Noir" }, { role: "assistant", content: "Here it is." }], cards: [] },
      { id: "lib1", title: "Noir", content: "Rain." },
      () => "c1",
    );
    const turns = genreTurns({ ...d, messages: [...d.messages, { role: "user", content: "Darker" }] }, [], 8192, 512);
    expect(turns.map((t) => t.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(turns[2]!.content).toMatch(/^Here it is\.\n\nLet's work on \*\*Noir\*\*/);
  });
});
