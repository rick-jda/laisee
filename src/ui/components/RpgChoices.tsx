import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { choiceLabel } from "../../core/choices";
import { AuthorNoteField, type AuthorNoteState } from "./AuthorNote";
import type { ImpersonateState } from "./Impersonate";
import { AttachPictureButton, PictureTray, type PicturesState } from "./Pictures";

/**
 * RPG mode's choices: the options the latest reply offered for the player's
 * next move, as a stack of dark see-through buttons, and below them a fourth
 * option that's always there, a write-in that is the prompt box. Picking an
 * option sends it as the player's own message. The number keys 1 to 3 pick
 * an option too, when no text field has focus. Under the write-in, "Add author's
 * note" opens the Author's note, which goes out with whichever option is picked next,
 * and "Impersonate" has the model write the player's move into the write-in.
 */
export function RpgChoices(props: {
  options: string[];
  draft: string;
  onDraft: (text: string) => void;
  /** A reply is being written: options can't be picked, and the write-in offers Stop. */
  streaming: boolean;
  /** The stage is pausing for a change (see VisualNovel): nothing can be sent for a moment. */
  waiting: boolean;
  /** The options are still being asked for. */
  thinking: boolean;
  /** Sends the player's move; the pictures attached go with it. */
  onPick: (text: string, images: string[]) => void;
  onStop: () => void;
  note: AuthorNoteState;
  impersonate: ImpersonateState;
  pictures: PicturesState;
}) {
  const { options, draft, onDraft, streaming: replying, waiting, thinking, onPick, onStop, note, impersonate, pictures } = props;
  // While the model writes the player's move, the write-in fills and offers Stop.
  const streaming = replying || impersonate.running;
  // The note field stays open while there's a note, and opens on "Add author's note".
  const [noteOpen, setNoteOpen] = useState(false);
  const showNote = noteOpen || !!note.note.trim();
  // Once a note has gone out and been removed, the field folds back into the button.
  const lastSaved = useRef(note.saved);
  useEffect(() => {
    const before = lastSaved.current;
    lastSaved.current = note.saved;
    // Folds unless something new is being typed in it.
    if (before.trim() && !note.saved.trim() && (note.note === before || !note.note.trim())) setNoteOpen(false);
  }, [note.saved, note.note]);
  const blocked = streaming || waiting;
  const area = useRef<HTMLTextAreaElement>(null);

  const pick = (text: string) => {
    if (blocked || !text.trim()) return;
    onPick(text.trim(), pictures.take());
  };
  const submit = () => {
    if (blocked || (!draft.trim() && !pictures.pictures.length)) return;
    onDraft("");
    onPick(draft.trim(), pictures.take());
  };

  // 1, 2 or 3 picks that option, unless the player is typing somewhere.
  const latest = useRef({ options, pick });
  latest.current = { options, pick };
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const n = Number(e.key);
      const option = Number.isInteger(n) && n >= 1 ? latest.current.options[n - 1] : undefined;
      if (!option) return;
      e.preventDefault();
      latest.current.pick(option);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // The write-in grows with what's typed, up to a few lines.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [draft]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="rpg-choices" role="group" aria-label="What do you do?">
      {options.map((o, i) => (
        <button key={`${i}:${o}`} className="rpg-choice" disabled={blocked} onClick={() => pick(o)} title={`Press ${i + 1}`}>
          <span className="rpg-diamond" aria-hidden="true" />
          <span className="rpg-choice-text">{choiceLabel(o)}</span>
        </button>
      ))}
      {thinking && (
        <div className="rpg-choice rpg-thinking" aria-live="polite">
          <span className="rpg-diamond" aria-hidden="true" />
          <span className="rpg-choice-text">Thinking of choices…</span>
        </div>
      )}
      <PictureTray state={pictures} className="rpg-pictures" />
      <div className={`rpg-choice rpg-write ${waiting ? "waiting" : ""} ${pictures.dragging ? "dropping" : ""}`} {...pictures.dropProps}>
        <span className="rpg-diamond" aria-hidden="true" />
        <textarea
          ref={area}
          rows={1}
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={onKey}
          onPaste={pictures.onPaste}
          readOnly={waiting || impersonate.running}
          title={waiting ? "A moment: the scene is changing" : impersonate.running ? "Writing your move…" : undefined}
          placeholder={options.length ? "Or something else…" : "What do you do?"}
          aria-label="Your own move: write what you do or say (Enter to send, Shift+Enter for a new line)"
        />
        <AttachPictureButton state={pictures} className="rpg-send rpg-picture" />
        {streaming ? (
          <button className="rpg-send" onClick={onStop}>
            Stop
          </button>
        ) : (
          <button className="rpg-send" onClick={submit} disabled={(!draft.trim() && !pictures.pictures.length) || waiting} aria-label="Send">
            ➤
          </button>
        )}
      </div>
      {showNote && (
        <div className="rpg-note">
          <AuthorNoteField state={note} rows={2} autoFocus={noteOpen && !note.note} />
        </div>
      )}
      <div className="rpg-tools">
        {!showNote ? (
          <button className="rpg-note-toggle" onClick={() => setNoteOpen(true)}>
            + Add author's note
          </button>
        ) : (
          !note.note.trim() && (
            <button className="rpg-note-toggle" onClick={() => setNoteOpen(false)}>
              Hide author's note
            </button>
          )
        )}
        <button className="rpg-note-toggle" onClick={() => void impersonate.run()} disabled={streaming || waiting} title={impersonate.title}>
          Impersonate
        </button>
      </div>
    </div>
  );
}
