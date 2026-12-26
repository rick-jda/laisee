import { useEffect, useRef, useState, type ReactNode } from "react";
import { CARD_TYPE_INFO, type CardType } from "../../core/cards/types";
import type { BackupItem, Differing } from "../../core/storyBackup";
import { useStore } from "../store";

/** Picks a story backup file; what it would add is shown before anything is saved. */
export function ImportStoryButton({ children, className }: { children: ReactNode; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const { readStoryBackup } = useStore.getState();
  return (
    <>
      <button className={className} onClick={() => input.current?.click()} title="Import a story from a full backup (JSON)">
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void readStoryBackup(file);
        }}
      />
    </>
  );
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const kindLabel = (kind: string) => (kind === "character" ? "Character" : (CARD_TYPE_INFO[kind as CardType]?.label ?? "Card"));

function Names({ items }: { items: BackupItem[] }) {
  return (
    <ul className="story-import-names small">
      {items.map((x, i) => (
        <li key={i}>
          {x.name || "Untitled"} <span className="muted">{kindLabel(x.kind)}</span>
        </li>
      ))}
    </ul>
  );
}

/** What a picked backup holds and what it would add, for the player to confirm. */
export function StoryImportDialog() {
  const waiting = useStore((s) => s.storyImport);
  const [differing, setDiffering] = useState<Differing>("library");
  const confirm = useRef<HTMLButtonElement>(null);
  const { importStory, cancelStoryImport } = useStore.getState();

  useEffect(() => {
    if (!waiting) return;
    setDiffering("library");
    confirm.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && cancelStoryImport();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [waiting, cancelStoryImport]);

  if (!waiting) return null;
  const s = waiting.summary;
  const facts = [count(s.messages, "message"), s.branches > 1 ? count(s.branches, "branch", "branches") : "", s.chronicle ? count(s.chronicle, "chronicle entry", "chronicle entries") : ""].filter(Boolean);
  return (
    <div className="overlay" onClick={cancelStoryImport}>
      <div className="dialog story-import-dialog" role="dialog" aria-modal="true" aria-label="Import story" onClick={(e) => e.stopPropagation()}>
        <header className="dialog-head">
          <h2>Import story</h2>
          <button className="ghost" onClick={cancelStoryImport} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="dialog-body">
          <div>
            <h3>{s.title || "Untitled story"}</h3>
            <p className="muted small">{facts.join(" · ")}</p>
          </div>
          {s.storyExists && <p>You already have this story. The backup will be added beside it as "{s.title} (restored)", and yours stays as it is.</p>}
          {s.partial && (
            <p>
              This backup is from an older version of LAISEE. It holds only the branch that was open, and names its characters without their cards. Characters in your library with the same names are used; others are added with only a name to fill in.
            </p>
          )}
          {s.added.length > 0 && (
            <div>
              Added to your library:
              <Names items={s.added} />
            </div>
          )}
          {s.differing.length > 0 && (
            <fieldset className="story-import-choice">
              <legend>Different in your library now:</legend>
              <Names items={s.differing} />
              <label>
                <input type="radio" name="differing" checked={differing === "library"} onChange={() => setDiffering("library")} />
                Use the ones in my library
              </label>
              <label>
                <input type="radio" name="differing" checked={differing === "copies"} onChange={() => setDiffering("copies")} />
                Add the backup's versions as separate cards
              </label>
            </fieldset>
          )}
          {s.same > 0 && <p className="muted small">{count(s.same, "card")} already in your library will be used as {s.same === 1 ? "it is" : "they are"}.</p>}
          <div className="row form-import-actions">
            <button onClick={cancelStoryImport}>Cancel</button>
            <button ref={confirm} className="primary" onClick={() => void importStory(differing)}>
              Import story
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
