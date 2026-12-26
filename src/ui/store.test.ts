import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messageMood, rawMessageText, Repo } from "../db/repo";
import { memoryDb } from "../test/sqlite";
import { startServer, streamReply } from "../test/mockServer";
import type { ConnectionProfile } from "../core/types";

const repo = new Repo(memoryDb());
vi.mock("../platform", () => ({
  httpFetch: (url: string, init: RequestInit) => fetch(url, init),
  getRepo: async () => repo,
  apiKeys: { get: async () => undefined, set: async () => {} },
  saveFile: async () => false,
}));
vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 0));

const { useStore } = await import("./store");

/** A model server that answers "Reply 1", "Reply 2"… and keeps each chat request it got. */
async function countingServer() {
  const requests: { messages: { role: string; content: string }[] }[] = [];
  const server = await startServer((req, body, res) => {
    if (!req.url?.endsWith("/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    requests.push(JSON.parse(body));
    streamReply(res, ["Reply ", String(requests.length)]);
  });
  return { ...server, requests };
}

describe("hidden reroll", () => {
  let server: Awaited<ReturnType<typeof countingServer>>;
  beforeEach(async () => {
    server = await countingServer();
    const profile: ConnectionProfile = {
      id: "p1",
      name: "Test",
      kind: "lmstudio",
      baseUrl: server.url,
      model: "test-model",
      contextSize: 8192,
      maxTokens: 200,
      temperature: 0.8,
    };
    await repo.ensureNarrator();
    // Reset the flag the tests below set: leaking it true would double every
    // later describe's replies and keep only the second pass.
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, hiddenReroll: false });
    await useStore.getState().newStory();
  });
  afterEach(() => server.close());

  it("writes the reply to a new turn twice and keeps only the second", async () => {
    useStore.setState({ hiddenReroll: true });
    const passes: boolean[] = [];
    const unsub = useStore.subscribe((s) => passes.push(s.hiddenPass));
    await useStore.getState().send("I open the door.");
    unsub();

    expect(server.requests).toHaveLength(2);
    // Both passes get the very same prompt, ending with the player's turn.
    expect(server.requests[1]!.messages).toEqual(server.requests[0]!.messages);
    expect(JSON.stringify(server.requests[0]!.messages.at(-1))).toContain("I open the door.");
    const msgs = useStore.getState().messages;
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(msgs[1]!.swipes).toEqual(["Reply 2"]);
    // The thrown-away reply was never saved.
    const saved = await repo.listMessages(msgs[1]!.storyId);
    expect(JSON.stringify(saved)).not.toContain("Reply 1");
    expect(passes).toContain(true);
    expect(useStore.getState().hiddenPass).toBe(false);
  });

  it("is skipped for rerolls and when turned off", async () => {
    useStore.setState({ hiddenReroll: false });
    await useStore.getState().send("Hello.");
    expect(server.requests).toHaveLength(1);
    useStore.setState({ hiddenReroll: true });
    await useStore.getState().regenerate();
    expect(server.requests).toHaveLength(2);
    // A reroll sends the same prompt the first reply was written from.
    expect(server.requests[1]!.messages).toEqual(server.requests[0]!.messages);
    expect(useStore.getState().messages.at(-1)!.swipes).toEqual(["Reply 1", "Reply 2"]);
  });
});

describe("send races and save failures", () => {
  let server: Awaited<ReturnType<typeof countingServer>>;
  beforeEach(async () => {
    server = await countingServer();
    const profile: ConnectionProfile = {
      id: "p1",
      name: "Test",
      kind: "lmstudio",
      baseUrl: server.url,
      model: "test-model",
      contextSize: 8192,
      maxTokens: 200,
      temperature: 0.8,
    };
    await repo.ensureNarrator();
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, hiddenReroll: false });
    await useStore.getState().newStory();
  });
  afterEach(() => {
    server.close();
    vi.restoreAllMocks();
  });

  it("a second send while the first is still writing starts no parallel reply", async () => {
    await Promise.all([useStore.getState().send("I open the door."), useStore.getState().send("And again?")]);
    expect(server.requests).toHaveLength(1);
    const msgs = useStore.getState().messages;
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(useStore.getState().streamingId).toBe(null);
  });

  it("a story switch while the send is writing keeps the message in the story it was typed in", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const origAdd = repo.addMessage.bind(repo);
    const spy = vi.spyOn(repo, "addMessage").mockImplementationOnce(async (...args: Parameters<Repo["addMessage"]>) => {
      await gate;
      return origAdd(...args);
    });
    const sending = useStore.getState().send("I open the door.");
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    const typedIn = useStore.getState().activeStoryId!;
    await useStore.getState().newStory();
    release();
    await sending;
    // The message is saved where it was typed; the story open now shows none of it.
    const saved = await repo.listMessages(typedIn);
    expect(saved.map((m) => m.role)).toContain("user");
    expect(useStore.getState().messages.some((m) => m.role === "user")).toBe(false);
    expect(useStore.getState().streamingId).toBe(null);
  });

  it("Stop pressed before the reply starts streaming ends the send", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const origAdd = repo.addMessage.bind(repo);
    const spy = vi.spyOn(repo, "addMessage").mockImplementationOnce(async (...args: Parameters<Repo["addMessage"]>) => {
      await gate;
      return origAdd(...args);
    });
    const sending = useStore.getState().send("I open the door.");
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    useStore.getState().stop();
    release();
    await sending;
    expect(server.requests).toHaveLength(0);
    expect(useStore.getState().messages.map((m) => m.role)).toEqual(["user"]);
    expect(useStore.getState().streamingId).toBe(null);
  });

  it("a story switch while the reply bubble is saved leaves the new story alone", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const origAdd = repo.addMessage.bind(repo);
    const spy = vi.spyOn(repo, "addMessage").mockImplementation(async (...args: Parameters<Repo["addMessage"]>) => {
      if (args[1] === "assistant" && args[2] === "") await gate;
      return origAdd(...args);
    });
    const typedIn = useStore.getState().activeStoryId!;
    const sending = useStore.getState().send("I open the door.");
    await vi.waitFor(() => expect(spy.mock.calls.some((c) => c[1] === "assistant")).toBe(true));
    spy.mockRestore();
    await useStore.getState().newStory();
    const now = useStore.getState().activeStoryId!;
    release();
    await sending;
    expect(server.requests).toHaveLength(0);
    expect(useStore.getState().messages).toEqual([]);
    expect(await repo.getSetting(`branchLeaf:${now}`)).toBeFalsy();
    // No empty reply is left behind in the story the message was typed in.
    expect((await repo.listMessages(typedIn)).map((m) => m.role)).toEqual(["user"]);
  });

  it("a reply whose save fails clears the stream state and shows the error", async () => {
    vi.spyOn(repo, "setMessageText").mockRejectedValueOnce(new Error("disk on fire"));
    await useStore.getState().send("I open the door.");
    const s = useStore.getState();
    expect(s.streamingId).toBe(null);
    expect(s.error).toBe("disk on fire");
    expect(s.messages.map((m) => m.role)).toEqual(["user"]);
    // The branch pointer moves back to the player's message, not the deleted bubble.
    expect(await repo.getSetting(`branchLeaf:${s.activeStoryId}`)).toBe(s.messages[0]!.id);
  });
});

