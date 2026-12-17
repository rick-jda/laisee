import { afterEach, describe, expect, it } from "vitest";
import { chronicleAlong } from "./branches";
import { extractionTurns } from "./chronicle";
import { setLimitsProfile, LIMITS } from "./limits";
import { buildPrompt } from "./promptBuilder";
import {
  cleanLine,
  sheetAfterMove,
  sheetForPass,
  effectiveSheet,
  fitSheet,
  latestSheet,
  nextSheet,
  parseSheet,
  parseSheetPins,
  sheetLength,
  sheetNote,
  type SceneSheet,
} from "./sceneSheet";

afterEach(() => setLimitsProfile("standard"));

describe("parseSheet", () => {
  it("reads the now object from a full answer", () => {
    const answer = '{"now":{"time":"dusk, day 2","here":"Wren, Ash (lamp room)","things":"Ash has the torn page"},"entries":[],"scene":null}';
    expect(parseSheet(answer)).toEqual({ time: "dusk, day 2", here: "Wren, Ash (lamp room)", things: "Ash has the torn page" });
  });

  it("rescues the sheet from an answer whose rest is broken", () => {
    // What llama3.2 did in the real model check: a run-on list of nulls after the entries.
    const answer = '{"now":{"time":"evening","here":"Ash and Wren at the lighthouse"},"entries":[{"summary":"Ash and Wren return.","kind":"move"}, null, null, null, nu';
    expect(parseSheet(answer)).toEqual({ time: "evening", here: "Ash and Wren at the lighthouse" });
  });

  it("takes capitalised labels and ignores what isn't text", () => {
    expect(parseSheet('{"now":{"Time":"noon","goal":3,"tension":null}}')).toEqual({ time: "noon" });
  });

  it("is null without a usable sheet", () => {
    expect(parseSheet('{"entries":[]}')).toBeNull();
    expect(parseSheet('{"now":{}}')).toBeNull();
    expect(parseSheet('{"now":{"time":"noo')).toBeNull();
  });
});

describe("nextSheet", () => {
  const before = { time: "dusk", here: "Wren, Ash", things: "logbook in Wren's hand", condition: "Ash bruised" };

  it("changes only what the answer changed, and says which lines", () => {
    const r = nextSheet(before, { time: "dusk", here: "Wren, Ash, Tamsin Hale", things: "logbook on the desk" });
    expect(r.lines).toEqual({ ...before, here: "Wren, Ash, Tamsin Hale", things: "logbook on the desk" });
    expect(r.changed).toEqual(["here", "things"]);
  });

  it("keeps a line the answer left blank or as a placeholder, and clears one marked none", () => {
    const r = nextSheet(before, { time: "", here: "…", things: "unchanged", condition: "none" });
    expect(r.lines).toEqual({ time: "dusk", here: "Wren, Ash", things: "logbook in Wren's hand" });
    expect(r.changed).toEqual(["condition"]);
  });

  it("tidies lines: one line, no label, no quotes or full stop", () => {
    expect(nextSheet({}, { goal: 'Goal: "find who signalled the Merrow."\n' }).lines).toEqual({ goal: "find who signalled the Merrow" });
  });

  it("keeps the whole sheet within the story size's limit", () => {
    const long = "x".repeat(200);
    const r = nextSheet({}, { time: long, here: long, things: long, condition: long, goal: long, tension: long });
    expect(sheetLength(r.lines)).toBeLessThanOrEqual(LIMITS.sheet);
    expect(Object.keys(r.lines)).toHaveLength(6);
    setLimitsProfile("compact");
    expect(sheetLength(fitSheet(r.lines))).toBeLessThanOrEqual(200);
  });

  it("cuts an overlong line", () => {
    expect(cleanLine("y".repeat(500)).length).toBeLessThanOrEqual(120);
  });
});

describe("pins and the sheet on show", () => {
  it("lets pinned lines win", () => {
    expect(effectiveSheet({ time: "dusk", here: "Wren" }, { here: "Wren and Ash, Ash disguised" })).toEqual({ time: "dusk", here: "Wren and Ash, Ash disguised" });
  });

  it("reads pins safely", () => {
    expect(parseSheetPins('{"goal":"escape","time":"","x":"y"}')).toEqual({ goal: "escape" });
    expect(parseSheetPins("not json")).toEqual({});
    expect(parseSheetPins(null)).toEqual({});
  });

  it("follows the reply version and branch on show", () => {
    const sheet = (id: string, turn: number, messageId: string, swipe: number): SceneSheet => ({ id, storyId: "s", turn, messageId, swipe, lines: { time: id }, changed: [] });
    const sheets = [sheet("a", 2, "m2", 0), sheet("b", 4, "m4", 0), sheet("c", 4, "m4", 1), sheet("d", 4, "x4", 0)];
    const path = (swipe: number, last = "m4") => [
      { id: "m1", parentId: null, activeSwipe: 0 },
      { id: "m2", parentId: "m1", activeSwipe: 0 },
      { id: "m3", parentId: "m2", activeSwipe: 0 },
      { id: last, parentId: "m3", activeSwipe: swipe },
    ];
    expect(latestSheet(chronicleAlong(sheets, path(0)))?.id).toBe("b");
    expect(latestSheet(chronicleAlong(sheets, path(1)))?.id).toBe("c");
    expect(latestSheet(chronicleAlong(sheets, path(0, "x4")))?.id).toBe("d");
    // A version with no sheet of its own falls back to the one before it.
    expect(latestSheet(chronicleAlong(sheets, path(2)))?.id).toBe("a");
  });
});

