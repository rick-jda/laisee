import { describe, expect, it } from "vitest";
import { branchKey, branchScenesKey } from "../core/branches";
import { NARRATOR_ID } from "../core/narrator";
import { starterCharacter } from "../core/starter";
import { backupToJson, parseStoryBackup, planImport, type BackupRows, type Differing } from "../core/storyBackup";
import { memoryDb } from "../test/sqlite";
import { newId, Repo, type Story } from "./repo";

const PICTURE = "data:image/png;base64,aGk=";

async function library(): Promise<Repo> {
  const repo = new Repo(memoryDb());
  await repo.ensureNarrator();
  return repo;
}

/** A story with something in every place a story keeps things. */
async function fullStory(repo: Repo) {
  const starter = starterCharacter();
  const wren = await repo.importCharacter(starter);
  await repo.saveCharacter({ ...wren, avatar: PICTURE, sprite: PICTURE, forms: [{ id: "wolf", name: "Wolf" }] as never, campaignDetails: [{ id: "d1", campaigns: ["wreck"], text: "Knows the captain." }] });
  const me = await repo.importCharacter({ spec: "v2", character: { ...starter.character, name: "Ash" }, lore: [] });
  const side = await repo.importCharacter({ spec: "v2", character: { ...starter.character, name: "Tam's \"brother\"" }, lore: [] });
  const story = await repo.createStory("The wreck", { characterId: wren.id, personaId: me.id });
  await repo.saveCastEntry(story.id, { characterId: side.id, activation: "keyword", keywords: ["brother"], priority: 2 });
  const cards = await repo.listCards();
  const place = cards.find((c) => c.id === story.currentLocationId)!;
  const trope = { id: newId(), type: "trope" as const, title: "Slow burn", content: "Slowly.", activation: "always" as const, keywords: [], priority: 0, targets: [{ id: wren.id }], track: true };
  const event = { id: newId(), type: "event" as const, title: "Storm", content: "A storm.", activation: "always" as const, keywords: [], priority: 0, event: { chance: 30, locations: [place.id], involved: [side.id], repeatable: true } };
  for (const c of [trope, event]) {
    await repo.saveCard(c);
    await repo.setStoryCard(story.id, c.id, true);
  }
  const greeting = (await repo.listMessages(story.id))[0]!;
  const ask = await repo.addMessage(story.id, "user", "It's '; DROP TABLE stories; --", greeting.id, "", undefined, "*sly*", [PICTURE]);
  let reply = await repo.addMessage(story.id, "assistant", "One.", ask.id, "angry", { [wren.id]: "wolf" });
  reply = await repo.addSwipe(reply, "Two.", "calm");
  reply = await repo.setActiveSwipe(reply, 0);
  const fork = await repo.addMessage(story.id, "assistant", "Another way.", ask.id);
  await repo.updateStory(story.id, {
    authorNote: "Keep it short.",
    tone: "tense",
    moods: { [wren.id]: "angry" },
    forms: { [wren.id]: "wolf" },
    mainPov: "first",
    plot: { tropes: { [trope.id]: { progress: "A look.", pinned: true } }, events: { fired: { [reply.id]: event.id }, gap: 2 } },
  });
  const entry = { id: newId(), storyId: story.id, turn: 3, summary: "They met.", kind: "event" as const, cardIds: [wren.id, place.id], keywords: ["met"], importance: 2 as const, pinned: true, messageId: reply.id, swipe: 0 };
  await repo.saveChronicleEntry(entry);
  await repo.saveChronicleEntry({ ...entry, id: newId(), summary: "They parted.", replaces: entry.id });
  await repo.setChronicleRead(story.id, reply.id, 0, true);
  await repo.saveRecap({ id: newId(), storyId: story.id, messageId: reply.id, swipe: 0, uptoTurn: 3, text: "So far." });
  await repo.saveSheet({ id: newId(), storyId: story.id, messageId: reply.id, swipe: 0, turn: 3, lines: { time: "Night" }, changed: ["time"] });
  await repo.setSetting(branchKey(story.id), fork.id);
  await repo.setSetting(branchScenesKey(story.id), JSON.stringify({ "": "", [reply.id]: place.id }));
  await repo.setSetting("theme", "dark");
  return { story, wren, me, side, place, trope, event, reply, fork };
}

