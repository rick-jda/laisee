import { useCallback, useEffect, useRef, useState } from "react";
import { LIMITS } from "../../core/limits";
import { useStore } from "../store";

/**
 * The story's Author's note as it's being typed. It's saved a moment after typing
 * stops, when the field loses focus, and (through `commit`) just before a message
 * is sent, so the note always goes out with the message it was written for.
 */
export function useAuthorNote() {
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId) ?? null);
  const saved = story?.authorNote ?? "";
  const storyId = story?.id ?? null;
  const [note, setNoteState] = useState(saved);
  const noteRef = useRef(note);
  const savedRef = useRef(saved);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A note saved elsewhere (cleared after a reply, or another story opened) shows here,
  // unless something new is being typed that hasn't been saved yet.
  const lastStory = useRef(storyId);
  useEffect(() => {
    const switched = lastStory.current !== storyId;
    lastStory.current = storyId;
    const typing = noteRef.current !== savedRef.current;
    savedRef.current = saved;
    if (switched || !typing) {
      noteRef.current = saved;
      setNoteState(saved);
    }
  }, [saved, storyId]);

  const commit = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const text = noteRef.current;
    if (text === savedRef.current) return;
    savedRef.current = text;
    await useStore.getState().updateStory({ authorNote: text });
  }, []);

  const setNote = useCallback(
    (text: string) => {
      noteRef.current = text;
      setNoteState(text);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void commit(), 600);
    },
    [commit],
  );
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return { note, setNote, commit, saved };
}

export type AuthorNoteState = ReturnType<typeof useAuthorNote>;

/**
 * The Author's note field and its "Remove note after next message" tick box.
 * `compact` is RPG mode's look, on the dark stage.
 */
export function AuthorNoteField(props: { state: AuthorNoteState; rows?: number; autoFocus?: boolean; className?: string }) {
  const { state, rows = 2, autoFocus, className } = props;
  const noteOnce = useStore((s) => s.noteOnce);
  const { setNoteOnce } = useStore.getState();
  const live = !!state.saved.trim();
  return (
    <div className={`author-note ${className ?? ""}`}>
      <textarea
        rows={rows}
        autoFocus={autoFocus}
        // A green border while a saved note goes into the prompt; plain when empty.
        className={live ? "in-effect" : undefined}
        title={`${live ? (noteOnce ? "In effect: sent with the next reply, then removed. " : "In effect: sent with every reply. ") : ""}*moods* and [forms] here work as if typed in your message.`}
        value={state.note}
        maxLength={LIMITS.authorNote}
        placeholder="Author's note: a nudge for the next reply"
        aria-label="Author's note"
        onChange={(e) => state.setNote(e.target.value)}
        onBlur={() => void state.commit()}
      />
      <label className="author-note-once" title="Untick to keep the note for every reply until you change it">
        <input type="checkbox" checked={noteOnce} onChange={(e) => void setNoteOnce(e.target.checked)} />
        Remove note after next message
      </label>
    </div>
  );
}