describe("moving from the location dropdown", () => {
  let server: Awaited<ReturnType<typeof countingServer>>;
  const place = (id: string, title: string, content: string) => ({ id, type: "location" as const, title, content, activation: "current" as const, keywords: [title], priority: 0 });
  beforeEach(async () => {
    server = await countingServer();
    const profile: ConnectionProfile = {
      id: "p1",
      name: "Test",
      kind: "lmstudio",
      baseUrl: server.url,
      model: "test-model",
      contextSize: 8192,
      maxTokens: 200,
      temperature: 0.8,
    };
    await repo.ensureNarrator();
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, hiddenReroll: false });
    await useStore.getState().newStory();
    const s = useStore.getState();
    await s.saveCard(place("camp", "The Camp", "Tents by a river."));
    await s.saveCard(place("salt", "Saltmarrow Village", "A grey fishing village."));
    await s.setStoryCard("camp", true);
    await s.setStoryCard("salt", true);
    await s.updateStory({ currentLocationId: "camp" });
  });
  afterEach(() => server.close());
  const current = () => useStore.getState().stories.find((x) => x.id === useStore.getState().activeStoryId)!.currentLocationId;

  it("writes a travel reply from the old place, then switches the scene", async () => {
    await useStore.getState().send("We pack up.");
    const moved = await useStore.getState().travelTo("salt");
    expect(moved).toBe(true);
    expect(server.requests).toHaveLength(2);
    // The travel reply is written while the story is still at the old place.
    const sent = JSON.stringify(server.requests[1]!.messages);
    expect(sent).toContain("Tents by a river.");
    expect(sent).toContain("goes from The Camp to Saltmarrow Village now");
    expect(sent).toContain("About Saltmarrow Village: A grey fishing village.");
    const msgs = useStore.getState().messages;
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "assistant"]);
    expect(msgs.at(-1)!.swipes).toEqual(["Reply 2"]);
    expect(current()).toBe("salt");
  });

  it("switches without a reply before the story starts or when going nowhere in particular", async () => {
    expect(await useStore.getState().travelTo("salt")).toBe(true);
    expect(current()).toBe("salt");
    expect(server.requests).toHaveLength(0);
    await useStore.getState().send("Hello.");
    expect(await useStore.getState().travelTo(null)).toBe(true);
    expect(current()).toBe(null);
    expect(server.requests).toHaveLength(1);
  });

  it("marks the move for the Visual Novel stage while its reply is written, not in the chat view", async () => {
    await useStore.getState().send("We pack up.");
    useStore.setState({ chatMode: "vn", travel: null });
    const going = useStore.getState().travelTo("salt");
    // Set before the reply streams, so the stage can send the sprites away first.
    await new Promise((r) => setTimeout(r, 0));
    const travel = useStore.getState().travel;
    expect(travel).toMatchObject({ toId: "salt" });
    await going;
    expect(useStore.getState().travel?.messageId).toBe(useStore.getState().messages.at(-1)!.id);
    useStore.getState().endTravel("someone else");
    expect(useStore.getState().travel).not.toBeNull();
    useStore.getState().endTravel(travel!.messageId);
    expect(useStore.getState().travel).toBeNull();
    useStore.setState({ chatMode: "chat" });
    await useStore.getState().travelTo("camp");
    expect(useStore.getState().travel).toBeNull();
  });

  it("stays put when no reply comes back", async () => {
    await useStore.getState().send("We pack up.");
    server.close();
    expect(await useStore.getState().travelTo("salt")).toBe(false);
    expect(current()).toBe("camp");
    expect(useStore.getState().travel).toBeNull();
    expect(useStore.getState().messages).toHaveLength(2);
  });
});

describe("[bracket] form switches", () => {
  let server: Awaited<ReturnType<typeof countingServer>>;
  beforeEach(async () => {
    server = await countingServer();
    const profile: ConnectionProfile = { id: "p1", name: "Test", kind: "lmstudio", baseUrl: server.url, model: "test-model", contextSize: 8192, maxTokens: 200, temperature: 0.8 };
    await repo.ensureNarrator();
    await useStore.getState().saveCharacter({
      id: "elinor",
      name: "Elinor",
      description: "A noblewoman.",
      personality: "",
      scenario: "",
      firstMessage: "",
      alternateGreetings: [],
      exampleDialogue: "",
      systemPrompt: "",
      postHistoryInstructions: "",
      creatorNotes: "",
      creator: "",
      characterVersion: "",
      tags: [],
      avatar: "",
      expressions: [],
      sprites: [],
      pronouns: "she/her",
      forms: [{ id: "mag", name: "Magician", pronouns: "he/him" }],
      sourceData: {},
    } as Parameters<ReturnType<typeof useStore.getState>["saveCharacter"]>[0]);
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, hiddenReroll: false });
    await useStore.getState().newStory("elinor");
  });
  afterEach(() => server.close());

  it("switches the Form, takes over from the switcher, and sends the word without brackets", async () => {
    const story = () => useStore.getState().stories.find((s) => s.id === useStore.getState().activeStoryId)!;
    await useStore.getState().setForm("elinor", "default");
    expect(story().forms).toEqual({ elinor: "default" });
    await useStore.getState().send("Elinor puts on the [Magician] outfit.");
    expect(story().forms).toEqual({});
    const sent = server.requests[0]!.messages;
    expect(sent.at(-1)!.content).toContain("Elinor puts on the Magician outfit.");
    expect(sent[0]!.content).toContain("Current form: Magician");
    const user = useStore.getState().messages.find((m) => m.role === "user")!;
    expect(user.forms?.[0]).toEqual({ elinor: "mag" });
    // The reply carries the Form on.
    expect(useStore.getState().messages.at(-1)!.forms?.[0]).toEqual({ elinor: "mag" });

    await useStore.getState().send("[Elinor] takes the hat off.");
    expect(useStore.getState().messages.at(-1)!.forms?.[0]).toEqual({ elinor: "default" });
  });

  it("reads [Form] brackets and *moods* in the Author's note as if typed in the message", async () => {
    useStore.setState({ noteOnce: true });
    await useStore.getState().updateStory({ authorNote: "*smug* Elinor is the [Magician] tonight." });
    await useStore.getState().send("I watch the show.");
    const user = useStore.getState().messages.find((m) => m.role === "user")!;
    expect(user.forms?.[0]).toEqual({ elinor: "mag" });
    // Kept with the message, so its mood and Form still count once the note is cleared.
    expect(user.note).toBe("*smug* Elinor is the [Magician] tonight.");
    expect((await repo.listMessages(user.storyId)).find((m) => m.id === user.id)!.note).toBe(user.note);
    const sent = JSON.stringify(server.requests[0]!.messages);
    expect(sent).toContain("Elinor is the Magician tonight.");
    expect(sent).not.toContain("[Magician]");
    expect(useStore.getState().messages.at(-1)!.forms?.[0]).toEqual({ elinor: "mag" });
  });

  it("lets the message win over the note", async () => {
    await useStore.getState().send("Elinor puts on the [Magician] outfit.");
    await useStore.getState().updateStory({ authorNote: "Elinor stays the [Magician]." });
    await useStore.getState().send("[Elinor] takes the hat off.");
    const user = useStore.getState().messages.filter((m) => m.role === "user").at(-1)!;
    expect(user.forms?.[0]).toEqual({ elinor: "default" });
    expect(useStore.getState().messages.at(-1)!.forms?.[0]).toEqual({ elinor: "default" });
  });

  it("keeps no note on the message when it has no cues", async () => {
    await useStore.getState().updateStory({ authorNote: "Keep it short." });
    await useStore.getState().send("Hello.");
    expect(useStore.getState().messages.find((m) => m.role === "user")!.note).toBeUndefined();
  });
});