const save = async (repo: Repo, id: string) => backupToJson((await repo.storyBackupRows(id))!, 0);
const planFor = async (repo: Repo, json: string, differing: Differing = "library") => planImport(parseStoryBackup(json, newId), await repo.backupLibrary(), differing, newId, 99);
async function restore(repo: Repo, json: string, differing: Differing = "library") {
  const plan = await planFor(repo, json, differing);
  await repo.importBackup(plan);
  return plan;
}
const storyOf = async (repo: Repo, id: string): Promise<Story> => (await repo.listStories()).find((s) => s.id === id)!;
/** Rows in a fixed order, without the date an import sets. */
const settled = (rows: BackupRows) =>
  Object.fromEntries(Object.entries(rows).map(([t, list]) => [t, list.map((r) => JSON.stringify(t === "stories" ? { ...r, updated_at: 0 } : r)).sort()]));

describe("story backups", () => {
  it("brings everything back on another computer, exactly as it was", async () => {
    const here = await library();
    const { story } = await fullStory(here);
    const there = await library();
    const plan = await restore(there, await save(here, story.id));
    expect(plan.storyId).toBe(story.id);
    expect(plan.summary).toMatchObject({ messages: 4, branches: 2, chronicle: 2, storyExists: false, differing: [], same: 0 });
    const before = (await here.storyBackupRows(story.id))!;
    for (const [table, rows] of Object.entries(before)) expect(rows.length, table).toBeGreaterThan(0);
    expect(settled((await there.storyBackupRows(story.id))!)).toEqual(settled(before));
    expect(await there.getSetting("theme")).toBe(null);
  });

  it("brings back a deleted story and reuses the cards that are still here", async () => {
    const repo = await library();
    const { story } = await fullStory(repo);
    const json = await save(repo, story.id);
    const cards = await repo.listCards();
    const characters = await repo.listCharacters();
    await repo.deleteStory(story.id);
    const plan = await restore(repo, json);
    expect(plan.summary).toMatchObject({ storyExists: false, added: [], differing: [] });
    expect(await repo.listCards()).toEqual(cards);
    expect(await repo.listCharacters()).toEqual(characters);
    expect((await storyOf(repo, story.id)).campaignId).toBe("wreck");
    expect(await repo.listMessages(story.id)).toHaveLength(4);
  });

  it("adds a second copy beside a story that's still here, with every link pointing at the copy", async () => {
    const repo = await library();
    const { story, wren, event, trope } = await fullStory(repo);
    const before = settled((await repo.storyBackupRows(story.id))!);
    const plan = await restore(repo, await save(repo, story.id));
    expect(plan.summary.storyExists).toBe(true);
    const copy = await storyOf(repo, plan.storyId);
    expect(copy).toMatchObject({ title: "The wreck (restored)", campaignId: "wreck-2", characterId: wren.id, moods: { [wren.id]: "angry" } });

    const messages = await repo.listMessages(copy.id);
    const originals = new Set((await repo.listMessages(story.id)).map((m) => m.id));
    expect(messages.map((m) => m.swipes)).toEqual((await repo.listMessages(story.id)).map((m) => m.swipes));
    expect(messages.some((m) => originals.has(m.id) || originals.has(m.parentId!))).toBe(false);
    const reply = messages.find((m) => m.swipes[0] === "One.")!;
    expect(copy.plot).toEqual({ tropes: { [trope.id]: { progress: "A look.", pinned: true } }, events: { fired: { [reply.id]: event.id }, gap: 2 } });
    const [met, parted] = await repo.listChronicle(copy.id);
    expect(met!.messageId).toBe(reply.id);
    expect(parted!.replaces).toBe(met!.id);
    expect(await repo.getSetting(branchKey(copy.id))).toBe(messages.at(-1)!.id);
    expect(await repo.getSetting(branchScenesKey(copy.id))).toContain(reply.id);
    // Details for the original's campaign count in the copy too, and the original is as it was apart from that.
    expect((await repo.getCharacter(wren.id))!.campaignDetails).toEqual([{ id: "d1", campaigns: ["wreck", "wreck-2"], text: "Knows the captain." }]);
    const after = settled((await repo.storyBackupRows(story.id))!);
    expect({ ...after, characters: 0 }).toEqual({ ...before, characters: 0 });
  });

  it("never changes a card edited since: the library's is used, or the backup's comes as a copy", async () => {
    const repo = await library();
    const { story, place, event } = await fullStory(repo);
    const json = await save(repo, story.id);
    await repo.deleteStory(story.id);
    await repo.saveCard({ ...place, content: "Burnt down." });

    const kept = await restore(repo, json);
    expect(kept.summary.differing).toEqual([{ name: place.title, kind: "location" }]);
    expect((await storyOf(repo, kept.storyId)).currentLocationId).toBe(place.id);
    await repo.deleteStory(kept.storyId);

    const copied = await restore(repo, json, "copies");
    const now = (await storyOf(repo, copied.storyId)).currentLocationId!;
    expect(now).not.toBe(place.id);
    const cards = await repo.listCards();
    expect(cards.find((c) => c.id === now)!.content).toBe(place.content);
    expect(cards.find((c) => c.id === place.id)!.content).toBe("Burnt down.");
    expect(await repo.storyCardIds(copied.storyId)).toContain(event.id);
    await repo.deleteStory(copied.storyId);
    // The copy is recognized next time instead of being added again.
    expect((await planFor(repo, json, "copies")).summary).toMatchObject({ added: [], differing: [] });
  });

  it("gives a story another campaign ID when a different story has its own", async () => {
    const here = await library();
    const { story, wren } = await fullStory(here);
    const there = await library();
    await there.createStory("The wreck");
    await restore(there, await save(here, story.id));
    expect((await storyOf(there, story.id)).campaignId).toBe("wreck-2");
    expect((await there.getCharacter(wren.id))!.campaignDetails![0]!.campaigns).toEqual(["wreck-2"]);
  });

  it("uses this computer's Narrator, edited or not", async () => {
    const here = await library();
    const story = await here.createStory("Alone", { characterId: NARRATOR_ID });
    const there = await library();
    await there.saveCharacter({ ...(await there.getCharacter(NARRATOR_ID))!, description: "Mine." });
    const plan = await restore(there, await save(here, story.id), "copies");
    expect(plan.summary).toMatchObject({ added: [], differing: [], same: 1 });
    expect((await there.listCharacters()).map((c) => c.description)).toEqual(["Mine."]);
  });

  it("keeps the link to a prequel only where the prequel is", async () => {
    const here = await library();
    const first = await here.createStory("One");
    const second = (await here.createSequelStory(first.id, { title: "Two", campaignId: "two", opening: "" }))!;
    const json = await save(here, second.id);
    const there = await library();
    await restore(there, json);
    expect((await storyOf(there, second.id)).prequelId).toBe(null);
    await here.deleteStory(second.id);
    await restore(here, json);
    expect((await storyOf(here, second.id)).prequelId).toBe(first.id);
  });

  it("reads a backup from before a column existed", async () => {
    const here = await library();
    const { story } = await fullStory(here);
    const file = JSON.parse(await save(here, story.id));
    for (const c of file.tables.narrative_cards) delete c.event;
    for (const s of file.tables.stories) delete s.main_pov;
    const there = await library();
    await restore(there, JSON.stringify(file));
    expect((await storyOf(there, story.id)).mainPov).toBe("third");
  });
});

