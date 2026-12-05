import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ImportedCharacter } from "../core/cards/characterCard";
import { MIGRATIONS, memoryDb } from "../test/sqlite";
import { messageForms, messageText, newId, Repo } from "./repo";

const repo = () => {
  let t = 0;
  return new Repo(memoryDb(), () => ++t);
};

const imported: ImportedCharacter = {
  spec: "v2",
  character: {
    name: "Mira",
    description: "Runs a tavern.",
    personality: "",
    scenario: "",
    firstMessage: "You're late.",
    alternateGreetings: ["Back again?"],
    exampleDialogue: "",
    systemPrompt: "",
    postHistoryInstructions: "",
    creatorNotes: "",
    creator: "",
    characterVersion: "",
    tags: ["fantasy"],
    avatar: "",
    sourceData: { extensions: { x: 1 } },
  },
  lore: [{ type: "lore", title: "Guild", content: "The guild rules.", activation: "keyword", keywords: ["guild"], priority: 2 }],
};

it("registers every migration file with the Rust side", () => {
  const lib = readFileSync(new URL("../../src-tauri/src/lib.rs", import.meta.url), "utf8");
  const included = [...lib.matchAll(/migrations\/([\w.]+\.sql)/g)].map((m) => m[1]);
  expect(included).toEqual(MIGRATIONS);
});

