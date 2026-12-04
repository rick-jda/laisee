import { useEffect, useRef, type KeyboardEvent } from "react";
import { choiceLabel } from "../../core/choices";

/**
 * RPG mode's choices: the options the latest reply offered for the player's
 * next move, as a stack of dark see-through buttons, and below them a fourth
 * option that's always there, a write-in that is the prompt box. Picking an
 * option sends it as the player's own message. The number keys 1 to 3 pick
 * an option too, when no text field has focus.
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
  onPick: (text: string) => void;
  onStop: () => void;
}) {
  const { options, draft, onDraft, streaming, waiting, thinking, onPick, onStop } = props;
  const blocked = streaming || waiting;
  const area = useRef<HTMLTextAreaElement>(null);

  const pick = (text: string) => {
    if (blocked || !text.trim()) return;
    onPick(text.trim());
  };
  const submit = () => {
    if (blocked || !draft.trim()) return;
    onDraft("");
    onPick(draft.trim());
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
      <div className={`rpg-choice rpg-write ${waiting ? "waiting" : ""}`}>
        <span className="rpg-diamond" aria-hidden="true" />
        <textarea
          ref={area}
          rows={1}
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={onKey}
          readOnly={waiting}
          title={waiting ? "A moment: the scene is changing" : undefined}
          placeholder={options.length ? "Or something else…" : "What do you do?"}
          aria-label="Your own move: write what you do or say (Enter to send, Shift+Enter for a new line)"
        />
        {streaming ? (
          <button className="rpg-send" onClick={onStop}>
            Stop
          </button>
        ) : (
          <button className="rpg-send" onClick={submit} disabled={!draft.trim() || waiting} aria-label="Send">
            ➤
          </button>
        )}
      </div>
    </div>
  );
}