describe("keeping time and here fresh", () => {
  it("offers pinned time and here to keep, and nothing to copy when only they are set", () => {
    expect(sheetForPass({ time: "night", here: "lamp room" }, { here: "Ash hidden in the loft" })).toEqual([
      "Current sheet:",
      "here: Ash hidden in the loft (fixed by the player; keep it)",
      "Earlier the time was: night (move it on if time passed).",
    ]);
    expect(sheetForPass({ here: "lamp room" }, {})).toEqual(["Current sheet: empty, fill in what the story has shown."]);
  });

  it("points Here at the new place after a move", () => {
    // The real model check: Here still said the lamp room four turns after the move.
    expect(sheetAfterMove({ time: "night", here: "The lamp room, Ash" }, "Saltmarrow village")).toEqual({ time: "night", here: "at Saltmarrow village" });
    expect(sheetAfterMove({}, "The Anchor")).toEqual({ here: "at The Anchor" });
  });

  it("leaves Here alone when it already names the place", () => {
    expect(sheetAfterMove({ here: "Wren and Ash in Saltmarrow Village square" }, "Saltmarrow village")).toBeNull();
    expect(sheetAfterMove({ here: "Wren at the lamp room" }, "The lamp room")).toBeNull();
    expect(sheetAfterMove({ here: "x" }, "  ")).toBeNull();
  });
});

describe("the sheet in prompts", () => {
  it("asks the chronicle pass for the sheet first, with the current one and who's present", () => {
    const [system, user] = extractionTurns({
      playerName: "Ash",
      characterName: "Wren",
      currentLocation: "The lamp room",
      cards: [],
      exchanges: [{ player: "Hi", reply: "Hello" }],
      known: [],
      sheet: { lines: { time: "dusk", here: "Wren, Ash" }, pins: { goal: "find the signaller" } },
      present: ["Wren", "Tamsin Hale"],
    });
    expect(system!.content).toContain('{"now":{"time":"…"');
    expect(system!.content).toContain("- now: the scene as it stands");
    // Time and here are written fresh, never offered to copy; the earlier time comes apart.
    expect(user!.content).toContain("Current sheet:\ngoal: find the signaller (fixed by the player; keep it)\nEarlier the time was: dusk (move it on if time passed).");
    expect(user!.content).not.toContain("here: Wren, Ash");
    expect(system!.content).toContain("Always write time and here fresh");
    expect(user!.content).toContain("Still in the scene at the end, by the story's own note: Wren, Tamsin Hale");
  });

  it("leaves the sheet out of the pass when none is asked for", () => {
    const [system] = extractionTurns({ playerName: "Ash", characterName: "Wren", currentLocation: null, cards: [], exchanges: [{ player: "", reply: "x" }], known: [] });
    expect(system!.content).not.toContain('"now"');
  });

  const input = (over: Partial<Parameters<typeof buildPrompt>[0]> = {}) => ({
    character: null,
    persona: { id: "p", name: "Ash", description: "A courier." },
    cards: [],
    currentLocationId: null,
    history: [
      { role: "assistant" as const, content: "The lamp gutters." },
      { role: "user" as const, content: "I look outside." },
    ],
    authorNote: "",
    contextSize: 100_000,
    maxTokens: 500,
    countTokens: (s: string) => s.length,
    ...over,
  });

  it("sends the sheet last, with the newest message, in a row of its own", () => {
    const r = buildPrompt(input({ sheet: { time: "dusk, day 2", things: "Ash has the torn page" } }));
    const last = r.turns.at(-1)!;
    expect(last.role).toBe("user");
    expect(last.content).toContain("I look outside.\n\n[Right now (background to keep to; don't repeat it in the story): Time: dusk, day 2. Things: Ash has the torn page.]\n[");
    const row = r.sections.find((s) => s.name === "Right now");
    expect(row?.tokens).toBe(`[${sheetNote({ time: "dusk, day 2", things: "Ash has the torn page" })}]`.length);
    expect(r.sections.some((s) => s.name === "Author's note and instructions")).toBe(true);
  });

  it("sends nothing for an empty sheet, and nothing while impersonating", () => {
    expect(buildPrompt(input({ sheet: {} })).sections.some((s) => s.name === "Right now")).toBe(false);
    const imp = buildPrompt(input({ sheet: { time: "dusk" }, impersonate: "[Write Ash's next turn.]" }));
    expect(imp.turns.map((t) => t.content).join("\n")).not.toContain("Right now");
  });
});
