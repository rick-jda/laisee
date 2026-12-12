import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messageText, Repo } from "../db/repo";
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
const s = useStore.getState;
const summaries = () => s().chronicle.map((e) => e.summary);

describe("chronicle upkeep", () => {
  let server: Awaited<ReturnType<typeof startServer>>;
  let replies = 0;
  let events = 0;
  /** Bodies of the chronicle passes, newest last. */
  let passes: string[] = [];
  let recapCalls: string[] = [];
  /** What the next chronicle pass answers; by default one entry per exchange. */
  let answer: ((body: string) => object | string) | null = null;

  const start = async (contextSize = 8192) => {
    const profile: ConnectionProfile = { id: "p1", name: "Test", kind: "lmstudio", baseUrl: server.url, model: "m", contextSize, maxTokens: 100, temperature: 0.8 };
    useStore.setState({ profiles: [profile], activeProfileId: "p1", activeStoryId: null, messages: [], allMessages: [], chronicleEvery: 1, thoughtsOn: false, hiddenReroll: false });
    await s().newStory();
  };

  beforeEach(async () => {
    replies = 0;
    events = 0;
    passes = [];
    recapCalls = [];
    answer = null;
    server = await startServer((req, body, res) => {
      if (!req.url?.endsWith("/chat/completions")) return void res.writeHead(404).end();
      const sys = (JSON.parse(body) as { messages: { content: string }[] }).messages[0]!.content;
      if (sys.startsWith("You keep the chronicle")) {
        passes.push(body);
        const exchanges = Math.max(1, (body.match(/Exchange \d+:/g) ?? []).length);
        const out = answer?.(body) ?? { entries: Array.from({ length: exchanges }, (_, i) => ({ summary: `Event ${++events} happened.`, at: i + 1 })), scene: null };
        return streamReply(res, [typeof out === "string" ? out : JSON.stringify(out)]);
      }
      if (sys.startsWith("You keep a short running recap")) {
        recapCalls.push(body);
        return streamReply(res, [`Recap ${recapCalls.length}: everything so far.`]);
      }
      streamReply(res, [`Reply ${++replies} ${"w".repeat(20)}`]);
    });
    await repo.ensureNarrator();
    await start();
  });
  afterEach(() => server.close());

  it("catches up on the replies an every-2 setting skipped", async () => {
    await s().setChronicleEvery(2);
    await s().send("One.");
    expect(passes).toHaveLength(0);
    await s().send("Two.");
    expect(passes).toHaveLength(1);
    expect(passes[0]).toContain("Exchange 1:");
    expect(passes[0]).toContain("Exchange 2:");
    // Each entry is tied to the reply it came from.
    const replyIds = s().messages.filter((m) => m.role === "assistant").slice(-2).map((m) => m.id);
    expect(s().chronicle.map((e) => e.messageId)).toEqual(replyIds);
    await s().send("Three.");
    await s().send("Four.");
    expect(passes).toHaveLength(2);
    expect(passes[1]).not.toContain("Reply 1 ");
    expect(summaries()).toHaveLength(4);
  });

  it("reads a failed pass's reply on the next pass, and shows the pass what's recorded", async () => {
    answer = () => "Nothing happened, really.";
    await s().send("One.");
    expect(s().chronicleNote).toMatch(/^Skipped the last reply/);
    expect(s().chronicleReads).toHaveLength(0);
    answer = null;
    await s().send("Two.");
    expect(passes.at(-1)).toContain("Exchange 2:");
    await s().send("Three.");
    expect(passes.at(-1)).toContain("[E1] Event 1 happened.");
    expect(passes.at(-1)).not.toContain("Exchange 2:");
  });

  it("marks an entry out of date when a newer one updates it", async () => {
    await s().send("One.");
    answer = () => ({ entries: [{ summary: "Mira healed completely.", kind: "change", updates: "E1" }], scene: null });
    await s().send("Two.");
    const [first, second] = s().chronicle;
    expect(second!.replaces).toBe(first!.id);
    // Repeats of what's already recorded are dropped.
    answer = () => ({ entries: [{ summary: "Mira healed completely." }], scene: null });
    await s().send("Three.");
    expect(summaries()).toEqual(["Event 1 happened.", "Mira healed completely."]);
  });

  it("keeps each reply version's entries, so swiping back brings them back", async () => {
    await s().send("One.");
    const reply = () => s().messages.at(-1)!;
    expect(summaries()).toEqual(["Event 1 happened."]);
    await s().regenerate();
    expect(reply().activeSwipe).toBe(1);
    expect(summaries()).toEqual(["Event 2 happened."]);
    await s().swipe(reply().id, -1);
    expect(summaries()).toEqual(["Event 1 happened."]);
    // Reopening the story keeps the same ties.
    await s().openStory(s().activeStoryId!);
    expect(summaries()).toEqual(["Event 1 happened."]);
  });

  it("reads an edited reply again, keeping pinned entries", async () => {
    await s().send("One.");
    const [e] = s().chronicle;
    await s().send("Two.");
    const last = s().messages.at(-1)!;
    await s().saveChronicleEntry({ ...s().chronicle[1]!, pinned: true });
    answer = () => ({ entries: [{ summary: "Something new happened instead." }], scene: null });
    await s().editMessage(last.id, "A different reply.");
    expect(messageText(s().messages.at(-1)!)).toBe("A different reply.");
    expect(passes.at(-1)).toContain("A different reply.");
    expect(summaries()).toEqual([e!.summary, "Event 2 happened.", "Something new happened instead."]);
  });

  it("condenses what scrolled out of view into a recap that goes only while older messages are out of view", async () => {
    await start(900);
    for (let i = 0; i < 22; i++) await s().send(`Message ${i} ${"x".repeat(80)}.`);
    expect(recapCalls).toHaveLength(1);
    expect(recapCalls[0]).toContain("- Event 1 happened.");
    expect(s().recap?.text).toMatch(/^Recap \d+: everything so far\.$/);
    const prompt = s().previewPrompt()!;
    expect(prompt.turns[0]!.content).toContain("## Story so far\nRecap");
    // The player can reword it.
    await s().saveRecapText("Ash and Mira fled the city.");
    expect(s().previewPrompt()!.turns[0]!.content).toContain("## Story so far\nAsh and Mira fled the city.");
    await s().openStory(s().activeStoryId!);
    expect(s().recap?.text).toBe("Ash and Mira fled the city.");
    // With a bigger window the whole chat fits again, so the recap stays home.
    useStore.setState({ profiles: s().profiles.map((p) => ({ ...p, contextSize: 32768 })) });
    const roomy = s().previewPrompt()!;
    expect(roomy.historyIncluded).toBe(roomy.historyTotal);
    expect(roomy.recapSent).toBe(false);
    expect(roomy.turns[0]!.content).not.toContain("## Story so far");
  });
});
