import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { personaPortraitFor, portraitFor } from "../../core/expressions";
import { fillMacros } from "../../core/macros";
import { isNarrator, storyCharacter } from "../../core/narrator";
import { messageText, rawMessageText } from "../../db/repo";
import { useStore } from "../store";
import { useMemoryView } from "../memory";
import { Avatar } from "./Avatar";
import { ChatRail, ContextMeter } from "./ChatRail";
import { PromptInspector } from "./PromptInspector";
import { RichText } from "./RichText";
import { ScenePanel } from "./ScenePanel";
import { readThoughtsPlace, saveThoughtsPlace, ThoughtsStrip, type ThoughtsPlace } from "./ThoughtsStrip";
import { ToneMoodBar } from "./ToneMoodBar";

/** Size of the large portraits beside messages, in pixels. */
const PORTRAIT = 72;

export function ChatView() {
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const characters = useStore((s) => s.characters);
  const character = story ? storyCharacter(story.characterId, characters) : null;
  const persona = useStore((s) => s.personas.find((p) => p.id === story?.personaId));
  const thoughtsOn = useStore((s) => s.thoughtsOn);
  const { setThoughts, send, stop, updateStory, setView, newStory, swipe, regenerate, continueReply, editMessage, deleteMessage } = useStore.getState();
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [showScene, setShowScene] = useState(true);
  const [inspecting, setInspecting] = useState(false);
  const [thoughtsPlace, setThoughtsPlace] = useState<ThoughtsPlace>(readThoughtsPlace);
  const moveThoughts = (place: ThoughtsPlace) => {
    setThoughtsPlace(place);
    saveThoughtsPlace(place);
  };
  const endRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const memory = useMemoryView();

  // Keep the newest text in view while it streams.
  const lastText = messages.length ? messageText(messages[messages.length - 1]!) : "";
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, lastText, streamingId]);

  if (!story) {
    return (
      <section className="page">
        <div className="empty">
          <p>Start a story told by the Narrator, or pick a character to play opposite.</p>
          <div className="row">
            <button className="primary" onClick={() => void newStory()}>
              New story
            </button>
            <button onClick={() => setView({ name: "campaign" })}>Build a campaign</button>
            <button onClick={() => setView({ name: "characters" })}>Go to characters</button>
          </div>
        </div>
      </section>
    );
  }

  const submit = () => {
    const text = draft.trim();
    if (!text || streamingId) return;
    setDraft("");
    void send(text);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const charName = character?.name ?? "Character";
  // The header and the latest reply show the character's current look: the mood the player set, else the reply's own expression.
  const lastReply = [...messages].reverse().find((m) => m.role === "assistant");
  const playerMood = character ? (story.moods[character.id] ?? "") : "";
  const headerPortrait = portraitFor(character, lastReply ? rawMessageText(lastReply) : "", playerMood);
  const userName = persona?.name ?? "You";
  // With a portrait image, portraits sit large beside the messages (the character's on the left,
  // yours on the right) so expressions are easy to see; a letter placeholder stays small by the name.
  const bigLeft = !!character?.avatar || !!character?.expressions?.length;
  const bigRight = !!persona?.avatar || !!persona?.expressions?.length;
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const personaMood = persona ? (story.moods[persona.id] ?? "") : "";
  const columns = `${bigLeft ? `${PORTRAIT + 12}px` : "0px"} minmax(0, 1fr) ${bigRight ? `${PORTRAIT + 12}px` : "0px"}`;

  return (
    <div className={`story ${showScene ? "with-scene" : ""}`}>
      <section className="chat">
        <header className="chat-header">
          <div className="title-wrap">
            {character && <Avatar src={headerPortrait} name={character.name} size={32} />}
            <input
              key={`${story.id}:${story.title}`}
              className="title-input"
              defaultValue={story.title}
              aria-label="Story title"
              onBlur={(e) => {
                const t = e.target.value.trim();
                if (t && t !== story.title) void updateStory({ title: t });
              }}
            />
          </div>
          <div className="actions">
            <ContextMeter memory={memory} onOpen={() => setInspecting(true)} />
            <ExportMenu />
            <button onClick={() => setInspecting(true)}>Inspect prompt</button>
            <button
              className={thoughtsOn ? "on" : ""}
              onClick={() => void setThoughts({ on: !thoughtsOn })}
              aria-pressed={thoughtsOn}
              title="Character's Thoughts: show what the character is thinking after each reply. Adds a short instruction to the prompt."
            >
              Thoughts
            </button>
            <button className={showScene ? "on" : ""} onClick={() => setShowScene((v) => !v)} aria-pressed={showScene}>
              Scene
            </button>
          </div>
          <ToneMoodBar />
        </header>
        {thoughtsPlace === "top" && <ThoughtsStrip place="top" onMove={moveThoughts} />}

        <div className="messages-wrap">
        <div className={`messages ${messages.length > 1 ? "with-rail" : ""}`} ref={scrollerRef}>
          {messages.length === 0 ? (
            <div className="empty">
              {isNarrator(character?.id) ? (
                <>
                  <p>Set the scene to begin: who you are, where you are, and what you're doing.</p>
                  <p className="muted small">The Narrator describes the world and plays everyone you meet.</p>
                </>
              ) : (
                <p>Write the opening line below to begin.</p>
              )}
            </div>
          ) : (
            messages.map((m, i) => {
              const text = fillMacros(messageText(m), { char: charName, user: persona?.name ?? "you" });
              const live = m.id === streamingId;
              const isUser = m.role === "user";
              const isLast = i === messages.length - 1;
              const busy = !!streamingId;
              const isEditing = editing?.id === m.id;
              // The opening message's alternatives are greetings; later ones are rerolls.
              const altLabel = i === 0 && !isUser ? "greetings" : "versions";
              const portrait = isUser
                ? personaPortraitFor(persona, messageText(m), m.id === lastUser?.id ? personaMood : "")
                : portraitFor(character, rawMessageText(m), m.id === lastReply?.id ? playerMood : "");
              const big = isUser ? bigRight && !!portrait : bigLeft && !!portrait;
              const small = !big && (isUser ? !!persona : !!character);
              const memoryLine = m.id === memory?.firstInMemoryId && (
                <div key={`memory:${m.id}`} className="memory-line" role="separator" title="The model only sees the messages below this line. Earlier ones come back only as chronicle notes, when they're relevant.">
                  <span>The model's memory starts here</span>
                </div>
              );
              return [
                memoryLine,
                <article key={m.id} data-msg-id={m.id} className={`msg ${m.role}`} style={{ gridTemplateColumns: columns, maxWidth: 760 + (bigLeft ? PORTRAIT + 12 : 0) + (bigRight ? PORTRAIT + 12 : 0) }}>
                  <div className="msg-portrait left">{!isUser && big && <Avatar src={portrait} name={charName} size={PORTRAIT} />}</div>
                  <div className="msg-body">
                  <div className="who">
                    {small && <Avatar src={portrait} name={isUser ? userName : charName} size={20} />}
                    {isUser ? userName : charName}
                  </div>
                  {isEditing ? (
                    <div className="edit-box">
                      <textarea
                        autoFocus
                        value={editing.text}
                        onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                        rows={Math.min(12, Math.max(3, editing.text.split("\n").length + 1))}
                        aria-label="Edit message"
                      />
                      <div className="row">
                        <button
                          className="primary"
                          onClick={() => {
                            void editMessage(m.id, editing.text);
                            setEditing(null);
                          }}
                        >
                          Save
                        </button>
                        <button onClick={() => setEditing(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <div className="bubble">
                      {text ? <RichText text={text} /> : live ? <span className="typing">…</span> : null}
                      {live && text && <span className="caret" />}
                    </div>
                  )}
                  {!live && !isEditing && (
                    <div className="msg-tools">
                      {!isUser && (m.swipes.length > 1 || isLast) && (
                        <span className="swipes">
                          <button className="ghost" disabled={busy || m.activeSwipe === 0} onClick={() => void swipe(m.id, -1)} aria-label="Previous version">
                            ‹
                          </button>
                          <span className="muted small">
                            {m.activeSwipe + 1} / {m.swipes.length} {altLabel}
                          </span>
                          <button
                            className="ghost"
                            disabled={busy || (m.activeSwipe === m.swipes.length - 1 && !(isLast && i > 0))}
                            onClick={() => void swipe(m.id, 1)}
                            aria-label={m.activeSwipe === m.swipes.length - 1 ? "Write another version" : "Next version"}
                            title={m.activeSwipe === m.swipes.length - 1 ? "Write another version" : undefined}
                          >
                            ›
                          </button>
                        </span>
                      )}
                      {!isUser && isLast && i > 0 && (
                        <>
                          <button className="ghost" disabled={busy} onClick={() => void regenerate()}>
                            Reroll
                          </button>
                          <button className="ghost" disabled={busy} onClick={() => void continueReply()}>
                            Continue
                          </button>
                        </>
                      )}
                      <button className="ghost" disabled={busy} onClick={() => setEditing({ id: m.id, text: messageText(m) })}>
                        Edit
                      </button>
                      <DeleteButton disabled={busy} onDelete={() => void deleteMessage(m.id)} />
                    </div>
                  )}
                  </div>
                  <div className="msg-portrait right">{isUser && big && <Avatar src={portrait} name={userName} size={PORTRAIT} />}</div>
                </article>,
              ];
            })
          )}
          {memory?.noneInMemory && (
            <div className="memory-line" role="separator">
              <span>None of the chat fits in the model's memory. Raise the context size or trim the cards.</span>
            </div>
          )}
          <div ref={endRef} />
        </div>
        <ChatRail messages={messages} scroller={scrollerRef} memory={memory} names={{ user: userName, char: charName }} />
        </div>

        {thoughtsPlace === "composer" && <ThoughtsStrip place="composer" onMove={moveThoughts} />}
        <footer className={`composer ${thoughtsOn && thoughtsPlace === "composer" ? "under-thoughts" : ""}`}>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
            placeholder="What do you do? (Enter to send, Shift+Enter for a new line)"
            rows={3}
            aria-label="Your message"
          />
          {streamingId ? (
            <button onClick={stop}>Stop</button>
          ) : (
            <button className="primary" onClick={submit} disabled={!draft.trim()}>
              Send
            </button>
          )}
        </footer>
      </section>
      {showScene && <ScenePanel />}
      {inspecting && <PromptInspector onClose={() => setInspecting(false)} />}
    </div>
  );
}

/** Deletes on the second click, so a stray click can't lose a message. */
function DeleteButton({ onDelete, disabled }: { onDelete: () => void; disabled: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button className={`ghost ${armed ? "danger" : ""}`} disabled={disabled} onClick={() => (armed ? onDelete() : setArmed(true))}>
      {armed ? "Really delete?" : "Delete"}
    </button>
  );
}

function ExportMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { exportStory } = useStore.getState();
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const pick = (format: "md" | "json") => {
    setOpen(false);
    void exportStory(format);
  };
  return (
    <div className="menu" ref={ref}>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="menu">
        Export
      </button>
      {open && (
        <div className="menu-items" role="menu">
          <button role="menuitem" onClick={() => pick("md")}>
            Transcript (Markdown)
            <span className="muted">Easy to read or share</span>
          </button>
          <button role="menuitem" onClick={() => pick("json")}>
            Full backup (JSON)
            <span className="muted">Every version, the chronicle and cards</span>
          </button>
        </div>
      )}
    </div>
  );
}
