import { create } from "zustand";
import { isAbort, listModels, streamChat } from "../core/adapters/openai";
import { isLocalUrl } from "../core/backends";
import { detectBackends, type DetectedBackend } from "../core/detect";
import { buildTurns } from "../core/prompt";
import type { ConnectionProfile } from "../core/types";
import { messageText, type Message, type Story } from "../db/repo";
import { getRepo, httpFetch } from "../platform";

const ACTIVE_PROFILE = "activeProfileId";

type View = "chat" | "settings";

interface State {
  ready: boolean;
  view: View;
  profiles: ConnectionProfile[];
  activeProfileId: string | null;
  stories: Story[];
  activeStoryId: string | null;
  messages: Message[];
  /** Id of the assistant message being streamed, if any. */
  streamingId: string | null;
  error: string | null;

  init(): Promise<void>;
  setView(view: View): void;
  clearError(): void;

  saveProfile(p: ConnectionProfile, makeActive?: boolean): Promise<void>;
  deleteProfile(id: string): Promise<void>;
  setActiveProfile(id: string): Promise<void>;
  detect(): Promise<DetectedBackend[]>;
  testProfile(p: ConnectionProfile): Promise<string[]>;

  newStory(): Promise<void>;
  openStory(id: string): Promise<void>;
  renameStory(id: string, title: string): Promise<void>;
  deleteStory(id: string): Promise<void>;

  send(text: string): Promise<void>;
  stop(): void;
}

let abort: AbortController | null = null;

export const useStore = create<State>((set, get) => ({
  ready: false,
  view: "chat",
  profiles: [],
  activeProfileId: null,
  stories: [],
  activeStoryId: null,
  messages: [],
  streamingId: null,
  error: null,

  async init() {
    try {
      const repo = await getRepo();
      const [profiles, stories, savedActive] = await Promise.all([
        repo.listProfiles(),
        repo.listStories(),
        repo.getSetting(ACTIVE_PROFILE),
      ]);
      const activeProfileId = profiles.some((p) => p.id === savedActive) ? savedActive : (profiles[0]?.id ?? null);
      set({ profiles, stories, activeProfileId, view: profiles.length ? "chat" : "settings", ready: true });
      if (stories[0]) await get().openStory(stories[0].id);
    } catch (err) {
      set({ ready: true, error: `Couldn't open the database: ${describe(err)}` });
    }
  },

  setView: (view) => set({ view }),
  clearError: () => set({ error: null }),

  async saveProfile(p, makeActive = false) {
    if (!isLocalUrl(p.baseUrl)) {
      throw new Error("LMRP only talks to servers on this computer (localhost or 127.0.0.1).");
    }
    const repo = await getRepo();
    await repo.saveProfile(p);
    const profiles = await repo.listProfiles();
    set({ profiles });
    if (makeActive || !get().activeProfileId) await get().setActiveProfile(p.id);
  },

  async deleteProfile(id) {
    const repo = await getRepo();
    await repo.deleteProfile(id);
    const profiles = await repo.listProfiles();
    set({ profiles });
    if (get().activeProfileId === id) {
      const next = profiles[0]?.id ?? null;
      set({ activeProfileId: next });
      if (next) await repo.setSetting(ACTIVE_PROFILE, next);
    }
  },

  async setActiveProfile(id) {
    await (await getRepo()).setSetting(ACTIVE_PROFILE, id);
    set({ activeProfileId: id });
  },

  detect: () => detectBackends(httpFetch),

  async testProfile(p) {
    if (!isLocalUrl(p.baseUrl)) throw new Error("Use an address on this computer, like http://127.0.0.1:11434/v1.");
    return listModels(p.baseUrl, httpFetch);
  },

  async newStory() {
    const repo = await getRepo();
    const story = await repo.createStory("New story");
    set({ stories: [story, ...get().stories], activeStoryId: story.id, messages: [], view: "chat" });
  },

  async openStory(id) {
    if (get().streamingId) get().stop();
    const messages = await (await getRepo()).listMessages(id);
    set({ activeStoryId: id, messages, view: "chat" });
  },

  async renameStory(id, title) {
    const repo = await getRepo();
    await repo.updateStory(id, { title });
    set({ stories: await repo.listStories() });
  },

  async deleteStory(id) {
    const repo = await getRepo();
    if (get().activeStoryId === id && get().streamingId) get().stop();
    await repo.deleteStory(id);
    const stories = await repo.listStories();
    set({ stories });
    if (get().activeStoryId === id) {
      if (stories[0]) await get().openStory(stories[0].id);
      else set({ activeStoryId: null, messages: [] });
    }
  },

  async send(text) {
    const { activeProfileId, profiles, streamingId } = get();
    const profile = profiles.find((p) => p.id === activeProfileId);
    if (streamingId) return;
    if (!profile) {
      set({ error: "Connect a model first.", view: "settings" });
      return;
    }
    if (!profile.model) {
      set({ error: "Pick a model in Settings first.", view: "settings" });
      return;
    }

    const repo = await getRepo();
    let storyId = get().activeStoryId;
    if (!storyId) {
      await get().newStory();
      storyId = get().activeStoryId!;
    }
    const story = get().stories.find((s) => s.id === storyId);

    const last = get().messages.at(-1) ?? null;
    const userMsg = await repo.addMessage(storyId, "user", text, last?.id ?? null);
    let reply = await repo.addMessage(storyId, "assistant", "", userMsg.id);
    set({ messages: [...get().messages, userMsg, reply], streamingId: reply.id, error: null });

    // Name the story after the player's first line.
    if (story && story.title === "New story" && !last) {
      await repo.updateStory(storyId, { title: titleFrom(text) });
    }

    const history = get()
      .messages.filter((m) => m.id !== reply.id)
      .map((m) => ({ role: m.role, content: messageText(m) }));
    const turns = buildTurns(story?.systemPrompt ?? "", history);

    abort = new AbortController();
    let textSoFar = "";
    let pending = false;
    const flush = () => {
      pending = false;
      if (get().streamingId !== reply.id) return;
      set({ messages: get().messages.map((m) => (m.id === reply.id ? { ...m, swipes: [textSoFar] } : m)) });
    };
    try {
      for await (const piece of streamChat(profile, turns, { fetch: httpFetch, signal: abort.signal })) {
        textSoFar += piece;
        // Repaint at most once per frame while tokens pour in.
        if (!pending) {
          pending = true;
          requestAnimationFrame(flush);
        }
      }
    } catch (err) {
      if (!isAbort(err)) set({ error: describe(err) });
    } finally {
      abort = null;
      if (textSoFar.trim()) {
        reply = await repo.setMessageText(reply, textSoFar);
        set({ messages: get().messages.map((m) => (m.id === reply.id ? reply : m)) });
      } else {
        // Nothing came back: drop the empty bubble rather than saving it.
        await repo.deleteMessage(reply.id);
        set({ messages: get().messages.filter((m) => m.id !== reply.id) });
      }
      set({ streamingId: null, stories: await repo.listStories() });
    }
  },

  stop() {
    abort?.abort();
  },
}));

function titleFrom(text: string): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > 40 ? `${line.slice(0, 40).trimEnd()}…` : line || "New story";
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
