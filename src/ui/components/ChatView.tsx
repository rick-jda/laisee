import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { messageText } from "../../db/repo";
import { useStore } from "../store";

export function ChatView() {
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const activeStoryId = useStore((s) => s.activeStoryId);
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const { send, stop, renameStory } = useStore.getState();
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  // Keep the newest text in view while it streams.
  const lastText = messages.length ? messageText(messages[messages.length - 1]!) : "";
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, lastText]);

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

  return (
    <section className="chat">
      <header className="chat-header">
        {story ? (
          <input
            key={`${story.id}:${story.title}`}
            className="title-input"
            defaultValue={story.title}
            aria-label="Story title"
            onBlur={(e) => {
              const t = e.target.value.trim();
              if (t && t !== story.title) void renameStory(story.id, t);
            }}
          />
        ) : (
          <h1>Start a story</h1>
        )}
      </header>

      <div className="messages">
        {!activeStoryId || messages.length === 0 ? (
          <div className="empty">
            <p>Write the opening line below to begin.</p>
            <p className="muted small">Characters and narrative cards arrive in the next build.</p>
          </div>
        ) : (
          messages.map((m) => {
            const text = messageText(m);
            const live = m.id === streamingId;
            return (
              <article key={m.id} className={`msg ${m.role}`}>
                <div className="who">{m.role === "user" ? "You" : "Character"}</div>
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
  );
}
