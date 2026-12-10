import { useState } from "react";
import { useStore } from "../store";
import { RichText } from "./RichText";

/** Stories whose recap was put away in the Visual Novel or RPG view, for this run of the app. */
const dismissed = new Set<string>();

/**
 * A sequel's "Previously on…" recap (see core/sequel), shown as its opening
 * for the player to read. In the chat it sits above the first message and
 * folds away; on the Visual Novel or RPG stage it covers the scene until
 * the player presses Begin. Nothing shows for a story without one.
 */
export function PreviouslyOn({ stage = false }: { stage?: boolean }) {
  const storyId = useStore((s) => s.activeStoryId);
  const card = useStore((s) => s.cards.find((c) => c.sequelPart === "recap" && s.storyCardIds.includes(c.id) && c.content.trim()));
  const count = useStore((s) => s.messages.length);
  const { setView } = useStore.getState();
  // Folded once the sequel is under way; open while it's just begun.
  const [open, setOpen] = useState(count <= 2);
  const [, redraw] = useState(0);
  if (!card || !storyId) return null;
  const edit = (
    <button className="link small previously-edit" onClick={() => setView({ name: "cards", id: card.id })} title="Edit the recap card; the model reads it with every reply">
      Edit
    </button>
  );
  if (stage) {
    if (dismissed.has(storyId) || count > 2) return null;
    return (
      <div className="previously-stage" role="dialog" aria-label={card.title}>
        <div className="previously-card">
          <h2 className="previously-title">{card.title}</h2>
          <div className="previously-text">
            <RichText text={card.content} />
          </div>
          <div className="row previously-actions">
            {edit}
            <button
              className="primary"
              onClick={() => {
                dismissed.add(storyId);
                redraw((n) => n + 1);
              }}
            >
              Begin
            </button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <section className={`previously ${open ? "open" : ""}`} aria-label={card.title}>
      <div className="previously-head">
        <button className="link previously-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span aria-hidden="true">{open ? "▾" : "▸"}</span> {card.title}
        </button>
        {open && edit}
      </div>
      {open && (
        <div className="previously-text">
          <RichText text={card.content} />
        </div>
      )}
    </section>
  );
}