describe("Author's note removed after the next message", () => {
  let server: Awaited<ReturnType<typeof countingServer>>;
  beforeEach(async () => {
    server = await countingServer();
    const profile: ConnectionProfile = {
      id: "p1",
      name: "Test",
      kind: "lmstudio",
      baseUrl: server.url,
      model: "test-model",
      contextSize: 8192,
      maxTokens: 200,
      temperature: 0.8,
    };
    await repo.ensureNarrator();
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, hiddenReroll: false, noteOnce: true });
    await useStore.getState().newStory();
  });
  afterEach(() => server.close());
  const note = () => useStore.getState().stories.find((x) => x.id === useStore.getState().activeStoryId)!.authorNote;
  const NOTE = "The storm is getting worse.";

  it("goes out with the next reply, then is cleared; a reroll of that reply still gets it", async () => {
    await useStore.getState().updateStory({ authorNote: NOTE });
    await useStore.getState().send("I look outside.");
    expect(JSON.stringify(server.requests[0]!.messages)).toContain(NOTE);
    expect(note()).toBe("");
    await useStore.getState().regenerate();
    expect(JSON.stringify(server.requests[1]!.messages)).toContain(NOTE);
    await useStore.getState().send("I close the shutters.");
    expect(JSON.stringify(server.requests[2]!.messages)).not.toContain(NOTE);
  });

  it("stays for every reply when the toggle is off", async () => {
    useStore.setState({ noteOnce: false });
    await useStore.getState().updateStory({ authorNote: NOTE });
    await useStore.getState().send("I look outside.");
    await useStore.getState().send("I close the shutters.");
    expect(note()).toBe(NOTE);
    expect(JSON.stringify(server.requests[1]!.messages)).toContain(NOTE);
  });
});

describe("planning a sequel with Lacy", () => {
  let server: Awaited<ReturnType<typeof startServer>>;
  const requests: string[] = [];
  beforeEach(async () => {
    requests.length = 0;
    // Answers by what the request asks for, like a model would.
    server = await startServer((req, body, res) => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      const system = (JSON.parse(body) as { messages: { content: string }[] }).messages[0]!.content;
      requests.push(system);
      const answer = system.includes("You are Lacy")
        ? "Done.\n<laisee-card>\ntype: campaign_details\ntitle: Hobb\ncontent:\nHobb now runs the docks.\n</laisee-card>"
        : system.includes("Previously on…\" recap")
        ? "Ash rang the drowned bell and broke the curse."
        : system.includes("relationship ledger")
          ? "NOTHING"
          : system.includes("open threads")
            ? "- The sailors were never laid to rest."
            : system.includes("Hobb, a main character")
                ? "Hobb lost his ferry in the storm."
                : "NOTHING";
      streamReply(res, [answer]);
    });
    const profile: ConnectionProfile = { id: "p1", name: "Test", kind: "lmstudio", baseUrl: server.url, model: "test-model", contextSize: 8192, maxTokens: 200, temperature: 0.8 };
    await repo.ensureNarrator();
    const { simpleCharacter } = await import("../core/storyCast");
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, hiddenReroll: false });
    await useStore.getState().saveCharacter(simpleCharacter("hobb", "Hobb", "A ferryman."));
    await useStore.getState().newStory();
    const s = useStore.getState();
    await s.updateStory({ title: "The Drowned Bell" });
    await s.addMain("hobb");
    await s.saveCard({ id: "guild", type: "lore", title: "The Guild", content: "Thieves.", activation: "keyword", keywords: ["guild"], priority: 0 });
    await s.setStoryCard("guild", true);
    await s.send("I ask Hobb about the storm.");
    // A Quick start campaign in progress, put aside for the sequel.
    useStore.setState({ campaign: { messages: [{ role: "assistant", content: "Hi" }, { role: "user", content: "A heist" }], cards: [] } });
  });
  afterEach(() => server.close());

  it("opens with messages presenting what carries over, and makes the sequel from the chat", async () => {
    const original = useStore.getState().activeStoryId!;
    await useStore.getState().startSequelChat();
    let st = useStore.getState();
    expect(st.view).toEqual({ name: "campaign" });
    expect(st.campaignFilling).toBeNull();
    const shown = st.campaign.messages.map((m) => m.content);
    expect(shown[0]).toContain("Let's plan \"The Drowned Bell II\"");
    expect(shown.some((m) => m.includes("Ash rang the drowned bell"))).toBe(true);
    expect(shown.some((m) => m.includes("The sailors were never laid to rest."))).toBe(true);
    expect(shown.some((m) => m.includes("**Hobb** (main character): Hobb lost his ferry in the storm."))).toBe(true);
    expect(shown.at(-1)).toContain("What would you like to change for the sequel?");
    expect(st.campaign.messages.every((m) => m.role === "assistant")).toBe(true);
    expect(st.campaign.cards.find((c) => c.sequelPart === "relationships")?.content).toBe("");

    await st.campaignSend("Hobb should run the docks now.");
    st = useStore.getState();
    expect(requests.at(-1)).toContain("Sequel rules");
    expect(st.campaign.cards.find((c) => c.libraryId === "hobb")?.details).toBe("Hobb now runs the docks.");

    await st.createCampaign();
    st = useStore.getState();
    const sequel = st.stories.find((x) => x.id === st.activeStoryId)!;
    expect(sequel).toMatchObject({ title: "The Drowned Bell II", prequelId: original });
    expect(sequel.characterId).toBe("hobb");
    const hobb = st.characters.find((c) => c.id === "hobb")!;
    expect(hobb.description).toBe("A ferryman.");
    expect(hobb.campaignDetails).toEqual([expect.objectContaining({ campaigns: [sequel.campaignId], text: "Hobb now runs the docks." })]);
    const attached = st.cards.filter((c) => st.storyCardIds.includes(c.id));
    expect(attached.map((c) => c.sequelPart ?? c.id).sort()).toEqual(["guild", "recap", "threads"]);
    // The Quick start campaign comes back.
    expect(st.campaign.messages.at(-1)?.content).toBe("A heist");
    expect(st.campaign.sequel).toBeUndefined();
    // The original is untouched.
    expect(await repo.storyCardIds(original)).toEqual(["guild"]);
  });

  it("Cancel sequel brings back the campaign it put aside", async () => {
    await useStore.getState().startSequelChat();
    await useStore.getState().resetCampaign();
    expect(useStore.getState().campaign.messages.at(-1)?.content).toBe("A heist");
  });
});

