import { useState } from "react";
import type { Character } from "../../core/cards/types";
import { formById } from "../../core/forms";
import { SIDE_HINT, sideBasisOf, sideIsStale, sideSource } from "../../core/side";
import { useStore } from "../store";
import { LimitedField } from "./LimitedField";

/**
 * The Side Character Mode field: the short version of a character (or of one
 * of their Forms) sent when they're a side character. "Write side version"
 * has the model write it from the card as it is in the editor; the player can
 * then edit it. When the card has changed since, it says so.
 */
export function SideField({ character, formId, onChange }: { character: Character; formId?: string; onChange: (side: string, basis: string) => void }) {
  const { writeSideVersion } = useStore.getState();
  const [writing, setWriting] = useState(false);
  const [how, setHow] = useState<"model" | "cut" | null>(null);
  const form = formId ? formById(character, formId) : null;
  const value = (form ? form.side : character.side) ?? "";
  const basis = (form ? form.sideBasis : character.sideBasis) ?? "";
  const src = sideSource(character, formId);
  const canWrite = !!character.name.trim() && !!character.description.trim();
  const stale = sideIsStale(character, formId);

  const write = async () => {
    setWriting(true);
    try {
      const made = await writeSideVersion(src);
      onChange(made.text, sideBasisOf(src));
      setHow(made.how);
    } finally {
      setWriting(false);
    }
  };

  const label = form ? "Side Character Mode for this form (optional)" : "Side Character Mode (optional)";
  const placeholder = form
    ? "Empty: the card's side version, with this form's lines."
    : "A short version of the character, used when they're a side character in a story.";

  return (
    <LimitedField
      label={label}
      limit="character.side"
      rows={form ? 4 : 5}
      value={value}
      placeholder={placeholder}
      // Typed by hand with nothing written before: it's written from the card as it is now.
      onChange={(v) => onChange(v, basis || (v.trim() ? sideBasisOf(src) : ""))}
      action={
        <button className="small-btn" disabled={writing || !canWrite} title={canWrite ? undefined : "Give the character a name and a description first."} onClick={() => void write()}>
          {writing ? "Writing…" : value.trim() ? "Rewrite side version" : "Write side version"}
        </button>
      }
      note={
        stale ? (
          <p className="field-note warn-text">The {form ? "form or the card" : "description"} changed since this side version was written. Rewrite it, or edit it to match.</p>
        ) : how === "cut" ? (
          <p className="field-note warn-text">No model answered, so this is the description cut at a sentence. Rewrite it once a model is connected, or edit it.</p>
        ) : null
      }
      hint={SIDE_HINT}
    />
  );
}
