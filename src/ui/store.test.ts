import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Repo } from "../db/repo";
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
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], chronicleEvery: 0, thoughtsOn: false });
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