describe("launch recovery", () => {
  beforeEach(async () => {
    // init() applies the appearance to document.documentElement; the node test
    // environment has no document.
    vi.stubGlobal("document", { documentElement: { dataset: {} } });
    await repo.ensureNarrator();
    useStore.setState({ profiles: [], activeProfileId: null, activeStoryId: null, messages: [], error: null });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    // The file stubs requestAnimationFrame at module level for the streaming
    // tests that run after this describe; unstubbing here would take it down.
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 0));
  });

  it("a failing character move warns instead of bricking the launch", async () => {
    // The flag starts unset on a fresh database; make the one-time move fail.
    await repo.setSetting("charactersUnified", "");
    vi.spyOn(repo, "unifyCharacters").mockRejectedValueOnce(new Error("bad row"));
    await useStore.getState().init();
    const s = useStore.getState();
    expect(s.ready).toBe(true);
    expect(s.error).toContain("bad row");
    // The move is unfinished, so the next launch tries it again.
    expect(await repo.getSetting("charactersUnified")).toBeFalsy();
  });
});

describe("truncation signal", () => {
  const requests: { messages: { role: string; content: string }[] }[] = [];
  let server: Awaited<ReturnType<typeof startServer>>;
  // The mock handler reads this when a request arrives, so a test can flip it
  // after the server started.
  let finishReason = "length";
  beforeEach(async () => {
    requests.length = 0;
    finishReason = "length";
    server = await startServer((req, body, res) => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      requests.push(JSON.parse(body));
      // A reply that ends on a full stop: the punctuation guess calls it finished.
      streamReply(res, ["Reply ", String(requests.length), "."], finishReason);
    });
    const profile: ConnectionProfile = {
      id: "p1",
      name: "Test",
      kind: "lmstudio",
      baseUrl: server.url,
      model: "test-model",
      contextSize: 8192,
      maxTokens: 200,
      temperature: 0.8,
    };
    await repo.ensureNarrator();
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, hiddenReroll: false });
    await useStore.getState().newStory();
  });
  afterEach(async () => {
    await server.close();
  });

  it("continues a reply the server cut even when it reads as finished", async () => {
    await useStore.getState().send("Hello.");
    expect(useStore.getState().lastReplyCut).toBeTruthy();
    const before = useStore.getState().messages.length;
    await useStore.getState().continueReply();
    // Continue mode writes into the same reply instead of adding a new one.
    expect(useStore.getState().messages).toHaveLength(before);
    expect(requests).toHaveLength(2);
  });

  it("lets a reply that finished on its own take the new-reply path", async () => {
    finishReason = "stop";
    await useStore.getState().send("Hello.");
    expect(useStore.getState().lastReplyCut).toBe(null);
    await useStore.getState().continueReply();
    // The finished reply gets a new one that moves the scene forward.
    expect(useStore.getState().messages).toHaveLength(3);
    expect(requests).toHaveLength(2);
  });

  it("forgets the cut once the player edits that reply", async () => {
    await useStore.getState().send("Hello.");
    const reply = useStore.getState().messages.at(-1)!;
    await useStore.getState().editMessage(reply.id, "A reply the player finished by hand.");
    expect(useStore.getState().lastReplyCut).toBe(null);
    await useStore.getState().continueReply();
    // The edited reply reads as finished, so Continue adds a new reply.
    expect(useStore.getState().messages).toHaveLength(3);
  });

  it("doesn't let the cut follow the story to an earlier reply", async () => {
    finishReason = "stop";
    await useStore.getState().send("Hello.");
    finishReason = "length";
    await useStore.getState().continueReply();
    // The newest reply was cut; deleting it leaves the finished one last.
    const cut = useStore.getState().messages.at(-1)!;
    expect(useStore.getState().lastReplyCut?.messageId).toBe(cut.id);
    await useStore.getState().deleteMessage(cut.id);
    const before = useStore.getState().messages.length;
    finishReason = "stop";
    await useStore.getState().continueReply();
    // A new reply, not more words added to the finished one.
    expect(useStore.getState().messages).toHaveLength(before + 1);
  });
});

