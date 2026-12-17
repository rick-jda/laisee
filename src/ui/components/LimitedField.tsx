import { useId, type ReactNode } from "react";
import { LIMITS, limitState, type LimitKey } from "../../core/limits";
import { estimateTokens } from "../../core/tokens";
import { useStore } from "../store";

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  limit: LimitKey;
  rows?: number;
  hint?: string;
  placeholder?: string;
  /** A button or two beside the label, such as "Write side version". */
  action?: ReactNode;
  /** A note shown above the hint, such as a warning that the text is out of date. */
  note?: ReactNode;
}

/** A text area with a live character counter that turns amber near its limit and red over it. */
export function LimitedField({ label, value, onChange, limit, rows = 4, hint, placeholder, action, note }: Props) {
  const id = useId();
  // Re-render when Settings switches the story size, so the counter shows the new limit.
  useStore((s) => s.limitsProfile);
  const state = limitState(value, limit);
  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor={id}>{label}</label>
        {action && <span className="field-action">{action}</span>}
        <span className={`counter ${state}`} aria-live="polite">
          {value.length.toLocaleString()} / {LIMITS[limit].toLocaleString()} · about {estimateTokens(value)} tokens
        </span>
      </div>
      <textarea id={id} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {state === "over" && (
        <p className="field-note over">Over the limit by {(value.length - LIMITS[limit]).toLocaleString()} characters. Trim it so it doesn't crowd out the chat.</p>
      )}
      {note}
      {hint && state !== "over" && <p className="field-note">{hint}</p>}
    </div>
  );
}