describe("characters and cards", () => {
  it("imports a character with its lorebook and starts a story from it", async () => {
    const r = repo();
    const mira = await r.importCharacter(imported);
    expect(await r.getCharacter(mira.id)).toMatchObject({ name: "Mira", tags: ["fantasy"], sourceData: { extensions: { x: 1 } } });
    const [guild] = await r.listCards();
    expect(guild).toMatchObject({ title: "Guild", keywords: ["guild"], priority: 2 });

    const story = await r.createStory("Tavern", { characterId: mira.id });
    expect(await r.storyCardIds(story.id)).toEqual([guild!.id]);
    const [greeting] = await r.listMessages(story.id);
    expect(greeting).toMatchObject({ role: "assistant", swipes: ["You're late.", "Back again?"], activeSwipe: 0 });
    expect(messageText(greeting!)).toBe("You're late.");
  });

  it("starts the bundled starter story in its first location, with every card attached", async () => {
    const { starterCharacter } = await import("../core/starter");
    const r = repo();
    const wren = await r.importCharacter(starterCharacter());
    const story = await r.createStory("Wreck", { characterId: wren.id });
    const cards = await r.listCards();
    expect(cards.find((c) => c.id === story.currentLocationId)?.title).toBe("The lamp room");
    expect((await r.listStories())[0]!.currentLocationId).toBe(story.currentLocationId);
    expect(await r.storyCardIds(story.id)).toHaveLength(cards.length);
    expect((await r.listMessages(story.id))[0]!.swipes).toHaveLength(2);
  });

  it("keeps the tone and moods set in a story", async () => {
    const r = repo();
    const story = await r.createStory("Heist");
    expect(story).toMatchObject({ tone: "", moods: {} });
    expect((await r.listStories())[0]).toMatchObject({ tone: "", moods: {} });
    await r.updateStory(story.id, { tone: "Serious", moods: { rick: "Happy", npc1: "quietly furious" } });
    expect((await r.listStories())[0]).toMatchObject({ tone: "Serious", moods: { rick: "Happy", npc1: "quietly furious" } });
    await r.updateStory(story.id, { tone: "", moods: {} });
    expect((await r.listStories())[0]).toMatchObject({ tone: "", moods: {} });
  });

  it("keeps whose thoughts the story follows", async () => {
    const r = repo();
    const story = await r.createStory("Heist");
    expect(story.thoughtsFocus).toBe("");
    await r.updateStory(story.id, { thoughtsFocus: "Odile" });
    expect((await r.listStories())[0]!.thoughtsFocus).toBe("Odile");
    await r.updateStory(story.id, { thoughtsFocus: "" });
    expect((await r.listStories())[0]!.thoughtsFocus).toBe("");
  });

  it("keeps Forms: the character's, the story's picks, and each reply's", async () => {
    const r = repo();
    const c = await r.importCharacter(imported);
    const forms = [{ id: "f1", name: "Disguise", displayName: "Sir Ashby", pronouns: "he/him", secret: true, knownBy: ["{{user}}"] }];
    await r.saveCharacter({ ...c, pronouns: "she/her", forms });
    expect(await r.getCharacter(c.id)).toMatchObject({ pronouns: "she/her", forms });
    const story = await r.createStory("Masquerade");
    expect(story.forms).toEqual({});
    await r.updateStory(story.id, { forms: { [c.id]: "f1" } });
    expect((await r.listStories())[0]!.forms).toEqual({ [c.id]: "f1" });
    const m = await r.addMessage(story.id, "assistant", "Hi", null, "", { [c.id]: "f1" });
    const swiped = await r.addSwipe(m, "Hello", "", { [c.id]: "default" });
    const [back] = await r.listMessages(story.id);
    expect(messageForms(back!)).toEqual({ [c.id]: "default" });
    expect(messageForms(await r.setActiveSwipe(swiped, 0))).toEqual({ [c.id]: "f1" });
    const fresh = await r.addMessage(story.id, "assistant", "Plain", null);
    expect(messageForms(fresh)).toBeUndefined();
  });

  it("keeps a character's Side Character Mode text", async () => {
    const r = repo();
    const c = await r.importCharacter(imported);
    expect((await r.getCharacter(c.id))!.side).toBeUndefined();
    await r.saveCharacter({ ...c, side: "A short version.", sideBasis: "abc:1" });
    expect(await r.getCharacter(c.id)).toMatchObject({ side: "A short version.", sideBasis: "abc:1" });
    await r.saveCharacter({ ...c, side: "  ", sideBasis: "abc:1" });
    const cleared = (await r.getCharacter(c.id))!;
    expect(cleared.side).toBeUndefined();
    expect(cleared.sideBasis).toBeUndefined();
  });

  it("attaches and detaches cards, and tracks the current location", async () => {
    const r = repo();
    const story = await r.createStory("Heist");
    const harbor = { id: newId(), type: "location" as const, title: "Harbor", content: "Docks", activation: "current" as const, keywords: [], priority: 0 };
    await r.saveCard(harbor);
    await r.setStoryCard(story.id, harbor.id, true);
    await r.setStoryCard(story.id, harbor.id, true); // twice is fine
    await r.updateStory(story.id, { currentLocationId: harbor.id, authorNote: "Rain all night." });
    expect((await r.listStories())[0]).toMatchObject({ currentLocationId: harbor.id, authorNote: "Rain all night." });

    await r.updateStory(story.id, { currentLocationId: null });
    expect((await r.listStories())[0]!.currentLocationId).toBeNull();

    await r.updateStory(story.id, { currentLocationId: harbor.id });
    await r.deleteCard(harbor.id);
    expect(await r.storyCardIds(story.id)).toEqual([]);
    expect((await r.listStories())[0]!.currentLocationId).toBeNull();
  });

  it("keeps stories when their character is deleted", async () => {
    const r = repo();
    const mira = await r.importCharacter(imported);
    const story = await r.createStory("Tavern", { characterId: mira.id });
    await r.deleteCharacter(mira.id);
    expect(await r.listCharacters()).toEqual([]);
    expect((await r.listStories())[0]).toMatchObject({ id: story.id, characterId: null });
    expect(await r.listCards()).toHaveLength(1);
  });

  it("saves personas", async () => {
    const r = repo();
    const ash = { id: newId(), name: "Ash", description: "A courier." };
    await r.savePersona(ash);
    await r.savePersona({ ...ash, description: "A courier with a debt." });
    expect(await r.listPersonas()).toEqual([{ ...ash, description: "A courier with a debt.", avatar: "", expressions: [] }]);
  });

  it("saves a persona's portrait and expressions", async () => {
    const r = repo();
    const p = { id: newId(), name: "Ash", description: "A courier.", avatar: "data:image/png;base64,AA", expressions: [{ name: "grin", image: "data:image/png;base64,BB" }] };
    await r.savePersona(p);
    expect(await r.listPersonas()).toEqual([p]);
  });
});