describe("backups that can't be used", () => {
  const broken = async (change: (file: { version: number; tables: Record<string, Record<string, unknown>[]> }) => void) => {
    const here = await library();
    const { story } = await fullStory(here);
    const file = JSON.parse(await save(here, story.id));
    change(file);
    return JSON.stringify(file);
  };
  const cases: [string, Parameters<typeof broken>[0], RegExp][] = [
    ["a newer version", (f) => (f.version = 3), /newer version/],
    ["a table from the future", (f) => (f.tables.weather = []), /newer version/],
    ["a column from the future", (f) => (f.tables.messages![0]!.weather = "x"), /newer version/],
    ["a column name that isn't one", (f) => (f.tables.messages![0]!['id") VALUES (1); --'] = "x"), /newer version/],
    ["no story", (f) => (f.tables.stories = []), /damaged/],
    ["a value of the wrong kind", (f) => (f.tables.messages![0]!.created_at = "yesterday"), /damaged/],
    ["messages in a circle", (f) => (f.tables.messages![0]!.parent_id = f.tables.messages![1]!.id), /circle/],
    ["a role there isn't", (f) => (f.tables.messages![3]!.role = "villain"), /nothing was imported/],
  ];
  it.each(cases)("refuses %s and saves nothing", async (_, change, message) => {
    const there = await library();
    await expect(restore(there, await broken(change))).rejects.toThrow(message);
    expect(await there.listStories()).toEqual([]);
    expect(await there.listCards()).toEqual([]);
    expect(await there.listCharacters()).toHaveLength(1);
  });

  it("refuses other files", () => {
    for (const text of ["", "hello", "[]", "{}", '{"spec":"chara_card_v2"}']) expect(() => parseStoryBackup(text, newId)).toThrow(/isn't a LAISEE story backup/);
  });

  it("never lets a backup change the app's own settings", async () => {
    const there = await library();
    await there.setSetting("theme", "light");
    const id = newId();
    await restore(there, await broken((f) => f.tables.settings!.push({ key: "theme", value: "dark" }, { key: `branchLeaf:${id}`, value: "x" })));
    expect(await there.getSetting("theme")).toBe("light");
    expect(await there.getSetting(`branchLeaf:${id}`)).toBe(null);
  });
});

describe("backups from before version 2", () => {
  const old = {
    format: "laisee-story",
    version: 1,
    title: "Old tale",
    createdAt: "2026-12-05T10:00:00.000Z",
    character: "Wren",
    persona: { name: "Ash", description: "A sailor." },
    authorNote: "Short.",
    tone: "calm",
    moods: { Wren: "angry" },
    currentLocation: "The lamp room",
    genre: null,
    messages: [
      { role: "assistant", text: "Hi.", versions: ["Hello.", "Hi."], shown: 1, at: "2026-12-05T10:00:00.000Z" },
      { role: "user", text: "Look.", pictures: [PICTURE], at: "2026-12-05T10:01:00.000Z" },
      { role: "assistant", text: "I see.", at: "2026-12-05T10:02:00.000Z" },
    ],
    chronicle: [{ turn: 3, summary: "Ash showed a picture.", kind: "event", keywords: ["picture"], importance: 2, pinned: true, involves: ["The lamp room", "Wren"] }],
    recap: "It began.",
    rightNow: { time: "Night" },
    cards: [
      { type: "location", title: "The lamp room", content: "High up.", activation: "current", keywords: [], priority: 0 },
      { type: "trope", title: "Slow burn", content: "Slowly.", activation: "always", keywords: [], priority: 0, targets: ["Wren", "another card"], track: true },
    ],
  };

  it("restores the branch it holds, using characters of the same name", async () => {
    const repo = await library();
    const wren = await repo.importCharacter({ spec: "v2", character: starterCharacter().character, lore: [] });
    const plan = await restore(repo, JSON.stringify(old));
    expect(plan.summary).toMatchObject({ partial: true, messages: 3, same: 1 });
    expect(plan.summary.added.map((x) => x.name)).toEqual(["Ash", "The lamp room", "Slow burn"]);
    const story = await storyOf(repo, plan.storyId);
    const cards = await repo.listCards();
    expect(story).toMatchObject({ title: "Old tale", characterId: wren.id, authorNote: "Short.", tone: "calm", moods: { [wren.id]: "angry" } });
    expect(cards.find((c) => c.id === story.currentLocationId)!.title).toBe("The lamp room");
    expect(cards.find((c) => c.type === "trope")).toMatchObject({ targets: [{ id: wren.id }], track: true });
    expect((await repo.getCharacter(story.personaId!))!.description).toBe("A sailor.");
    const messages = await repo.listMessages(story.id);
    expect(messages.map((m) => m.parentId)).toEqual([null, messages[0]!.id, messages[1]!.id]);
    expect(messages[0]).toMatchObject({ swipes: ["Hello.", "Hi."], activeSwipe: 1 });
    expect(messages[1]!.images).toEqual([PICTURE]);
    expect((await repo.listChronicle(story.id))[0]).toMatchObject({ messageId: messages[2]!.id, pinned: true, cardIds: [story.currentLocationId, wren.id] });
    expect((await repo.listChronicleReads(story.id)).length).toBe(3);
    expect((await repo.listRecaps(story.id))[0]!.text).toBe("It began.");
    expect((await repo.listSheets(story.id))[0]!.lines).toEqual({ time: "Night" });
  });
});