describe("Stop during a background pass", () => {
  let server: Awaited<ReturnType<typeof startServer>>;
  let calls = 0;
  let choicesStarted: () => void = () => {};
  beforeEach(async () => {
    calls = 0;
    server = await startServer((req, _body, res) => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      calls++;
      if (calls === 1) {
        // The reply, with no choices block: RPG mode asks for them separately.
        streamReply(res, ["You reach the door."]);
        return;
      }
      // The choices pass: two options arrive, then the server hangs.
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "1. Open the door\n2. Knock" } }] })}\n\n`);
      choicesStarted();
    });
    const profile: ConnectionProfile = {
      id: "p1",
      name: "Test",
      kind: "lmstudio",
      baseUrl: server.url,
      model: "test-model",
      contextSize: 8192,
      maxTokens: 200,
      temperature: 0.8,
    };
    await repo.ensureNarrator();
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, hiddenReroll: false, chatMode: "rpg" });
    await useStore.getState().newStory();
  });
  afterEach(async () => {
    useStore.setState({ chatMode: "chat" });
    await server.close();
  });

  it("saves nothing from a pass that was stopped partway", async () => {
    const started = new Promise<void>((resolve) => (choicesStarted = resolve));
    const sending = useStore.getState().send("I walk on.");
    await started;
    // Let the first piece reach the store before stopping.
    await new Promise((r) => setTimeout(r, 50));
    useStore.getState().stop();
    await sending;
    const reply = useStore.getState().messages.at(-1)!;
    // The half-written options are dropped, not tucked onto the reply.
    expect(reply.role).toBe("assistant");
    expect(rawMessageText(reply)).toBe("You reach the door.");
  });
});

describe("relationship mode plumbing", () => {
  beforeEach(async () => {
    vi.stubGlobal("document", { documentElement: { dataset: {} } });
    await repo.ensureNarrator();
    useStore.setState({ profiles: [], activeProfileId: null, activeStoryId: null, messages: [], error: null });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    // The file stubs requestAnimationFrame at module level for the streaming
    // tests that run after this describe; unstubbing here would take it down.
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 0));
  });

  it("keeps the mode and the heat across a reload, and falls back on junk", async () => {
    await repo.setSetting("chatMode", "relationship");
    await repo.setSetting("relationshipHeat", "intense");
    await useStore.getState().init();
    expect(useStore.getState().chatMode).toBe("relationship");
    expect(useStore.getState().relationshipHeat).toBe("intense");

    await repo.setSetting("relationshipHeat", "nonsense");
    await useStore.getState().init();
    expect(useStore.getState().relationshipHeat).toBe("steady");

    await repo.setSetting("chatMode", "bogus-mode");
    await useStore.getState().init();
    expect(useStore.getState().chatMode).toBe("chat");
  });

  it("saves the mode and the heat through setLayout", async () => {
    await useStore.getState().setLayout({ chatMode: "relationship", relationshipHeat: "subtle" });
    expect(useStore.getState().chatMode).toBe("relationship");
    expect(useStore.getState().relationshipHeat).toBe("subtle");
    expect(await repo.getSetting("chatMode")).toBe("relationship");
    expect(await repo.getSetting("relationshipHeat")).toBe("subtle");
  });
});

describe("theater auto-play", () => {
  // A server that answers the story's turns and the Impersonate pass
  // differently: the cue's marker tells them apart, and `fail` makes the
  // next call error out once.
  let server: Awaited<ReturnType<typeof startServer>>;
  let requests: string[];
  let fail = false;
  beforeEach(async () => {
    requests = [];
    fail = false;
    server = await startServer((req, body, res) => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      requests.push(body);
      if (fail) {
        fail = false;
        res.writeHead(500).end("boom");
        return;
      }
      // The cue's macro is filled at build time ({{user}} becomes the player's
      // name, or nothing), so the wire text carries "'s next turn" — a fragment
      // only the Impersonate pass puts in a request.
      const isUserTurn = body.includes("'s next turn");
      streamReply(res, [isUserTurn ? " I step closer and *take your hand*." : ` The story goes on, turn ${requests.length}.`]);
    });
    const profile: ConnectionProfile = {
      id: "p1",
      name: "Test",
      kind: "lmstudio",
      baseUrl: server.url,
      model: "test-model",
      contextSize: 8192,
      maxTokens: 200,
      temperature: 0.8,
    };
    await repo.ensureNarrator();
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, theater: false, theaterUserDraft: "", theaterNudge: false, theaterAutoStop: "off", hiddenReroll: false, noteOnce: false });
    await useStore.getState().newStory();
  });
  afterEach(() => server.close());

  const settle = () => new Promise((r) => setTimeout(r, 400));
  const userTurns = () => useStore.getState().messages.filter((m) => m.role === "user");

  it("alternates the written turn with the player's until paused, and commits the player's turns", async () => {
    useStore.getState().toggleTheater();
    await vi.waitFor(() => expect(userTurns().length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    useStore.getState().toggleTheater(); // pause: the takeover the mode promises
    await vi.waitFor(() => expect(useStore.getState().theater).toBe(false));
    await settle();
    const count = requests.length;
    await settle();
    expect(requests.length).toBe(count); // a paused run writes nothing more

    const msgs = useStore.getState().messages;
    // Every player turn answers a written one, and the text that went in is
    // what the Impersonate pass returned (tidied).
    for (let i = 1; i < msgs.length; i++) {
      if (msgs[i].role === "user") expect(msgs[i - 1].role).toBe("assistant");
    }
    expect(userTurns().map((m) => rawMessageText(m))[0]).toContain("take your hand");
    // The player's turns went through the Impersonate pass under the mode's guide.
    const userCalls = requests.filter((b) => b.includes("'s next turn"));
    expect(userCalls.length).toBeGreaterThanOrEqual(2);
    expect(userCalls[0]).toContain("rough sketch");
    expect(useStore.getState().theaterUserDraft).toBe("");
  });

  it("Stop disengages Theater and halts the run", async () => {
    useStore.getState().toggleTheater();
    await vi.waitFor(() => expect(useStore.getState().messages.some((m) => m.role === "assistant")).toBe(true), { timeout: 8000 });
    useStore.getState().stop();
    await vi.waitFor(() => {
      const s = useStore.getState();
      expect(s.theater).toBe(false);
      expect(s.streamingId).toBeFalsy();
    });
    await settle();
    const count = requests.length;
    await settle();
    expect(requests.length).toBe(count);
  });

  it("an error disengages Theater instead of spinning", async () => {
    fail = true;
    useStore.getState().toggleTheater();
    await vi.waitFor(() => {
      const s = useStore.getState();
      expect(s.theater).toBe(false);
      expect(s.error).toBeTruthy();
    }, { timeout: 8000 });
    await settle();
    // The failed call is the only one: the loop disengages instead of retrying.
    expect(requests.length).toBe(1);
  });

  // Every message on show follows the one before it: one unbroken branch, no fork.
  const expectOneChain = () => {
    const msgs = useStore.getState().messages;
    expect(msgs[0]?.parentId ?? null).toBeNull();
    for (let i = 1; i < msgs.length; i++) expect(msgs[i]!.parentId).toBe(msgs[i - 1]!.id);
  };
  const pauseAndSettle = async () => {
    useStore.getState().toggleTheater();
    await vi.waitFor(() => {
      const s = useStore.getState();
      expect(s.theater).toBe(false);
      expect(s.streamingId).toBeFalsy();
      expect(s.impersonating).toBe(false);
    });
    await settle();
  };

  it("started after a reply, writes the player's turn first and never forks the branch", async () => {
    await useStore.getState().send("Hello there.");
    await vi.waitFor(() => expect(useStore.getState().streamingId).toBeFalsy(), { timeout: 8000 });
    const before = requests.length;
    useStore.getState().toggleTheater();
    await vi.waitFor(() => expect(userTurns().length).toBeGreaterThanOrEqual(3), { timeout: 8000 });
    await pauseAndSettle();
    // The run's first call was the player's turn, not a second reply.
    expect(requests[before]).toContain("'s next turn");
    expectOneChain();
    // The saved tree agrees: no message has two children.
    const saved = await repo.listMessages(useStore.getState().activeStoryId!);
    const parents = saved.map((m) => m.parentId);
    expect(new Set(parents).size).toBe(parents.length);
  });

  it("paused and resumed, picks up whoever is next on the same branch", async () => {
    useStore.getState().toggleTheater();
    await vi.waitFor(() => expect(userTurns().length).toBeGreaterThanOrEqual(1), { timeout: 8000 });
    await pauseAndSettle();
    useStore.getState().toggleTheater();
    await vi.waitFor(() => expect(userTurns().length).toBeGreaterThanOrEqual(3), { timeout: 8000 });
    await pauseAndSettle();
    expectOneChain();
    const roles = useStore.getState().messages.map((m) => m.role);
    for (let i = 1; i < roles.length; i++) {
      // A pause mid-reply keeps the reply (Stop's contract), so two replies in a
      // row may only come from that; two player turns in a row never happen.
      if (roles[i] === "user") expect(roles[i - 1]).toBe("assistant");
    }
  });

  it("a story that holds only its opening starts with the player's turn, not a second opening", async () => {
    const story = useStore.getState().stories.find((x) => x.id === useStore.getState().activeStoryId)!;
    const opening = await repo.addMessage(story.id, "assistant", "The lantern gutters.", null);
    useStore.setState({ messages: [opening], allMessages: [opening] });
    useStore.getState().toggleTheater();
    await vi.waitFor(() => expect(userTurns().length).toBeGreaterThanOrEqual(1), { timeout: 8000 });
    await pauseAndSettle();
    expect(useStore.getState().messages[1]!.role).toBe("user");
    expectOneChain();
    const roots = (await repo.listMessages(story.id)).filter((m) => m.parentId === null);
    expect(roots).toHaveLength(1);
  });

  it("saves the player's turn like a typed send: the note's cues, and the story's title", async () => {
    await useStore.getState().updateStory({ authorNote: "*shy* Take it slow." });
    useStore.getState().toggleTheater();
    await vi.waitFor(() => expect(userTurns().length).toBeGreaterThanOrEqual(1), { timeout: 8000 });
    await pauseAndSettle();
    const first = userTurns()[0]!;
    expect(first.note).toBe("*shy* Take it slow.");
    const story = useStore.getState().stories.find((x) => x.id === useStore.getState().activeStoryId)!;
    expect(story.title).not.toBe("New story");
    expect(story.title.toLowerCase()).toContain("step closer");
  });

  it("spends a one-time Author's note on its first written turn", async () => {
    useStore.setState({ noteOnce: true });
    await useStore.getState().updateStory({ authorNote: "Keep it short." });
    useStore.getState().toggleTheater();
    await vi.waitFor(() => expect(useStore.getState().messages.some((m) => m.role === "assistant" && rawMessageText(m))).toBe(true), { timeout: 8000 });
    await pauseAndSettle();
    const story = useStore.getState().stories.find((x) => x.id === useStore.getState().activeStoryId)!;
    expect(story.authorNote).toBe("");
  });

  it("honors the hidden reroll setting on the written turn", async () => {
    useStore.setState({ hiddenReroll: true });
    useStore.getState().toggleTheater();
    await vi.waitFor(() => expect(userTurns().length).toBeGreaterThanOrEqual(1), { timeout: 8000 });
    await pauseAndSettle();
    // The opening reply was written twice (the hidden pass, then the kept one)
    // before the first player's turn.
    const firstUserCall = requests.findIndex((b) => b.includes("'s next turn"));
    expect(firstUserCall).toBe(2);
  });

  it("ignores a hand-typed send while Theater drives", async () => {
    // The guard, not the disabled button, is the contract: a draft left over
    // from before the toggle must not race the loop when it fires between
    // turns (streamingId null, theater on).
    useStore.setState({ theater: true });
    const before = requests.length;
    await useStore.getState().send("a line typed by hand");
    expect(requests.length).toBe(before);
    expect(useStore.getState().messages.filter((m) => m.role === "user")).toHaveLength(0);
  });

  it("a takeover keeps what had been typed as an editable draft", async () => {
    // The spec's promise: you interrupted a sentence, you get to finish or
    // delete it, not lose it. The store's half: stop() retires the run and
    // leaves the typed draft for the view to pick up into the composer.
    useStore.setState({ theater: true, theaterUserDraft: "half a sentence—" });
    useStore.getState().stop();
    expect(useStore.getState().theater).toBe(false);
    expect(useStore.getState().theaterUserDraft).toBe("half a sentence—");
    useStore.getState().clearTheaterUserDraft();
    expect(useStore.getState().theaterUserDraft).toBe("");
  });

  it("auto-stop ends the run cleanly at the configured count", async () => {
    useStore.setState({ theaterAutoStop: "2" });
    useStore.getState().toggleTheater();
    await vi.waitFor(() => expect(userTurns().length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    await vi.waitFor(() => expect(useStore.getState().theater).toBe(false), { timeout: 8000 });
    await settle();
    const count = requests.length;
    await settle();
    expect(requests.length).toBe(count);
  });
});

describe("the staging layer", () => {
  // A server that answers the story's turns normally and the staging check —
  // its prompt carries the marker — with whatever `verdict` holds.
  let server: Awaited<ReturnType<typeof startServer>>;
  let requests: string[];
  let verdict = "sprite: happy";
  beforeEach(async () => {
    requests = [];
    verdict = "sprite: happy";
    server = await startServer((req, body, res) => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      requests.push(body);
      streamReply(res, [body.includes("Staging direction") ? verdict : " The reply."]);
    });
    const profile: ConnectionProfile = {
      id: "p1",
      name: "Test",
      kind: "lmstudio",
      baseUrl: server.url,
      model: "test-model",
      contextSize: 8192,
      maxTokens: 200,
      temperature: 0.8,
    };
    await repo.ensureNarrator();
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, theater: false, theaterUserDraft: "", theaterNudge: false, theaterAutoStop: "off", chatMode: "relationship", relationshipHeat: "steady" });
  });
  afterEach(() => server.close());

  const settle = () => new Promise((r) => setTimeout(r, 400));
  const saveElinor = (staged: boolean) =>
    useStore.getState().saveCharacter({
      id: "elinor",
      name: "Elinor",
      description: "A noblewoman.",
      personality: "",
      scenario: "",
      firstMessage: "",
      alternateGreetings: [],
      exampleDialogue: "",
      systemPrompt: "",
      postHistoryInstructions: "",
      creatorNotes: "",
      creator: "",
      characterVersion: "",
      tags: [],
      avatar: "",
      expressions: staged ? [{ name: "happy", image: "face-happy" }] : [],
      sprites: staged ? [{ name: "happy", image: "body-happy" }] : [],
      pronouns: "she/her",
      forms: staged ? [{ id: "mag", name: "Magician", pronouns: "he/him" }] : [],
      sourceData: {},
    } as Parameters<ReturnType<typeof useStore.getState>["saveCharacter"]>[0]);
  const story = () => useStore.getState().stories.find((s) => s.id === useStore.getState().activeStoryId)!;
  const lastReplyMsg = () => [...useStore.getState().messages].reverse().find((m) => m.role === "assistant")!;
  const stagedCalls = () => requests.filter((b) => b.includes("Staging direction"));

  it("stamps the verdict's expression and switches the Form it names", async () => {
    verdict = "form: Magician\nsprite: happy";
    await saveElinor(true);
    await useStore.getState().newStory("elinor");
    await useStore.getState().send("Hello.");
    await vi.waitFor(() => expect(messageMood(lastReplyMsg())).toBe("happy"), { timeout: 8000 });
    await vi.waitFor(() => expect(story().forms.elinor).toBe("mag"), { timeout: 8000 });
    expect(stagedCalls().length).toBeGreaterThanOrEqual(1);
  });

  it("keeps what stands when the verdict names nothing real", async () => {
    verdict = "form: Werewolf\nsprite: nervous";
    await saveElinor(true);
    await useStore.getState().newStory("elinor");
    await useStore.getState().send("Hello.");
    await vi.waitFor(() => expect(stagedCalls().length).toBeGreaterThanOrEqual(1), { timeout: 8000 });
    await settle();
    expect(messageMood(lastReplyMsg()) ?? "").toBe("");
    expect(story().forms.elinor ?? "").toBe("");
  });

  it("never checks a character with no sprites or Forms to stage", async () => {
    await saveElinor(false);
    await useStore.getState().newStory("elinor");
    await useStore.getState().send("Hello.");
    await settle();
    // The reply itself was still written; only the staging check is absent.
    expect(requests.length).toBeGreaterThanOrEqual(1);
    expect(stagedCalls().length).toBe(0);
  });

  it("runs the check during Theater too", async () => {
    await saveElinor(true);
    await useStore.getState().newStory("elinor");
    useStore.getState().toggleTheater();
    await vi.waitFor(() => expect(stagedCalls().length).toBeGreaterThanOrEqual(1), { timeout: 8000 });
    useStore.getState().toggleTheater(); // pause
    await vi.waitFor(() => expect(useStore.getState().theater).toBe(false), { timeout: 8000 });
  });
});

describe("scene plans", () => {
  // The planning pass carries "## Scene plan" in its prompt; the mock answers
  // it with whatever `planText` holds and everything else with a story reply —
  // the first one carrying a pace beat, so the steering can be watched arrive.
  let server: Awaited<ReturnType<typeof startServer>>;
  let requests: string[];
  let planText = "Escalate toward the storm; wind down before dawn.";
  let firstReply = true;
  beforeEach(async () => {
    requests = [];
    planText = "Escalate toward the storm; wind down before dawn.";
    firstReply = true;
    server = await startServer((req, body, res) => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      requests.push(body);
      if (body.includes("Scene plan")) {
        streamReply(res, [planText]);
        return;
      }
      const text = firstReply ? " The story turns.<laisee-beats>\npace: swift\n</laisee-beats>" : " The reply.";
      firstReply = false;
      streamReply(res, [text]);
    });
    const profile: ConnectionProfile = { id: "p1", name: "Test", kind: "lmstudio", baseUrl: server.url, model: "test-model", contextSize: 8192, maxTokens: 200, temperature: 0.8 };
    await repo.ensureNarrator();
    // hiddenReroll leaks true from the "hidden reroll" describe above unless
    // reset here: a leaked reroll keeps only the SECOND pass of a reply, and
    // this describe's mock answers passes differently on purpose.
    useStore.setState({ hiddenReroll: false });
    // The file's DB is shared, and scene-plan cards are always-sent custom
    // cards: a stale plan card from an earlier test would ride into this
    // test's prompts — and, since the mock routes on the title, hijack its
    // routing. Clear the table's plan cards and the state that carries them.
    for (const c of await repo.listCards()) if (c.title === "Scene plan") await repo.deleteCard(c.id);
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, theater: false, theaterUserDraft: "", theaterNudge: false, theaterAutoStop: "off", chatMode: "relationship", relationshipHeat: "steady", cards: [], storyCardIds: [] });
  });
  afterEach(() => server.close());

  const settle = () => new Promise((r) => setTimeout(r, 400));
  const cast = <T,>(c: T) => c as unknown as T;
  const savePlainElinor = () =>
    useStore.getState().saveCharacter(cast({
      id: "elinor", name: "Elinor", description: "A noblewoman.", personality: "", scenario: "", firstMessage: "",
      alternateGreetings: [], exampleDialogue: "", systemPrompt: "", postHistoryInstructions: "", creatorNotes: "",
      creator: "", characterVersion: "", tags: [], avatar: "", expressions: [], sprites: [], pronouns: "she/her",
      forms: [], sourceData: {},
    }));
  const saveSpriteElinor = () =>
    useStore.getState().saveCharacter(cast({
      id: "elinor", name: "Elinor", description: "A noblewoman.", personality: "", scenario: "", firstMessage: "",
      alternateGreetings: [], exampleDialogue: "", systemPrompt: "", postHistoryInstructions: "", creatorNotes: "",
      creator: "", characterVersion: "", tags: [], avatar: "",
      expressions: [{ name: "happy", image: "face-happy" }], sprites: [{ name: "happy", image: "body-happy" }],
      pronouns: "she/her", forms: [], sourceData: {},
    }));
  const planCard = () => useStore.getState().cards.find((c) => c.title === "Scene plan");
  const planCalls = () => requests.filter((b) => b.includes("Scene plan"));
  const storyCalls = () => requests.filter((b) => !b.includes("Scene plan") && !b.includes("Staging direction"));

  it("drafts a plan card after the story's first reply and attaches it", async () => {
    await savePlainElinor();
    await useStore.getState().newStory("elinor");
    await useStore.getState().send("Hello.");
    await vi.waitFor(() => expect(planCard()).toBeTruthy(), { timeout: 8000 });
    expect(planCard()!.content).toContain("wind down before dawn");
    expect(useStore.getState().storyCardIds).toContain(planCard()!.id);
  }, 15000);

  it("plans once, not after every reply", async () => {
    await savePlainElinor();
    await useStore.getState().newStory("elinor");
    await useStore.getState().send("Hello.");
    await vi.waitFor(() => expect(planCalls().length).toBeGreaterThanOrEqual(1), { timeout: 8000 });
    await vi.waitFor(() => expect(planCard()).toBeTruthy(), { timeout: 8000 });
    await settle();
    await useStore.getState().send("Again.");
    await vi.waitFor(() => expect(storyCalls().length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    await settle();
    expect(planCalls().length).toBe(1);
  }, 15000);

  it("redraws the plan when the scene moves, on the same card", async () => {
    await savePlainElinor();
    await useStore.getState().saveCard(cast({ id: "loc1", type: "location", title: "The greenhouse", content: "Glass and rain.", activation: "current", keywords: [], priority: 0 }));
    await useStore.getState().newStory("elinor");
    await useStore.getState().updateStory({ currentLocationId: "loc1" });
    await vi.waitFor(() => expect(planCalls().length).toBe(1), { timeout: 8000 });
    await vi.waitFor(() => expect(planCard()?.content ?? "").toContain("wind down"), { timeout: 8000 });
    await settle();
    planText = "A new arc after the move.";
    await useStore.getState().updateStory({ currentLocationId: null });
    await vi.waitFor(() => expect(planCalls().length).toBe(2), { timeout: 8000 });
    await vi.waitFor(() => expect(planCard()?.content ?? "").toContain("new arc after the move"), { timeout: 8000 });
    // One card, redrawn: the boundary replaces the draft, it doesn't stack.
    expect(useStore.getState().cards.filter((c) => c.title === "Scene plan").length).toBe(1);
  }, 15000);

  it("gives the staging check the plan as one of its criteria", async () => {
    await saveSpriteElinor();
    await useStore.getState().newStory("elinor");
    await useStore.getState().saveCard(cast({ id: "plan0", type: "custom", title: "Scene plan", content: "The arc: envy opens the door.", activation: "always", keywords: [], priority: 0 }));
    await useStore.getState().setStoryCard("plan0", true);
    await useStore.getState().send("Hello.");
    await vi.waitFor(() => expect(requests.filter((b) => b.includes("Staging direction")).length).toBeGreaterThanOrEqual(1), { timeout: 8000 });
    const stagingReq = requests.find((b) => b.includes("Staging direction"))!;
    expect(stagingReq).toContain("envy opens the door");
  }, 15000);

  it("steers the next prompt with a pace beat the reply named", async () => {
    await savePlainElinor();
    await useStore.getState().newStory("elinor");
    await useStore.getState().send("Hello.");
    await vi.waitFor(() => expect(useStore.getState().messages.some((m) => rawMessageText(m).includes("laisee-beats"))).toBe(true), { timeout: 8000 });
    await useStore.getState().send("Again.");
    await vi.waitFor(() => expect(storyCalls().length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    // The second story request holds the pace the first reply's beats named.
    expect(storyCalls()[1]).toContain("current pace is swift");
  }, 15000);
});

describe("story size and the always-sent check", () => {
  let server: Awaited<ReturnType<typeof countingServer>>;
  beforeEach(async () => {
    server = await countingServer();
    const profile: ConnectionProfile = {
      id: "p1",
      name: "Test",
      kind: "lmstudio",
      baseUrl: server.url,
      model: "test-model",
      contextSize: 8192,
      maxTokens: 400,
      temperature: 0.8,
    };
    await repo.ensureNarrator();
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false, hiddenReroll: false });
    await useStore.getState().newStory();
  });
  afterEach(async () => {
    await useStore.getState().setLimitsProfileName("standard");
    server.close();
  });

  it("caps replies at Compact's length and keeps the choice", async () => {
    await useStore.getState().send("Hello.");
    expect((server.requests[0] as unknown as { max_tokens: number }).max_tokens).toBe(400);
    await useStore.getState().setLimitsProfileName("compact");
    expect(useStore.getState().limitsProfile).toBe("compact");
    expect(await repo.getSetting("limitsProfile")).toBe("compact");
    await useStore.getState().send("Again.");
    expect((server.requests[1] as unknown as { max_tokens: number }).max_tokens).toBe(250);
  });

  it("switches always-sent Lore cards to keyword, leaving others alone", async () => {
    const { saveCard, setStoryCard } = useStore.getState();
    await saveCard({ id: "lore-a", type: "lore", title: "Old Kingdom", content: "Fell a century ago.", activation: "always", keywords: [], priority: 0 });
    await saveCard({ id: "rule-a", type: "rule", title: "Tense", content: "Past tense.", activation: "always", keywords: [], priority: 0 });
    await setStoryCard("lore-a", true);
    await setStoryCard("rule-a", true);
    const preview = useStore.getState().previewPrompt()!;
    expect(preview.sections.find((s) => s.cardId === "lore-a")).toBeTruthy();
    await useStore.getState().sendByKeyword(["lore-a", "rule-a"]);
    const cards = useStore.getState().cards;
    expect(cards.find((c) => c.id === "lore-a")!.activation).toBe("keyword");
    expect(cards.find((c) => c.id === "rule-a")!.activation).toBe("always");
    expect(useStore.getState().previewPrompt()!.sections.some((s) => s.cardId === "lore-a")).toBe(false);
  });
});

describe("story import", () => {
  const jsonFile = (value: unknown) => new File([JSON.stringify(value)], "tale.json", { type: "application/json" });
  const old = {
    format: "laisee-story",
    version: 1,
    title: "Imported tale",
    character: null,
    persona: null,
    messages: [{ role: "assistant", text: "Once." }],
    chronicle: [],
    cards: [{ type: "npc", title: "Old Tam", content: "A fisher.", activation: "keyword", keywords: ["Tam"], priority: 0 }],
  };

  it("shows what a backup holds first, then imports it once and opens it", async () => {
    // Dropped where character cards go, a story backup is still recognized.
    expect(await useStore.getState().importCharacter(jsonFile(old))).toBe(null);
    expect(useStore.getState().storyImport?.summary).toMatchObject({ title: "Imported tale", messages: 1, partial: true });
    expect((await repo.listStories()).some((s) => s.title === "Imported tale")).toBe(false);

    await Promise.all([useStore.getState().importStory("library"), useStore.getState().importStory("library")]);
    const s = useStore.getState();
    expect(s.error).toBe(null);
    expect(s.stories.filter((x) => x.title === "Imported tale")).toHaveLength(1);
    expect(s.stories.find((x) => x.id === s.activeStoryId)!.title).toBe("Imported tale");
    expect(s.messages.map((m) => m.swipes)).toEqual([["Once."]]);
    // An NPC card from before the move to Characters becomes a side character at once.
    expect(s.characters.some((c) => c.name === "Old Tam")).toBe(true);
    expect(s.cast).toHaveLength(1);
  });

  it("says so when the file is something else", async () => {
    useStore.setState({ error: null });
    await useStore.getState().readStoryBackup(jsonFile({ hello: 1 }));
    expect(useStore.getState().storyImport).toBe(null);
    expect(useStore.getState().error).toMatch(/isn't a LAISEE story backup/);
  });
});