describe("swipes and chronicle", () => {
  it("adds, picks and removes swipes", async () => {
    const r = repo();
    const story = await r.createStory("S");
    let m = await r.addMessage(story.id, "assistant", "first", null);
    m = await r.addSwipe(m, "second");
    m = await r.addSwipe(m, "third");
    expect(m.activeSwipe).toBe(2);
    m = await r.setActiveSwipe(m, 1);
    m = await r.removeSwipe(m, 0);
    expect(m).toMatchObject({ swipes: ["second", "third"], activeSwipe: 0 });
    m = await r.removeSwipe(m, 1);
    m = await r.removeSwipe(m, 0); // the last one stays
    const [stored] = await r.listMessages(story.id);
    expect(stored).toMatchObject({ swipes: ["second"], activeSwipe: 0 });
  });

  it("stores chronicle entries and trims them from a turn on", async () => {
    const r = repo();
    const story = await r.createStory("S");
    const entry = (turn: number) => ({
      id: newId(), storyId: story.id, turn, summary: `turn ${turn}`, kind: "event" as const,
      cardIds: ["x"], keywords: ["k"], importance: 2 as const, pinned: false,
    });
    const a = entry(2);
    await r.saveChronicleEntry(a);
    await r.saveChronicleEntry(entry(4));
    await r.saveChronicleEntry({ ...a, pinned: true, summary: "edited" });
    await r.deleteChronicleFrom(story.id, 3);
    expect(await r.listChronicle(story.id)).toEqual([{ ...a, pinned: true, summary: "edited" }]);
    await r.deleteStory(story.id);
    expect(await r.listChronicle(story.id)).toEqual([]);
  });

  it("remembers draft cards", async () => {
    const r = repo();
    const c = { id: newId(), type: "custom" as const, title: "Lantern", content: "?", activation: "keyword" as const, keywords: ["lantern"], priority: 0, draft: true };
    await r.saveCard(c);
    expect(await r.listCards()).toEqual([c]);
    await r.saveCard({ ...c, draft: false });
    expect((await r.listCards())[0]!.draft).toBeUndefined();
  });
});

describe("linked NPC cards", () => {
  it("stores a location's sprite lighting, for its main image and each variant", async () => {
    const r = repo();
    const expressions = [{ name: "cellar", image: "data:image/png;base64,BB", light: { brightness: -80, warmth: 40 } }];
    await r.saveCard({ id: "l1", type: "location", title: "Inn", content: "", activation: "current", keywords: [], priority: 0, avatar: "data:image/png;base64,AA", expressions, light: { brightness: -20, warmth: 10 } });
    await r.saveCard({ id: "l2", type: "location", title: "Road", content: "", activation: "current", keywords: [], priority: 0, light: { brightness: 0, warmth: 0 } });
    const cards = await r.listCards();
    expect(cards.find((c) => c.id === "l1")).toMatchObject({ light: { brightness: -20, warmth: 10 }, expressions });
    expect("light" in cards.find((c) => c.id === "l2")!).toBe(false);
  });

  it("stores a card's link, portrait and expressions, and reads plain cards without them", async () => {
    const r = repo();
    const link = { kind: "character" as const, id: "c1", basis: "abc" };
    const expressions = [{ name: "angry", image: "data:image/png;base64,BBB" }];
    await r.saveCard({ id: "n1", type: "npc", title: "Mira", content: "Keeps the light.", activation: "keyword", keywords: ["Mira"], priority: 0, link });
    await r.saveCard({ id: "n2", type: "npc", title: "Copy", content: "x", activation: "keyword", keywords: [], priority: 0, avatar: "data:image/png;base64,AAA", expressions });
    await r.saveCard({ id: "l1", type: "lore", title: "Guild", content: "x", activation: "keyword", keywords: [], priority: 0 });
    const cards = await r.listCards();
    expect(cards.find((c) => c.id === "n1")).toMatchObject({ link });
    expect(cards.find((c) => c.id === "n2")).toMatchObject({ avatar: "data:image/png;base64,AAA", expressions });
    const plain = cards.find((c) => c.id === "l1")!;
    expect("link" in plain || "avatar" in plain || "expressions" in plain).toBe(false);
  });
});

