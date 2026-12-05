import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { CARD_TYPE_INFO } from "../../core/cards/types";
import { GENRE_SEEDS, needsSaving, splitGenreReply, type GenreDraftCard } from "../../core/genreChat";
import { newId } from "../../db/repo";
import { useStore } from "../store";
import { BuilderText } from "./CampaignView";
import { LimitedField } from "./LimitedField";

/**
 * Genre chat: Lacy helps the player define a genre (tropes, conventions, tone,
 * style, pacing, stakes, things to avoid) and writes it as a genre card in the
 * side pane, where it can be edited and saved to the library.
 */
export function GenreChatView() {
  const messages = useStore((s) => s.genreChat.messages);
  const streaming = useStore((s) => s.genreStreaming);
  const hasModel = useStore((s) => !!s.profiles.find((p) => p.id === s.activeProfileId)?.model);
  const { genreSend, genreStop, genreReroll, resetGenreChat, setView } = useStore.getState();
  const [draft, setDraft] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const lastText = messages.at(-1)?.content ?? "";
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, lastText]);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);

  const submit = () => {
    const text = draft.trim();
    if (!text || streaming) return;
    setDraft("");
    void genreSend(text);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const onlyGreeting = messages.length <= 1;

  return (
    <div className="story with-scene campaign-view genre-chat">
      <section className="chat">
        <header className="chat-header">
          <div className="title-wrap">
            <div>
              <h1 className="page-title">Create a genre with Lacy</h1>
              <p className="page-subtitle muted">Talk through a genre's tropes, tone, style and pacing; Lacy writes the card.</p>
            </div>
          </div>
          <div className="actions">
            <button onClick={() => setView({ name: "cards", filter: "genre" })}>← Genres</button>
            {!onlyGreeting &&
              (armed ? (
                <button
                  className="danger"
                  onClick={() => {
                    setArmed(false);
                    setOpenId(null);
                    void resetGenreChat();
                  }}
                >
                  Clear chat and drafts?
                </button>
              ) : (
                <button onClick={() => setArmed(true)}>Start over</button>
              ))}
          </div>
        </header>

        <div className="messages">
          {messages.map((m, i) => {
            const isUser = m.role === "user";
            const live = streaming && i === messages.length - 1;
            const { text, cards, writing } = isUser ? { text: m.content, cards: [], writing: false } : splitGenreReply(m.content);
            const isLast = i === messages.length - 1;
            return (
              <article key={i} className={`msg ${m.role}`}>
                <div className="who">{isUser ? "You" : "Lacy"}</div>
                <div className="bubble">
                  {text ? <BuilderText text={text} /> : live && !writing ? <span className="typing">…</span> : null}
                  {live && text && !writing && <span className="caret" />}
                  {(cards.length > 0 || (live && writing)) && (
                    <div className="written">
                      {cards.map((c, k) => (
                        <GenreChip key={k} title={c.title} onOpen={setOpenId} />
                      ))}
                      {live && writing && <span className="muted small busy">Writing the genre card…</span>}
                    </div>
                  )}
                </div>
                {!isUser && isLast && messages[i - 1]?.role === "user" && !streaming && (
                  <div className="msg-tools">
                    <button className="ghost" onClick={() => void genreReroll()}>
                      Reroll
                    </button>
                  </div>
                )}
              </article>
            );
          })}
          {onlyGreeting && (
            <div className="seeds" aria-label="Genre ideas">
              {GENRE_SEEDS.map((s) => (
                <button
                  key={s}
                  className="chip"
                  onClick={() => {
                    setDraft(s);
                    inputRef.current?.focus();
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          {!hasModel && (
            <p className="muted small center">
              Lacy needs a model to talk to.{" "}
              <button className="link" onClick={() => setView({ name: "settings" })}>
                Connect one in Settings
              </button>
              .
            </p>
          )}
          <div ref={endRef} />
        </div>

        <footer className="composer">
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
            placeholder="Describe the genre or feel you want, answer a question, or ask for changes (Enter to send)"
            rows={3}
            aria-label="Your message"
          />
          {streaming ? (
            <button onClick={genreStop}>Stop</button>
          ) : (
            <button className="primary" onClick={submit} disabled={!draft.trim()}>
              Send
            </button>
          )}
        </footer>
      </section>
      <GenrePane openId={openId} setOpenId={setOpenId} />
    </div>
  );
}

/** A genre card Lacy wrote; opens it in the side pane if it's still there. */
function GenreChip({ title, onOpen }: { title: string; onOpen: (id: string) => void }) {
  const card = useStore((s) => s.genreChat.cards.find((c) => c.title.trim().toLowerCase() === title.trim().toLowerCase()));
  const label = (
    <>
      <span className="type-badge genre">Genre</span>
      {title}
    </>
  );
  return card ? (
    <button className="card-chip" title="Open in the side pane" onClick={() => onOpen(card.id)}>
      {label}
    </button>
  ) : (
    <span className="card-chip removed" title="Deleted from this chat">
      {label}
    </span>
  );
}

/** The genre cards written in the chat, each editable and saveable to the library. */
function GenrePane({ openId, setOpenId }: { openId: string | null; setOpenId: (id: string | null) => void }) {
  const cards = useStore((s) => s.genreChat.cards);
  const library = useStore((s) => s.cards);
  const streaming = useStore((s) => s.genreStreaming);
  const { saveGenreDraftCard, saveGenreToLibrary, setView } = useStore.getState();

  const add = () => {
    const card: GenreDraftCard = { id: newId(), title: "", content: "" };
    void saveGenreDraftCard(card);
    setOpenId(card.id);
  };

  return (
    <aside className="scene campaign-pane" aria-label="Genre cards">
      <div>
        <div className="section-head">
          <h2>Genre cards</h2>
          <button className="small-btn" onClick={add} title="Write a genre card yourself">
            + Add
          </button>
        </div>
        {cards.length === 0 ? (
          <p className="muted small">The genre card Lacy writes shows up here, where you can edit it and save it to your library.</p>
        ) : (
          <ul className="campaign-cards">
            {cards.map((c) => {
              const dirty = needsSaving(c, library);
              const saved = c.savedId && library.some((x) => x.id === c.savedId);
              return (
                <li key={c.id} className={openId === c.id ? "open" : ""}>
                  <div className="card-row">
                    <span className="type-badge genre">Genre</span>
                    <span className="card-title" title={c.title}>
                      {c.title || "Untitled"}
                    </span>
                    <button className="small-btn" aria-expanded={openId === c.id} onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                      {openId === c.id ? "Close" : "Edit"}
                    </button>
                    <DeleteDraftButton id={c.id} title={c.title} />
                  </div>
                  {openId === c.id ? <GenreCardEditor key={c.id} card={c} onClose={() => setOpenId(null)} /> : <p className="muted small clamp preview">{c.content || "Empty"}</p>}
                  {openId !== c.id && (
                    <div className="row genre-save">
                      {dirty ? (
                        <button className="primary small-btn" disabled={!c.content.trim() || streaming} onClick={() => void saveGenreToLibrary(c.id)}>
                          {saved ? "Update in library" : "Save to library"}
                        </button>
                      ) : (
                        <>
                          <span className="muted small">✓ Saved in your genres</span>
                          <button className="link small" onClick={() => setView({ name: "cards", id: c.savedId!, filter: "genre" })}>
                            Open card
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div>
        <h2>How it's used</h2>
        <p className="muted small">
          A saved genre can be picked under Genre in any story's Scene pane. While it's the story's genre, it's sent with every reply, after the Rules and before the Premise, so keep it short. Saving
          again updates the same library card.
        </p>
      </div>
    </aside>
  );
}

/** Edits a genre card in place; changes are kept when a field loses focus, so Lacy sees them next time. */
function GenreCardEditor({ card, onClose }: { card: GenreDraftCard; onClose: () => void }) {
  const { saveGenreDraftCard, saveGenreToLibrary } = useStore.getState();
  const streaming = useStore((s) => s.genreStreaming);
  const [c, setC] = useState(card);
  // A newer version from Lacy replaces what's open.
  useEffect(() => setC(card), [card]);
  const commit = () => {
    if (c.title !== card.title || c.content !== card.content) void saveGenreDraftCard(c);
  };
  return (
    <div className="campaign-editor" onBlur={commit}>
      <label className="stack">
        Title
        <input value={c.title} onChange={(e) => setC({ ...c, title: e.target.value })} placeholder="Cozy mystery" />
      </label>
      <LimitedField label="Content" limit="genre" rows={10} value={c.content} hint={CARD_TYPE_INFO.genre.hint} onChange={(v) => setC({ ...c, content: v })} />
      <div className="row">
        <button
          className="primary"
          onClick={() => {
            commit();
            onClose();
          }}
        >
          Done
        </button>
        <button
          disabled={!c.content.trim() || streaming}
          onClick={async () => {
            await saveGenreDraftCard(c);
            await saveGenreToLibrary(c.id);
            onClose();
          }}
        >
          {c.savedId ? "Done and update in library" : "Done and save to library"}
        </button>
      </div>
    </div>
  );
}

/** Deletes on the second click. Only the chat's draft goes; a card already saved stays in the library. */
function DeleteDraftButton({ id, title }: { id: string; title: string }) {
  const { deleteGenreDraftCard } = useStore.getState();
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return armed ? (
    <button className="small-btn danger" onClick={() => void deleteGenreDraftCard(id)} onBlur={() => setArmed(false)} autoFocus title="Removes it from this chat; a saved copy stays in your library">
      Remove?
    </button>
  ) : (
    <button className="small-btn danger" aria-label={`Remove ${title || "card"}`} onClick={() => setArmed(true)}>
      Remove
    </button>
  );
}
