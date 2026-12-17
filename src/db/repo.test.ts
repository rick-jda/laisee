import { describe, expect, it } from "vitest";
import { memoryDb } from "../test/sqlite";
import type { Db } from "./types";
import { messageMood, messageText, Repo } from "./repo";

function repoWithClock() {
  let t = 1000;
  return new Repo(memoryDb(), () => ++t);
}

describe("Repo", () => {
  it("saves, updates and deletes connection profiles", async () => {
    const repo = repoWithClock();
    const p = {
      id: "p1",
      name: "Ollama",
      kind: "ollama" as const,
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "llama3",
      contextSize: 8192,
      maxTokens: 300,
      temperature: 0.8,
      samplers: { minP: 0.05, stop: ["User:"] },
      presetId: "mine",
    };
    await repo.saveProfile(p);
    await repo.saveProfile({ ...p, model: "mistral" });
    expect(await repo.listProfiles()).toEqual([{ ...p, model: "mistral" }]);
    await repo.deleteProfile("p1");
    expect(await repo.listProfiles()).toEqual([]);
  });

  it("reads connections saved before samplers existed as the defaults", async () => {
    const db = memoryDb();
    const repo = new Repo(db, () => 1);
    await repo.saveProfile({ id: "p", name: "K", kind: "koboldcpp", baseUrl: "http://127.0.0.1:5001/v1", model: "m", contextSize: 8192, maxTokens: 300, temperature: 0.8 });
    await db.execute("UPDATE connection_profiles SET samplers = NULL", []);
    const [p] = await repo.listProfiles();
    expect(p).toMatchObject({ samplers: { minP: 0.05, dryMultiplier: 0.8 }, presetId: "balanced" });
  });

  it("rolls a whole deletion back when one statement fails", async () => {
    const base = memoryDb();
    const failing: Db = {
      select: base.select,
      execute: base.execute,
      async transaction(statements: string[]) {
        // Fail after the first statement, like a constraint or a closed file.
        await base.transaction([statements[0]!, "SELECT * FROM no_such_table", ...statements.slice(1)]);
      },
    };
    const repo = new Repo(failing, () => 1);
    const story = await repo.createStory("Doomed");
    await repo.addMessage(story.id, "user", "hello", null);
    await expect(repo.deleteStory(story.id)).rejects.toThrow();
    // Nothing went: the story and its message are still there.
    expect(await repo.listStories()).toHaveLength(1);
    expect(await repo.listMessages(story.id)).toHaveLength(1);
    // And a healthy database deletes the same story completely.
    const healthy = new Repo(base, () => 1);
    await healthy.deleteStory(story.id);
    expect(await healthy.listStories()).toHaveLength(0);
  });

  it("stores settings", async () => {
    const repo = repoWithClock();
    expect(await repo.getSetting("activeProfile")).toBeNull();
    await repo.setSetting("activeProfile", "a");
    await repo.setSetting("activeProfile", "b");
    expect(await repo.getSetting("activeProfile")).toBe("b");
  });

  it("keeps messages in order and lists the latest story first", async () => {
    const repo = repoWithClock();
    const older = await repo.createStory("Older");
    const story = await repo.createStory("Tavern");
    const hi = await repo.addMessage(story.id, "user", "Hi", null);
    const reply = await repo.addMessage(story.id, "assistant", "", hi.id);
    await repo.setMessageText(reply, "Welcome, traveller.");
    await repo.addMessage(older.id, "user", "Back again", null);

    const msgs = await repo.listMessages(story.id);
    expect(msgs.map((m) => [m.role, messageText(m), m.parentId])).toEqual([
      ["user", "Hi", null],
      ["assistant", "Welcome, traveller.", hi.id],
    ]);
    expect((await repo.listStories()).map((s) => s.title)).toEqual(["Older", "Tavern"]);
  });

  it("renames a story and deletes it with its messages", async () => {
    const repo = repoWithClock();
    const story = await repo.createStory("Untitled");
    await repo.addMessage(story.id, "user", "Hi", null);
    await repo.updateStory(story.id, { title: "The heist" });
    expect((await repo.listStories())[0]).toMatchObject({ title: "The heist", systemPrompt: "" });
    await repo.deleteStory(story.id);
    expect(await repo.listStories()).toEqual([]);
    expect(await repo.listMessages(story.id)).toEqual([]);
  });
  it("stores a character's expressions", async () => {
    const repo = repoWithClock();
    const base = {
      id: "c1", name: "Mira", description: "", personality: "", scenario: "", firstMessage: "", alternateGreetings: [],
      exampleDialogue: "", systemPrompt: "", postHistoryInstructions: "", creatorNotes: "", creator: "", characterVersion: "",
      tags: [], avatar: "", sourceData: {},
    };
    await repo.saveCharacter(base);
    expect((await repo.getCharacter("c1"))!.expressions).toEqual([]);
    const expressions = [{ name: "smug", image: "data:image/png;base64,AAAA" }];
    await repo.saveCharacter({ ...base, expressions });
    expect((await repo.getCharacter("c1"))!.expressions).toEqual(expressions);
  });

  it("stores core sprites on a character, its Forms and an NPC card", async () => {
    const repo = repoWithClock();
    const pic = "data:image/png;base64,AAAA";
    const frame = { size: 1.2, distance: 1, x: 0, y: 0, crop: { top: 0, right: 0, bottom: 0, left: 0 } };
    const c = {
      id: "c1", name: "Mira", description: "", personality: "", scenario: "", firstMessage: "", alternateGreetings: [],
      exampleDialogue: "", systemPrompt: "", postHistoryInstructions: "", creatorNotes: "", creator: "", characterVersion: "",
      tags: [], avatar: "", sourceData: {}, sprite: pic,
      coreSprites: { attack: { image: pic, frame }, injured: { image: pic } },
      forms: [{ id: "f1", name: "Wolf", sprite: pic, coreSprites: { dying: { image: pic } } }],
    };
    await repo.saveCharacter(c);
    const back = (await repo.getCharacter("c1"))!;
    expect(back.coreSprites).toEqual(c.coreSprites);
    expect(back.forms![0]!.coreSprites).toEqual({ dying: { image: pic } });
    await repo.saveCharacter({ ...back, coreSprites: {} });
    expect((await repo.getCharacter("c1"))!.coreSprites).toBeUndefined();
  });

  it("keeps the mood each message was written under, per version, across reloads", async () => {
    const repo = repoWithClock();
    const story = await repo.createStory("Moods");
    const mine = await repo.addMessage(story.id, "user", "*grins*", null, "smug");
    let reply = await repo.addMessage(story.id, "assistant", "", mine.id);
    reply = await repo.setMessageText(reply, "<laisee-face>none</laisee-face>\nHi.", "angry");
    reply = await repo.addSwipe(reply, "Hello.", "");
    reply = await repo.setMessageText(reply, "Hello there."); // an edit keeps the saved moods
    let [a, b] = await repo.listMessages(story.id);
    expect(messageMood(a!)).toBe("smug");
    expect(b!.moods).toEqual(["angry", ""]);
    expect(messageMood(b!)).toBe("");
    b = await repo.setActiveSwipe(b!, 0);
    expect(messageMood(b)).toBe("angry");
    b = await repo.removeSwipe(b, 0);
    [a, b] = await repo.listMessages(story.id);
    expect(b!.swipes).toEqual(["Hello there."]);
    expect(b!.moods).toBeUndefined();
  });

  it("reads messages saved before moods were kept", async () => {
    const repo = repoWithClock();
    const story = await repo.createStory("Old");
    await repo.addMessage(story.id, "assistant", "Hi.", null);
    const [m] = await repo.listMessages(story.id);
    expect(m!.moods).toBeUndefined();
    expect(messageMood(m!)).toBe("");
  });
});

