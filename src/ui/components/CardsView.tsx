import { useState } from "react";
import { ACTIVATION_INFO, ACTIVATIONS, CARD_TYPE_INFO, CARD_TYPES, type CardType, type NarrativeCard } from "../../core/cards/types";
import { newId } from "../../db/repo";
import { useStore } from "../store";
import { LimitedField } from "./LimitedField";

const blank = (type: CardType): NarrativeCard => ({
  id: newId(),
  type,
  title: "",
  content: "",
  activation: CARD_TYPE_INFO[type].defaultActivation,
  keywords: [],
  priority: 0,
});

export function CardsView({ initialId, attachTo = null }: { initialId: string | null; attachTo?: string | null }) {
  const cards = useStore((s) => s.cards);
  const story = useStore((s) => (attachTo ? s.stories.find((x) => x.id === attachTo) : undefined));
  const [filter, setFilter] = useState<CardType | "all">("all");
  const [editing, setEditing] = useState<NarrativeCard | null>(() =>
    attachTo ? blank("lore") : (cards.find((c) => c.id === initialId) ?? null),
  );
  // Only the card opened from the story's chat goes back to it. Picking another card leaves that mode.
  const [attachId, setAttachId] = useState<string | null>(() => (attachTo && editing ? editing.id : null));
  const attaching = story && editing && editing.id === attachId ? story : null;
  const shown = filter === "all" ? cards : cards.filter((c) => c.type === filter);

  return (
    <section className="page">
      <header className="page-header">
        <h1>Narrative cards</h1>
        <div className="actions">
          <select
            aria-label="New card type"
            value=""
            onChange={(e) => e.target.value && setEditing(blank(e.target.value as CardType))}
          >
            <option value="">New card…</option>
            {CARD_TYPES.map((t) => (
              <option key={t} value={t}>
                {CARD_TYPE_INFO[t].label}
              </option>
            ))}
          </select>
        </div>
      </header>
      <div className="split">
        <div className="list-pane">
          <div className="chips" role="tablist" aria-label="Filter by type">
            {(["all", ...CARD_TYPES] as const).map((t) => (
              <button key={t} role="tab" aria-selected={filter === t} className={filter === t ? "chip on" : "chip"} onClick={() => setFilter(t)}>
                {t === "all" ? "All" : CARD_TYPE_INFO[t].label}
              </button>
            ))}
          </div>
          {shown.length === 0 && <p className="muted small pad">No cards here yet. Use New card to add one.</p>}
          <ul className="card-list">
            {shown.map((c) => (
              <li key={c.id}>
                <button className={editing?.id === c.id ? "on" : ""} onClick={() => setEditing(c)}>
                  <span className={`type-badge ${c.type}`}>{CARD_TYPE_INFO[c.type].label}</span>
                  <span className="card-title">{c.title || "Untitled"}</span>
                  {c.activation === "off" && <span className="muted small">off</span>}
                  {c.draft && <span className="draft-badge">draft</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="edit-pane">
          {editing ? (
            <CardEditor
              key={editing.id}
              card={editing}
              attachTo={attaching ? { id: attaching.id, title: attaching.title } : null}
              onDone={(c) => {
                setEditing(c);
                if (c?.id !== attachId) setAttachId(null);
              }}
            />
          ) : (
            <div className="empty">
              <p>Pick a card to edit, or make a new one.</p>
              <p className="muted small">Cards you attach to a story shape every reply. Attach them from the scene panel in a story.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function CardEditor({
  card,
  onDone,
  attachTo,
}: {
  card: NarrativeCard;
  onDone: (c: NarrativeCard | null) => void;
  /** The story this new card joins when saved. Saving then returns to that story's chat. */
  attachTo: { id: string; title: string } | null;
}) {
  const exists = useStore((s) => s.cards.some((c) => c.id === card.id));
  const { saveCard, deleteCard, setNotice, setError, setView, setStoryCard } = useStore.getState();
  const [c, setC] = useState(card);
  const [keywordText, setKeywordText] = useState(card.keywords.join(", "));
  const [armed, setArmed] = useState(false);
  const update = (patch: Partial<NarrativeCard>) => setC((x) => ({ ...x, ...patch }));
  const allowed = ACTIVATIONS.filter((a) => a !== "current" || c.type === "location");

  const save = async () => {
    if (!c.title.trim()) {
      setError("Give the card a title first.");
      return;
    }
    // Saving by hand means the player has checked it, so it's no longer a draft.
    const saved = { ...c, draft: false, title: c.title.trim(), keywords: keywordText.split(",").map((k) => k.trim()).filter(Boolean) };
    await saveCard(saved);
    if (attachTo && useStore.getState().activeStoryId === attachTo.id) {
      await setStoryCard(saved.id, true);
      setNotice(`Saved ${saved.title} and added it to this story.`);
      setView({ name: "chat" });
      return;
    }
    setNotice(`Saved ${saved.title}.`);
    onDone(saved);
  };

  return (
    <div className="card-editor">
      {attachTo && (
        <div className="attach-note small">
          <span>
            This card will be added to <strong>{attachTo.title || "your story"}</strong> when you save it.
          </span>
          <button className="small-btn" onClick={() => setView({ name: "chat" })}>
            Back to story
          </button>
        </div>
      )}
      <div className="form two">
        <label>
          Type
          <select
            value={c.type}
            onChange={(e) => {
              const type = e.target.value as CardType;
              update({ type, activation: CARD_TYPE_INFO[type].defaultActivation });
            }}
          >
            {CARD_TYPES.map((t) => (
              <option key={t} value={t}>
                {CARD_TYPE_INFO[t].label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Title
          <input value={c.title} onChange={(e) => update({ title: e.target.value })} placeholder="The Silver Lantern" />
        </label>
      </div>
      {card.draft && (
        <p className="draft-note small">
          The app drafted this card before the story said much about it. Check it over, then save to keep it.
        </p>
      )}
      <p className="muted small">{CARD_TYPE_INFO[c.type].hint}</p>
      <LimitedField label="Content" limit={c.type} rows={8} value={c.content} onChange={(v) => update({ content: v })} />
      <div className="form two">
        <label>
          When it's sent
          <select value={c.activation} onChange={(e) => update({ activation: e.target.value as NarrativeCard["activation"] })}>
            {allowed.map((a) => (
              <option key={a} value={a}>
                {ACTIVATION_INFO[a]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <input title="When keyword cards compete for space, higher priority goes first." type="number" value={c.priority} onChange={(e) => update({ priority: Number(e.target.value) })} />
        </label>
      </div>
      {c.activation === "keyword" && (
        <label className="stack">
          Keywords <span className="muted small">(comma separated, whole words, any case)</span>
          <input value={keywordText} onChange={(e) => setKeywordText(e.target.value)} placeholder="lantern, silver lantern" />
        </label>
      )}
      <div className="actions">
        <button className="primary" onClick={() => void save()}>
          Save
        </button>
        {exists &&
          (armed ? (
            <button
              className="danger"
              onClick={async () => {
                await deleteCard(c.id);
                onDone(null);
              }}
            >
              Delete for good
            </button>
          ) : (
            <button className="danger" onClick={() => setArmed(true)}>
              Delete
            </button>
          ))}
      </div>
    </div>
  );
}
