import { useState } from "react";
import { LIBRARY_KINDS, libraryCounts, libraryLabel, type LibraryFilter } from "../../core/library";
import { useStore, type View } from "../store";
import { ImportStoryButton } from "./StoryImport";

/** The Library entry a view belongs to: a character's editor and pictures sit under Characters. */
function libraryEntry(view: View): LibraryFilter | null {
  if (view.name === "cards") return view.filter ?? "all";
  if (view.name === "character") return "character";
  if (view.name === "genreChat") return "genre";
  if (view.name === "expressions" || view.name === "sprites") return "location" in view && view.location ? "location" : "character";
  return null;
}

export function Sidebar() {
  const stories = useStore((s) => s.stories);
  const activeStoryId = useStore((s) => s.activeStoryId);
  const view = useStore((s) => s.view);
  const profiles = useStore((s) => s.profiles);
  const activeProfileId = useStore((s) => s.activeProfileId);
  const { openStory, deleteStory, setView, newStory } = useStore.getState();
  const profile = profiles.find((p) => p.id === activeProfileId);
  const characters = useStore((s) => s.characters.length);
  const cards = useStore((s) => s.cards);
  const counts = libraryCounts(characters, cards);
  const entry = libraryEntry(view);
  // Deleting takes two clicks: the first arms the button, the second deletes.
  const [armed, setArmed] = useState<string | null>(null);

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">LAISEE</div>
        <div className="brand-full">Local AI Story Engine and Editor</div>
      </div>
      <button
        className={`quick-start ${view.name === "campaign" ? "active" : ""}`}
        onClick={() => setView({ name: "campaign" })}
        title="Build a story's character, cards and opening scene by chatting with the model"
      >
        ✦ Quick start
      </button>
      <div className="section-label">Library</div>
      <nav className="nav" aria-label="Library">
        <button className={entry === "all" ? "active" : ""} aria-current={entry === "all" ? "page" : undefined} onClick={() => setView({ name: "cards" })}>
          Narrative cards
          <span className="nav-count">{counts.all}</span>
        </button>
        <div className="nav-sub" role="group" aria-label="Narrative cards by type">
          {LIBRARY_KINDS.map((k) => (
            <button
              key={k}
              className={entry === k ? "active" : ""}
              aria-current={entry === k ? "page" : undefined}
              onClick={() => setView({ name: "cards", filter: k })}
            >
              {libraryLabel(k)}
              <span className="nav-count">{counts[k] || ""}</span>
            </button>
          ))}
        </div>
      </nav>
      <div className="section-label section-head">
        Stories
        <span className="section-actions">
          <ImportStoryButton className="small-btn">Import</ImportStoryButton>
          <button className="small-btn" onClick={() => void newStory()} title="A story told by the Narrator, with no main character">
            + New story
          </button>
        </span>
      </div>
      <nav className="story-list" aria-label="Stories">
        {stories.length === 0 && <p className="muted small">Start a new story, or pick a character.</p>}
        {stories.map((s) => (
          <div key={s.id} className={`story-row ${s.id === activeStoryId && view.name === "chat" ? "active" : ""}`}>
            <button className="story-title" onClick={() => void openStory(s.id)} title={s.title}>
              {s.title}
            </button>
            {armed === s.id ? (
              <button className="danger small-btn" onClick={() => void deleteStory(s.id)} onBlur={() => setArmed(null)} autoFocus>
                Delete?
              </button>
            ) : (
              <button className="ghost icon" aria-label={`Delete ${s.title}`} onClick={() => setArmed(s.id)}>
                ✕
              </button>
            )}
          </div>
        ))}
      </nav>
      <div className="sidebar-foot">
        <button
          className="connection"
          onClick={() => setView({ name: "settings" })}
          title="Model connection: pick or change the model in Settings"
        >
          <span className={`dot ${profile?.model ? "on" : ""}`} />
          <span className="connection-text">
            {profile ? profile.name : "No model"}
            <span className="muted small">{profile ? profile.model || "no model picked" : "Connect a model"}</span>
          </span>
        </button>
        <button
          className={`settings-btn ${view.name === "settings" ? "active" : ""}`}
          onClick={() => setView({ name: "settings" })}
          title="Settings: model connection, who you play and appearance"
        >
          <span className="gear" aria-hidden="true">
            ⚙
          </span>
          Settings
        </button>
      </div>
    </aside>
  );
}
