import { useState } from "react";
import { useStore } from "../store";

export function Sidebar() {
  const stories = useStore((s) => s.stories);
  const activeStoryId = useStore((s) => s.activeStoryId);
  const view = useStore((s) => s.view);
  const profiles = useStore((s) => s.profiles);
  const activeProfileId = useStore((s) => s.activeProfileId);
  const { newStory, openStory, deleteStory, setView } = useStore.getState();
  const profile = profiles.find((p) => p.id === activeProfileId);
  // Deleting takes two clicks: the first arms the button, the second deletes.
  const [armed, setArmed] = useState<string | null>(null);

  return (
    <aside className="sidebar">
      <div className="brand">LMRP</div>
      <button className="primary" onClick={() => void newStory()}>
        New story
      </button>
      <nav className="story-list" aria-label="Stories">
        {stories.length === 0 && <p className="muted small">No stories yet.</p>}
        {stories.map((s) => (
          <div key={s.id} className={`story-row ${s.id === activeStoryId && view === "chat" ? "active" : ""}`}>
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
      <button className={`connection ${view === "settings" ? "active" : ""}`} onClick={() => setView("settings")}>
        <span className={`dot ${profile?.model ? "on" : ""}`} />
        <span className="connection-text">
          {profile ? (
            <>
              {profile.name}
              <span className="muted small">{profile.model || "no model picked"}</span>
            </>
          ) : (
            "Connect a model"
          )}
        </span>
      </button>
    </aside>
  );
}