describe("sprite framing", () => {
  const f = { size: 0.8, distance: 1.5, x: 0.1, y: -0.05, crop: { top: 0, right: 0.1, bottom: 0.2, left: 0.1 } };

  it("stores a character's, a persona's and an NPC's main sprite framing, and each variant's", async () => {
    const r = repo();
    const c = await r.importCharacter(imported);
    const sprites = [{ name: "angry", image: "data:image/png;base64,BB", frame: { ...f, size: 0.6 } }];
    await r.saveCharacter({ ...c, sprite: "data:image/png;base64,AA", spriteFrame: f, sprites });
    expect(await r.getCharacter(c.id)).toMatchObject({ spriteFrame: f, sprites });
    const p = { id: newId(), name: "Ash", description: "", avatar: "", expressions: [], sprite: "data:image/png;base64,CC", spriteFrame: f };
    await r.savePersona(p);
    expect((await r.listPersonas())[0]).toMatchObject({ spriteFrame: f });
    await r.saveCard({ id: "n1", type: "npc", title: "Hobb", content: "", activation: "keyword", keywords: [], priority: 0, sprite: "data:image/png;base64,DD", spriteFrame: f });
    expect((await r.listCards()).find((x) => x.id === "n1")).toMatchObject({ spriteFrame: f });
  });

  it("reads characters with no framing without it", async () => {
    const r = repo();
    const c = await r.importCharacter(imported);
    await r.saveCharacter({ ...c, spriteFrame: { size: 1, distance: 1, x: 0, y: 0, crop: { top: 0, right: 0, bottom: 0, left: 0 } } });
    expect("spriteFrame" in (await r.getCharacter(c.id))!).toBe(false);
  });

  it("keeps a Form's own main sprite framing", async () => {
    const r = repo();
    const c = await r.importCharacter(imported);
    const forms = [{ id: "f1", name: "Wolf", sprite: "data:image/png;base64,EE", spriteFrame: f }];
    await r.saveCharacter({ ...c, forms });
    expect((await r.getCharacter(c.id))!.forms).toEqual(forms);
  });
});

describe("dynamic shots", () => {
  const shots = [{ id: "s1", name: "Sword drawn", image: "data:image/png;base64,AA", keywords: ["draws her sword"], cooldown: 8, focus: { x: 0.4, y: 0.3 } }];

  it("stores shots on characters, personas and any narrative card", async () => {
    const r = repo();
    const c = await r.importCharacter(imported);
    expect("shots" in (await r.getCharacter(c.id))!).toBe(false);
    await r.saveCharacter({ ...c, shots });
    expect((await r.getCharacter(c.id))!.shots).toEqual(shots);
    await r.savePersona({ id: newId(), name: "Ash", description: "", avatar: "", expressions: [], shots });
    expect((await r.listPersonas())[0]!.shots).toEqual(shots);
    await r.saveCard({ id: "i1", type: "item", title: "Lantern", content: "", activation: "keyword", keywords: [], priority: 0, shots });
    expect((await r.listCards()).find((x) => x.id === "i1")!.shots).toEqual(shots);
  });
});
