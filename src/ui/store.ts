import { create } from "zustand";
import { isAbort, listModels, streamChat } from "../core/adapters/openai";
import { isLocalUrl } from "../core/backends";
import { importCharacterFile } from "../core/cards/characterCard";
import type { Character, NarrativeCard, Persona } from "../core/cards/types";
import { detectBackends, type DetectedBackend } from "../core/detect";
import { buildPrompt, type BuiltPrompt } from "../core/promptBuilder";
import type { ConnectionProfile } from "../core/types";
import { messageText, type Message, type Story } from "../db/repo";
import { getRepo, httpFetch } from "../platform";

const ACTIVE_PROFILE = "activeProfileId";
const DEFAULT_PERSONA = "defaultPersonaId";

export type View =
  | { name: "chat" }
  | { name: "settings" }
  | { name: "characters" }
  | { name: "character"; id: string | null }
  | { name: "cards"; id?: string | null };

interface State {
  ready: boolean;
  view: View;
  profiles: ConnectionProfile[];
  activeProfileId: string | null;
  characters: Character[];
  cards: NarrativeCard[];
  personas: Persona[];
  defaultPersonaId: string | null;
  stories: Story[];
  activeStoryId: string | null;
  messages: Message[];
  storyCardIds: string[];
  /** The prompt sent for the latest reply in the open story, for the inspector. */
  lastPrompt: BuiltPrompt | null;
  /** Id of the assistant message being streamed, if any. */
  streamingId: string | null;
  error: string | null;
  notice: string | null;

  init(): Promise<void>;
  setView(view: View): void;
  setError(error: string | null): void;
  setNotice(notice: string | null): void;

  saveProfile(p: ConnectionProfile, makeActive?: boolean): Promise<void>;
  deleteProfile(id: string): Promise<void>;
  setActiveProfile(id: string): Promise<void>;
  detect(): Promise<DetectedBackend[]>;
  testProfile(p: ConnectionProfile): Promise<string[]>;

  importCharacter(file: File): Promise<Character | null>;
  saveCharacter(c: Character): Promise<void>;
  deleteCharacter(id: string): Promise<void>;
  saveCard(c: NarrativeCard): Promise<void>;
  deleteCard(id: string): Promise<void>;
  savePersona(p: Persona): Promise<void>;
  deletePersona(id: string): Promise<void>;
  setDefaultPersona(id: string): Promise<void>;

  newStory(characterId?: string | null): Promise<void>;
  openStory(id: string): Promise<void>;
  updateStory(fields: Parameters<Awaited<ReturnType<typeof getRepo>>["updateStory"]>[1]): Promise<void>;
  setStoryCard(cardId: string, attached: boolean): Promise<void>;
  deleteStory(id: string): Promise<void>;

  /** Builds the prompt the open story would send now, without sending it. */
  previewPrompt(extraUserText?: string): BuiltPrompt | null;
  send(text: string): Promise<void>;
  stop(): void;
}

let abort: AbortController | null = null;

