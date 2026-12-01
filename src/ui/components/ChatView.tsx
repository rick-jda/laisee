import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { fillMacros } from "../../core/macros";
import { messageText } from "../../db/repo";
import { useStore } from "../store";
import { Avatar } from "./Avatar";
import { PromptInspector } from "./PromptInspector";
import { ScenePanel } from "./ScenePanel";

export function ChatView() {
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const character = useStore((s) => s.characters.find((c) => c.id === story?.characterId));
  const persona = useStore((s) => s.personas.find((p) => p.id === story?.personaId));
  const { send, stop, updateStory, setView } = useStore.getState();
  const [draft, setDraft] = useState("");
  const [showScene, setShowScene] = useState(true);
  const [inspecting, setInspecting] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  // Keep the newest text in view while it streams.
  const lastText = messages.length ? messageText(messages[messages.length - 1]!) : "";
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, lastText]);

  if (!story) {
    return (
      <section className="page">
        <div className="empty">
          <p>Pick a character to start a story.</p>
          <button className="primary" onClick={() => setView({ name: "characters" })}>
            Go to characters
          </button>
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
  const userName = persona?.name ?? "You";

  return (
    <div className={`story ${showScene ? "with-scene" : ""}`}>
      <section className="chat">
        <header className="chat-header">
          <div className="title-wrap">
            {character && <Avatar src={character.avatar} name={character.name} size={32} />}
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
            <button onClick={() => setInspecting(true)}>Inspect prompt</button>
            <button className={showScene ? "on" : ""} onClick={() => setShowScene((v) => !v)} aria-pressed={showScene}>
              Scene
            </button>
          </div>
        </header>

        <div className="messages">
          {messages.length === 0 ? (
            <div className="empty">
              <p>Write the opening line below to begin.</p>
            </div>
          ) : (
            messages.map((m) => {
              const text = fillMacros(messageText(m), { char: charName, user: persona?.name ?? "you" });
              const live = m.id === streamingId;
              const isUser = m.role === "user";
              return (
                <article key={m.id} className={`msg ${m.role}`}>
                  <div className="who">
                    {!isUser && character && <Avatar src={character.avatar} name={charName} size={20} />}
                    {isUser ? userName : charName}
                    {m.swipes.length > 1 && (
                      <span className="muted small"> · {m.activeSwipe + 1} of {m.swipes.length} greetings</span>
                    )}
                  </div>
                  <div className="bubble">
                    {text || (live ? <span className="typing">…</span> : null)}
                    {live && text && <span className="caret" />}
                  </div>
                </article>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        <footer className="composer">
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
