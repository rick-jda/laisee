import { describe, expect, it } from "vitest";
import { activationsFor, CARD_TYPE_INFO, type NarrativeCard } from "./cards/types";
import { buildPrompt, type PromptInput } from "./promptBuilder";
import { libraryLabel, LIBRARY_KINDS } from "./library";
import { parsePlot, plotJson } from "./plot";
import {
  DEFAULT_GAP,
  EVENT_ADAPT,
  eventNote,
  eventSettingsJson,
  eventStatus,
  parseEventSettings,
  pruneFired,
  quietReplies,
  rollEvent,
  withFired,
  withoutFired,
  withQueued,
  type EventScene,
} from "./randomEvents";

const card = (c: Partial<NarrativeCard>): NarrativeCard => ({
  id: "e1",
  type: "event",
  title: "Bandit ambush",
  content: "Bandits ambush the party.",
  activation: "always",
  keywords: [],
  priority: 0,
  event: { chance: 30, locations: [], involved: [], repeatable: false },
  ...c,
});

/** A branch of alternating player turns and replies: u1, a1, u2, a2, ... */
const branch = (replies: number) =>
  Array.from({ length: replies }, (_, i) => [
    { id: `u${i + 1}`, role: "user" as const },
    { id: `a${i + 1}`, role: "assistant" as const },
  ]).flat();

const scene = (over: Partial<EventScene> = {}): EventScene => ({ events: {}, branch: branch(5), locationId: null, ...over });

describe("Random Event cards", () => {
  it("are a card type with its own library entry, in the story or off", () => {
    expect(CARD_TYPE_INFO.event.label).toBe("Random Event");
    expect(activationsFor("event")).toEqual(["always", "off"]);
    expect(LIBRARY_KINDS).toContain("event");
    expect(libraryLabel("event")).toBe("Random Events");
  });

  it("reads its settings with the defaults for anything missing or broken", () => {
    expect(parseEventSettings("")).toEqual({ chance: 30, locations: [], involved: [], repeatable: false });
    expect(parseEventSettings("not json")).toEqual({ chance: 30, locations: [], involved: [], repeatable: false });
    expect(parseEventSettings('{"chance":140,"locations":["a","a",3],"involved":["x"],"repeatable":true}')).toEqual({ chance: 100, locations: ["a"], involved: ["x"], repeatable: true });
    expect(parseEventSettings(eventSettingsJson({ chance: 12.6, locations: ["l"], involved: [], repeatable: false }))).toEqual({ chance: 13, locations: ["l"], involved: [], repeatable: false });
  });

  it("keeps its story state inside the plot, and drops what's broken", () => {
    const plot = { events: { fired: { a1: "e1" }, queued: "e2", gap: 4 } };
    expect(parsePlot(plotJson(plot))).toEqual(plot);
    expect(parsePlot('{"events":{"fired":{"a1":3},"gap":"x"}}')).toEqual({});
    expect(parsePlot('{"events":{"gap":500}}')).toEqual({ events: { gap: 50 } });
  });

  it("is ready at its chance, only at its locations", () => {
    const e = card({ event: { chance: 30, locations: ["forest", "cave"], involved: [], repeatable: false } });
    expect(eventStatus(e, scene({ locationId: "forest" }))).toBe("ready");
    expect(eventStatus(e, scene({ locationId: "town" }))).toBe("elsewhere");
    expect(eventStatus(e, scene({ locationId: null }))).toBe("elsewhere");
    expect(eventStatus(card({}), scene({ locationId: null }))).toBe("ready");
  });

  it("happens once per branch unless repeatable", () => {
    const s = scene({ branch: branch(10), events: { fired: { a2: "e1" } } });
    expect(eventStatus(card({}), s)).toBe("done");
    expect(eventStatus(card({ event: { chance: 30, locations: [], involved: [], repeatable: true } }), s)).toBe("ready");
    // A reply on another branch (not in this one) doesn't count.
    expect(eventStatus(card({}), scene({ events: { fired: { elsewhere: "e1" } } }))).toBe("ready");
  });

  it("rests for a few quiet replies after any event", () => {
    const other = card({ id: "e2" });
    const fired = { fired: { a3: "e1" } };
    expect(quietReplies(scene({ events: fired }))).toBe(2);
    expect(quietReplies(scene())).toBe(Infinity);
    expect(DEFAULT_GAP).toBe(3);
    expect(eventStatus(other, scene({ events: fired }))).toBe("resting");
    expect(eventStatus(other, scene({ events: { ...fired, gap: 2 } }))).toBe("ready");
    expect(eventStatus(other, scene({ branch: branch(6), events: fired }))).toBe("ready");
  });

  it("rolls each ready event at its chance and picks one of those that came up", () => {
    const a = card({ id: "a", event: { chance: 30, locations: [], involved: [], repeatable: false } });
    const b = card({ id: "b", event: { chance: 60, locations: [], involved: [], repeatable: false } });
    const seq = (...xs: number[]) => () => xs.shift() ?? 0;
    // a rolls 50 (miss at 30), b rolls 50 (hit at 60).
    expect(rollEvent([a, b], scene(), seq(0.5, 0.5, 0))).toBe("b");
    // Both miss.
    expect(rollEvent([a, b], scene(), seq(0.9, 0.9))).toBeNull();
    // Both hit: the last number picks between them.
    expect(rollEvent([a, b], scene(), seq(0.1, 0.1, 0.99))).toBe("b");
    expect(rollEvent([a, b], scene(), seq(0.1, 0.1, 0))).toBe("a");
    // 0% never happens, 100% always does.
    expect(rollEvent([card({ event: { chance: 0, locations: [], involved: [], repeatable: false } })], scene(), () => 0)).toBeNull();
    expect(rollEvent([card({ event: { chance: 100, locations: [], involved: [], repeatable: false } })], scene(), () => 0.999)).toBe("e1");
  });

  it("brings in a queued event whatever its chance, rest or place", () => {
    const e = card({ event: { chance: 0, locations: ["cave"], involved: [], repeatable: false } });
    const s = scene({ events: { queued: "e1", fired: { a5: "other" } } });
    expect(eventStatus(e, s)).toBe("queued");
    expect(rollEvent([e], s, () => 0.99)).toBe("e1");
  });

  it("notes which reply an event happened with, using up a queued one", () => {
    const after = withFired({ queued: "e1", gap: 2 }, "a6", "e1");
    expect(after).toEqual({ fired: { a6: "e1" }, gap: 2 });
    expect(withFired({ queued: "e2" }, "a6", "e1")).toEqual({ fired: { a6: "e1" }, queued: "e2" });
    expect(withoutFired(after, "a6")).toEqual({ gap: 2 });
    expect(withQueued(after, "e3")).toEqual({ ...after, queued: "e3" });
    expect(withQueued({ queued: "e3" }, null)).toEqual({});
    expect(pruneFired({ fired: { a1: "e1", gone: "e1" } }, new Set(["a1"]))).toEqual({ fired: { a1: "e1" } });
  });

  it("asks the model to adapt the event to the scene, naming who it involves", () => {
    const note = eventNote({ title: "Ambush", text: "Bandits attack.", involved: [{ id: "k", name: "Kestrel" }, { id: "m", name: "Moss", about: "A goblin scout." }] });
    expect(note).toBe(`Random event: Bandits attack. It involves Kestrel, Moss (new to the story: A goblin scout.). ${EVENT_ADAPT}`);
    expect(eventNote({ title: "Storm", text: "A storm breaks.", involved: [] })).toBe(`Random event: A storm breaks. ${EVENT_ADAPT}`);
  });
});