export const useStore = create<State>((set, get) => {
  const refresh = {
    async stories() {
      set({ stories: await (await getRepo()).listStories() });
    },
    async library() {
      const repo = await getRepo();
      const [characters, cards, personas] = await Promise.all([repo.listCharacters(), repo.listCards(), repo.listPersonas()]);
      set({ characters, cards, personas });
    },
  };

  const activeStory = () => get().stories.find((s) => s.id === get().activeStoryId) ?? null;

  return {
    ready: false,
    view: { name: "chat" },
    profiles: [],
    activeProfileId: null,
    characters: [],
    cards: [],
    personas: [],
    defaultPersonaId: null,
    stories: [],
    activeStoryId: null,
    messages: [],
    storyCardIds: [],
    lastPrompt: null,
    streamingId: null,
    error: null,
    notice: null,

    async init() {
      try {
        const repo = await getRepo();
        const [profiles, stories, savedActive, savedPersona] = await Promise.all([
          repo.listProfiles(),
          repo.listStories(),
          repo.getSetting(ACTIVE_PROFILE),
          repo.getSetting(DEFAULT_PERSONA),
        ]);
        await refresh.library();
        const activeProfileId = profiles.some((p) => p.id === savedActive) ? savedActive : (profiles[0]?.id ?? null);
        set({
          profiles,
          stories,
          activeProfileId,
          defaultPersonaId: savedPersona,
          view: profiles.length ? (get().characters.length ? { name: "chat" } : { name: "characters" }) : { name: "settings" },
          ready: true,
        });
        if (stories[0]) {
          await get().openStory(stories[0].id);
          if (profiles.length) set({ view: { name: "chat" } });
        }
      } catch (err) {
        set({ ready: true, error: `Couldn't open the database: ${describe(err)}` });
      }
    },

    setView: (view) => set({ view }),
    setError: (error) => set({ error }),
    setNotice: (notice) => set({ notice }),

    async saveProfile(p, makeActive = false) {
      if (!isLocalUrl(p.baseUrl)) {
        throw new Error("LMRP only talks to servers on this computer (localhost or 127.0.0.1).");
      }
      const repo = await getRepo();
      await repo.saveProfile(p);
      set({ profiles: await repo.listProfiles() });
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

    async importCharacter(file) {
      try {
        const imported = importCharacterFile(new Uint8Array(await file.arrayBuffer()));
        const character = await (await getRepo()).importCharacter(imported);
        await refresh.library();
        const lore = imported.lore.length ? ` with ${imported.lore.length} lore card${imported.lore.length === 1 ? "" : "s"}` : "";
        set({ notice: `Imported ${character.name}${lore}.`, error: null });
        return character;
      } catch (err) {
        set({ error: `Couldn't import ${file.name}: ${describe(err)}` });
        return null;
      }
    },

    async saveCharacter(c) {
      await (await getRepo()).saveCharacter(c);
      await refresh.library();
    },

    async deleteCharacter(id) {
      await (await getRepo()).deleteCharacter(id);
      await Promise.all([refresh.library(), refresh.stories()]);
    },

    async saveCard(c) {
      await (await getRepo()).saveCard(c);
      await refresh.library();
    },

    async deleteCard(id) {
      await (await getRepo()).deleteCard(id);
      await Promise.all([refresh.library(), refresh.stories()]);
      set({ storyCardIds: get().storyCardIds.filter((x) => x !== id) });
    },

    async savePersona(p) {
      const repo = await getRepo();
      await repo.savePersona(p);
      await refresh.library();
      if (!get().defaultPersonaId) await get().setDefaultPersona(p.id);
    },

    async deletePersona(id) {
      const repo = await getRepo();
      await repo.deletePersona(id);
      await Promise.all([refresh.library(), refresh.stories()]);
      if (get().defaultPersonaId === id) {
        const next = get().personas[0]?.id ?? null;
        set({ defaultPersonaId: next });
        await repo.setSetting(DEFAULT_PERSONA, next ?? "");
      }
    },

    async setDefaultPersona(id) {
      await (await getRepo()).setSetting(DEFAULT_PERSONA, id);
      set({ defaultPersonaId: id });
    },

    async newStory(characterId = null) {
      const repo = await getRepo();
      const character = get().characters.find((c) => c.id === characterId);
      const story = await repo.createStory(character ? `Story with ${character.name}` : "New story", {
        characterId,
        personaId: get().personas.some((p) => p.id === get().defaultPersonaId) ? get().defaultPersonaId : null,
      });
      await refresh.stories();
      await get().openStory(story.id);
    },

    async openStory(id) {
      if (get().streamingId) get().stop();
      const repo = await getRepo();
      let [messages, storyCardIds] = await Promise.all([repo.listMessages(id), repo.storyCardIds(id)]);
      // A reply cut off by a crash or force-quit leaves an empty message behind; tidy it away.
      const empty = messages.filter((m) => m.role === "assistant" && !messageText(m).trim());
      for (const m of empty) await repo.deleteMessage(m.id);
      if (empty.length) messages = messages.filter((m) => !empty.includes(m));
      set({ activeStoryId: id, messages, storyCardIds, lastPrompt: null, view: { name: "chat" } });
    },

    async updateStory(fields) {
      const story = activeStory();
      if (!story) return;
      await (await getRepo()).updateStory(story.id, fields);
      await refresh.stories();
    },

    async setStoryCard(cardId, attached) {
      const story = activeStory();
      if (!story) return;
      await (await getRepo()).setStoryCard(story.id, cardId, attached);
      const ids = new Set(get().storyCardIds);
      if (attached) ids.add(cardId);
      else ids.delete(cardId);
      set({ storyCardIds: [...ids] });
      if (!attached && story.currentLocationId === cardId) await get().updateStory({ currentLocationId: null });
    },

    async deleteStory(id) {
      const repo = await getRepo();
      if (get().activeStoryId === id && get().streamingId) get().stop();
      await repo.deleteStory(id);
      await refresh.stories();
      if (get().activeStoryId === id) {
        const next = get().stories[0];
        if (next) await get().openStory(next.id);
        else set({ activeStoryId: null, messages: [], storyCardIds: [] });
      }
    },

    previewPrompt(extraUserText) {
      const { profiles, activeProfileId, characters, personas, cards, storyCardIds, messages } = get();
      const story = activeStory();
      const profile = profiles.find((p) => p.id === activeProfileId);
      if (!story || !profile) return null;
      const attached = new Set(storyCardIds);
      const history = messages
        .filter((m) => m.id !== get().streamingId)
        .map((m) => ({ role: m.role, content: messageText(m) }));
      if (extraUserText) history.push({ role: "user", content: extraUserText });
      return buildPrompt({
        character: characters.find((c) => c.id === story.characterId) ?? null,
        persona: personas.find((p) => p.id === story.personaId) ?? null,
        cards: cards.filter((c) => attached.has(c.id)),
        currentLocationId: story.currentLocationId,
        history,
        authorNote: story.authorNote,
        contextSize: profile.contextSize,
        maxTokens: profile.maxTokens,
      });
    },

    async send(text) {
      const { activeProfileId, profiles, streamingId } = get();
      const profile = profiles.find((p) => p.id === activeProfileId);
      if (streamingId) return;
      if (!profile?.model) {
        set({ error: profile ? "Pick a model in Settings first." : "Connect a model first.", view: { name: "settings" } });
        return;
      }

      const repo = await getRepo();
      if (!get().activeStoryId) await get().newStory();
      const story = activeStory()!;

      const last = get().messages.at(-1) ?? null;
      const userMsg = await repo.addMessage(story.id, "user", text, last?.id ?? null);
      set({ messages: [...get().messages, userMsg], error: null });
      const prompt = get().previewPrompt()!;

      let reply = await repo.addMessage(story.id, "assistant", "", userMsg.id);
      set({ messages: [...get().messages, reply], streamingId: reply.id, lastPrompt: prompt });

      // Name an untitled story after the player's first line.
      if (story.title === "New story" && !get().messages.some((m) => m.role === "user" && m.id !== userMsg.id)) {
        await repo.updateStory(story.id, { title: titleFrom(text) });
      }

      abort = new AbortController();
      let textSoFar = "";
      let pending = false;
      const flush = () => {
        pending = false;
        if (get().streamingId !== reply.id) return;
        set({ messages: get().messages.map((m) => (m.id === reply.id ? { ...m, swipes: [textSoFar] } : m)) });
      };
      try {
        for await (const piece of streamChat(profile, prompt.turns, { fetch: httpFetch, signal: abort.signal })) {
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
        set({ streamingId: null });
        await refresh.stories();
      }
    },

    stop() {
      abort?.abort();
    },
  };
});

function titleFrom(text: string): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > 40 ? `${line.slice(0, 40).trimEnd()}…` : line || "New story";
}

export function describe(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