describe("Campaign IDs", () => {
  it("gives new stories a unique ID from the title, or the one asked for", async () => {
    const repo = repoWithClock();
    expect((await repo.createStory("The Drowned Bell")).campaignId).toBe("drowned-bell");
    expect((await repo.createStory("Drowned Bell")).campaignId).toBe("drowned-bell-2");
    expect((await repo.createStory("Other", { campaignId: "Sky Court" })).campaignId).toBe("sky-court");
    expect((await repo.listStories()).map((s) => s.campaignId).sort()).toEqual(["drowned-bell", "drowned-bell-2", "sky-court"]);
  });

  it("fills in IDs for older stories", async () => {
    const db = memoryDb();
    const repo = new Repo(db, () => 1);
    await repo.createStory("Salvage Run");
    await repo.createStory("Salvage Run");
    await db.execute("UPDATE stories SET campaign_id = ''", []);
    expect(await repo.ensureCampaignIds()).toBe(2);
    expect((await repo.listStories()).map((s) => s.campaignId).sort()).toEqual(["salvage-run", "salvage-run-2"]);
  });

  it("changes a story's ID only to a free one, and characters' details follow", async () => {
    const repo = repoWithClock();
    const a = await repo.createStory("Drowned Bell");
    await repo.createStory("Sky Court");
    const mira = { id: "m", name: "Mira", description: "", personality: "", scenario: "", firstMessage: "", alternateGreetings: [], exampleDialogue: "", systemPrompt: "", postHistoryInstructions: "", creatorNotes: "", creator: "", characterVersion: "", tags: [], avatar: "", sourceData: {} };
    await repo.saveCharacter({ ...mira, campaignDetails: [{ id: "d", campaigns: ["drowned-bell", "x"], text: "A spy." }] });
    expect(await repo.setCampaignId(a.id, "sky-court")).toBeNull();
    expect(await repo.setCampaignId(a.id, "The Bell")).toBe("the-bell");
    expect((await repo.getCharacter("m"))?.campaignDetails).toEqual([{ id: "d", campaigns: ["the-bell", "x"], text: "A spy." }]);
  });

  it("makes a sequel with the original's cast and cards, linked back, without its greeting or messages", async () => {
    const repo = repoWithClock();
    const base = { description: "", personality: "", scenario: "", alternateGreetings: [], exampleDialogue: "", systemPrompt: "", postHistoryInstructions: "", creatorNotes: "", creator: "", characterVersion: "", tags: [], avatar: "", sourceData: {} };
    await repo.saveCharacter({ ...base, id: "m", name: "Mira", firstMessage: "Hello again." });
    await repo.saveCharacter({ ...base, id: "p", name: "Ash", firstMessage: "" });
    await repo.saveCharacter({ ...base, id: "s", name: "Hobb", firstMessage: "" });
    await repo.saveCard({ id: "loc", type: "location", title: "Harbour", content: "Salt.", activation: "current", keywords: [], priority: 0 });
    const a = await repo.createStory("The Drowned Bell", { characterId: "m", personaId: "p" });
    await repo.setStoryCard(a.id, "loc", true);
    await repo.saveCastEntry(a.id, { characterId: "s", activation: "always", keywords: ["ferry"], priority: 2 });
    await repo.updateStory(a.id, { currentLocationId: "loc", systemPrompt: "Be terse." });
    await repo.addMessage(a.id, "user", "We go.", null);

    const b = (await repo.createSequelStory(a.id, { title: "The Drowned Bell II", campaignId: "drowned-bell", opening: "" }))!;
    expect(b).toMatchObject({ title: "The Drowned Bell II", characterId: "m", personaId: "p", prequelId: a.id, currentLocationId: "loc", systemPrompt: "Be terse." });
    expect(b.campaignId).toBe("drowned-bell-2");
    expect(await repo.storyCardIds(b.id)).toEqual(["loc"]);
    expect(await repo.listCast(b.id)).toEqual([{ characterId: "s", activation: "always", keywords: ["ferry"], priority: 2 }]);
    expect(await repo.listMessages(b.id)).toEqual([]);
    expect(await repo.sequelsOf(a.id)).toEqual([b.id]);

    const c = (await repo.createSequelStory(b.id, { title: "", campaignId: "bell-3", opening: "Years later." }))!;
    expect(c.title).toBe("The Drowned Bell II");
    expect((await repo.listMessages(c.id)).map((m) => m.swipes)).toEqual([["Years later."]]);
    await repo.deleteStory(b.id);
    expect((await repo.listStories()).find((s) => s.id === c.id)?.prequelId).toBeNull();
    expect(await repo.createSequelStory("gone", { title: "x", campaignId: "x", opening: "" })).toBeNull();
  });

  it("keeps a sequel's own recap card, and doesn't pass it on to the next sequel", async () => {
    const repo = repoWithClock();
    const a = await repo.createStory("The Drowned Bell");
    const recap = { id: "r", type: "custom" as const, title: "Previously on The Drowned Bell", content: "Ash raised the bell.", activation: "always" as const, keywords: [], priority: 0, sequelPart: "recap" as const };
    await repo.saveCard(recap);
    await repo.saveCard({ id: "lore", type: "lore", title: "Guild", content: "Thieves.", activation: "keyword", keywords: ["guild"], priority: 0 });
    await repo.setStoryCard(a.id, "r", true);
    await repo.setStoryCard(a.id, "lore", true);
    expect((await repo.listCards()).find((c) => c.id === "r")?.sequelPart).toBe("recap");
    expect((await repo.listCards()).find((c) => c.id === "lore")?.sequelPart).toBeUndefined();
    const b = (await repo.createSequelStory(a.id, { title: "II", campaignId: "bell-2", opening: "" }))!;
    expect(await repo.storyCardIds(b.id)).toEqual(["lore"]);
    expect((await repo.storyCardIds(a.id)).sort()).toEqual(["lore", "r"]);
  });

  it("keeps narrative cards' details, and they follow a story's new ID too", async () => {
    const repo = repoWithClock();
    const a = await repo.createStory("Drowned Bell");
    const lore = { id: "l", type: "lore" as const, title: "The Guild", content: "Thieves.", activation: "keyword" as const, keywords: ["guild"], priority: 0 };
    await repo.saveCard({ ...lore, campaignDetails: [{ id: "d", campaigns: ["drowned-bell"], text: "The Guild fell." }] });
    expect((await repo.listCards())[0]?.campaignDetails).toEqual([{ id: "d", campaigns: ["drowned-bell"], text: "The Guild fell." }]);
    await repo.setCampaignId(a.id, "bell-two");
    expect((await repo.listCards())[0]?.campaignDetails).toEqual([{ id: "d", campaigns: ["bell-two"], text: "The Guild fell." }]);
    await repo.saveCard(lore);
    expect((await repo.listCards())[0]?.campaignDetails).toBeUndefined();
  });

  it("keeps Right now sheets per reply version, and drops a removed version's sheet", async () => {
    const repo = repoWithClock();
    const story = await repo.createStory("Lighthouse");
    const hi = await repo.addMessage(story.id, "user", "Hi", null);
    let reply = await repo.addMessage(story.id, "assistant", "One", hi.id);
    reply = await repo.addSwipe(reply, "Two");
    reply = await repo.addSwipe(reply, "Three");
    const base = { storyId: story.id, turn: 2, messageId: reply.id, changed: [] };
    await repo.saveSheet({ ...base, id: "s0", swipe: 0, lines: { time: "dawn" }, changed: ["time"] });
    await repo.saveSheet({ ...base, id: "s1", swipe: 1, lines: { time: "noon" } });
    await repo.saveSheet({ ...base, id: "s2", swipe: 2, lines: { time: "dusk", here: "Wren" } });
    await repo.saveSheet({ ...base, id: "s2", swipe: 2, lines: { time: "night", here: "Wren" } });
    expect((await repo.listSheets(story.id)).map((s) => [s.id, s.swipe, s.lines.time])).toEqual([
      ["s0", 0, "dawn"],
      ["s1", 1, "noon"],
      ["s2", 2, "night"],
    ]);
    expect((await repo.listSheets(story.id))[0]!.changed).toEqual(["time"]);
    await repo.removeSwipe(reply, 1);
    expect((await repo.listSheets(story.id)).map((s) => [s.id, s.swipe])).toEqual([
      ["s0", 0],
      ["s2", 1],
    ]);
    await repo.deleteStory(story.id);
    expect(await repo.listSheets(story.id)).toEqual([]);
  });

});