describe("Random Events in the prompt", () => {
  const base = (over: Partial<PromptInput> = {}): PromptInput => ({
    character: null,
    persona: null,
    cards: [],
    currentLocationId: null,
    history: [{ role: "user", content: "We walk on." }],
    authorNote: "Keep it tense.",
    contextSize: 100_000,
    maxTokens: 500,
    ...over,
  });
  const event = { title: "Bandit ambush", text: "Bandits ambush {{user}}.", involved: [{ id: "kes", name: "Kestrel" }] };

  it("goes with the newest message, after the sheet and before the Author's note, only for the reply it happens in", () => {
    const p = buildPrompt(base({ event, persona: { id: "p", name: "Ash", description: "" } as never, sheet: { time: "Dusk" } }));
    const last = p.turns.at(-1)!.content;
    expect(last).toContain("[Random event: Bandits ambush Ash. It involves Kestrel.");
    expect(last.indexOf("Dusk")).toBeLessThan(last.indexOf("Random event"));
    expect(last.indexOf("Random event")).toBeLessThan(last.indexOf("Keep it tense."));
    expect(p.sections.some((s) => s.name === "Random event: Bandit ambush")).toBe(true);
    // The card itself is never sent on its own.
    const quiet = buildPrompt(base({ cards: [card({ content: "Bandits ambush the party." })] }));
    expect(quiet.turns.map((t) => t.content).join("\n")).not.toContain("Bandits");
  });

  it("sends the side characters it involves for that reply, whatever their keywords", () => {
    const kes: NarrativeCard = { id: "kes", type: "npc", title: "Kestrel", content: "A sellsword with a scar.", activation: "keyword", keywords: ["kestrel"], priority: 0 };
    const without = buildPrompt(base({ cards: [kes] })).turns[0]!.content;
    expect(without).not.toContain("A sellsword");
    const withEvent = buildPrompt(base({ cards: [kes], event })).turns[0]!.content;
    expect(withEvent).toContain("A sellsword with a scar.");
  });

  it("stays out of Impersonate", () => {
    const p = buildPrompt(base({ event, impersonate: "Write Ash's next turn." }));
    expect(p.turns.map((t) => t.content).join("\n")).not.toContain("Random event");
  });
});
