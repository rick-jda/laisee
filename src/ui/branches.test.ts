import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messageText, Repo } from "../db/repo";
import { memoryDb } from "../test/sqlite";
import { startServer, streamReply } from "../test/mockServer";
import type { ConnectionProfile } from "../core/types";
import { branchKey } from "../core/branches";

const repo = new Repo(memoryDb());
vi.mock("../platform", () => ({
  httpFetch: (url: string, init: RequestInit) => fetch(url, init),
  getRepo: async () => repo,
  apiKeys: { get: async () => undefined, set: async () => {} },
  saveFile: async () => false,
}));
vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 0));

const { useStore } = await import("./store");

const texts = () => useStore.getState().messages.map(messageText);

describe("branching chats", () => {
  let server: Awaited<ReturnType<typeof startServer>>;
  let n = 0;
  beforeEach(async () => {
    n = 0;
    server = await startServer((req, _body, res) => {
      if (!req.url?.endsWith("/chat/completions")) return void res.writeHead(404).end();
      streamReply(res, [`Reply ${++n}`]);
    });
    const profile: ConnectionProfile = { id: "p1", name: "Test", kind: "lmstudio", baseUrl: server.url, model: "m", contextSize: 8192, maxTokens: 200, temperature: 0.8 };
    await repo.ensureNarrator();
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], allMessages: [], chronicleEvery: 0, thoughtsOn: false, hiddenReroll: false });
    await useStore.getState().newStory();
  });
  afterEach(() => server.close());

  it("forks from a reply, switches between branches and remembers the one on show", async () => {
    const s = useStore.getState;
    await s().send("One.");
    await s().send("Two.");
    expect(texts()).toEqual(["One.", "Reply 1", "Two.", "Reply 2"]);
    const firstReply = s().messages[1]!.id;

    await s().branchFrom(firstReply);
    expect(texts()).toEqual(["One.", "Reply 1"]);
    expect(s().forkReturnId).toBe(s().allMessages.at(-1)!.id);

    await s().send("Other two.");
    expect(texts()).toEqual(["One.", "Reply 1", "Other two.", "Reply 3"]);
    expect(s().forkReturnId).toBeNull();
    expect(s().allMessages).toHaveLength(6);
    // The new player message follows the reply it forked from.
    expect(s().messages[2]!.parentId).toBe(firstReply);

    const fork = s().messages[2]!.id;
    await s().switchBranch(fork, -1);
    expect(texts()).toEqual(["One.", "Reply 1", "Two.", "Reply 2"]);
    expect(await repo.getSetting(branchKey(s().activeStoryId!))).toBe(s().messages.at(-1)!.id);

    // Reopening the story shows the same branch.
    await s().switchBranch(s().messages[2]!.id, 1);
    await s().openStory(s().activeStoryId!);
    expect(texts()).toEqual(["One.", "Reply 1", "Other two.", "Reply 3"]);
  });

  it("from a player's message, writes a new reply as the branch", async () => {
    const s = useStore.getState;
    await s().send("One.");
    await s().send("Two.");
    await s().branchFrom(s().messages[2]!.id);
    expect(texts()).toEqual(["One.", "Reply 1", "Two.", "Reply 3"]);
    expect(s().allMessages).toHaveLength(5);
  });

  it("goes back to where the player was before writing anything", async () => {
    const s = useStore.getState;
    await s().send("One.");
    await s().send("Two.");
    await s().branchFrom(s().messages[1]!.id);
    await s().cancelBranch();
    expect(texts()).toEqual(["One.", "Reply 1", "Two.", "Reply 2"]);
    expect(s().allMessages).toHaveLength(4);
  });

  it("keeps the location and chronicle of each branch", async () => {
    const s = useStore.getState;
    for (const [id, title] of [["hall", "Hall"], ["cellar", "Cellar"]]) {
      await s().saveCard({ id: id!, type: "location", title: title!, content: "", activation: "current", keywords: [], priority: 0 });
    }
    await s().setStoryCard("hall", true);
    await s().setStoryCard("cellar", true);
    await s().updateStory({ currentLocationId: "hall" });
    await s().send("One.");
    await s().send("Down we go.");
    await s().updateStory({ currentLocationId: "cellar" });
    const story = () => s().stories.find((x) => x.id === s().activeStoryId)!;
    await s().saveChronicleEntry({ id: "e1", storyId: story().id, turn: 4, summary: "Went down.", kind: "move", cardIds: [], keywords: [], importance: 1, pinned: false, messageId: s().messages[3]!.id });
    expect(s().chronicle.map((e) => e.id)).toEqual(["e1"]);

    await s().branchFrom(s().messages[1]!.id);
    expect(story().currentLocationId).toBe("hall");
    expect(s().chronicle).toEqual([]);

    await s().cancelBranch();
    expect(story().currentLocationId).toBe("cellar");
    expect(s().chronicle.map((e) => e.id)).toEqual(["e1"]);
  });

  it("deleting a message joins what followed to the message before it, on every branch", async () => {
    const s = useStore.getState;
    await s().send("One.");
    await s().send("Two.");
    await s().branchFrom(s().messages[1]!.id);
    await s().send("Other.");
    await s().deleteMessage(s().messages[1]!.id);
    expect(texts()).toEqual(["One.", "Other.", "Reply 3"]);
    const stored = await repo.listMessages(s().activeStoryId!);
    expect(stored.filter((m) => m.parentId === s().messages[0]!.id)).toHaveLength(2);
  });
});
