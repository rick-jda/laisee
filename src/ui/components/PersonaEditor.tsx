import { useState } from "react";
import type { Persona } from "../../core/cards/types";
import { isNarrator } from "../../core/narrator";
import { PERSONA_TARGET } from "../../core/persona";
import { useStore } from "../store";
import { LimitedField } from "./LimitedField";

/**
 * Edits one of the player's personas: who they play as. The model sees the
 * name and description with every reply. A new persona can start from a
 * character card, which the model shortens; the card itself is left as it is.
 */
export function PersonaEditor({ persona, onDone }: { persona: Persona; onDone: (p: Persona | null) => void }) {
  const exists = useStore((s) => s.personas.some((p) => p.id === persona.id));
  const isDefault = useStore((s) => s.defaultPersonaId === persona.id);
  const characters = useStore((s) => s.characters);
  const cards = useStore((s) => s.cards);
  const { savePersona, deletePersona, setDefaultPersona, setNotice, setError, summarizePersona } = useStore.getState();
  const [p, setP] = useState(persona);
  const [armed, setArmed] = useState(false);
  /** Where the text came from, when it was made from a character card. */
  const [madeFrom, setMadeFrom] = useState<string | null>(null);
  const [sourceKey, setSourceKey] = useState("");
  const [working, setWorking] = useState(false);

  const mains = characters.filter((c) => !isNarrator(c.id));
  const npcs = cards.filter((c) => c.type === "npc");

  const save = async () => {
    const name = p.name.trim();
    if (!name) {
      setError("Give the persona a name first.");
      return;
    }
    const saved = { ...p, name };
    await savePersona(saved);
    setNotice(`Saved ${name}.`);
    onDone(saved);
  };

  /** "Start from a character card": the model shortens the card into the description. */
  async function fromCard() {
    const [kind, id] = sourceKey.split(":");
    const main = kind === "character" ? mains.find((c) => c.id === id) : undefined;
    const npc = kind === "npc" ? npcs.find((c) => c.id === id) : undefined;
    const src = main
      ? { name: main.name, description: main.description, personality: main.personality }
      : npc
        ? { name: npc.title, description: npc.content }
        : null;
    if (!src) return;
    setWorking(true);
    try {
      const summary = await summarizePersona(src);
      const how =
        summary.how === "model"
          ? `Summarized from ${src.name}'s card${summary.cut ? ", then cut at a sentence because the summary ran long" : ""}.`
          : summary.how === "cut"
            ? `No model answered, so this is ${src.name}'s description cut at a sentence.`
            : `Copied from ${src.name}'s card, which was already short.`;
      setP((x) => ({ ...x, name: src.name, description: summary.description }));
      setMadeFrom(`${how} The card itself is unchanged. Adjust anything you like, then save.`);
      setSourceKey("");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="card-editor persona-editor">
      <div className="section-head">
        <span className="type-badge persona">Persona</span>
        {exists &&
          (isDefault ? (
            <span className="pill" title="New stories start with this persona">
              Default
            </span>
          ) : (
            <button className="small-btn" onClick={() => void setDefaultPersona(p.id)} title="New stories start with this persona">
              Make default
            </button>
          ))}
      </div>
      <p className="muted small">Who you play as. The model sees the name and description with every reply, so a short one leaves more room for the story.</p>
      {madeFrom && <p className="draft-note small">{madeFrom}</p>}
      <label className="stack">
        Name
        <input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} placeholder="Ash" />
      </label>
      <LimitedField
        label="Description"
        limit="persona"
        rows={6}
        value={p.description}
        hint={`Who they are, how they look, what they want. About ${PERSONA_TARGET} characters works well.`}
        onChange={(v) => setP({ ...p, description: v })}
      />
      {(mains.length > 0 || npcs.length > 0) && (
        <div className="from-card">
          <label className="stack">
            Start from a character card
            <select aria-label="Character card" value={sourceKey} onChange={(e) => setSourceKey(e.target.value)} disabled={working}>
              <option value="">Choose a main character or NPC…</option>
              {mains.length > 0 && (
                <optgroup label="Main characters">
                  {mains.map((c) => (
                    <option key={c.id} value={`character:${c.id}`}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {npcs.length > 0 && (
                <optgroup label="NPCs">
                  {npcs.map((c) => (
                    <option key={c.id} value={`npc:${c.id}`}>
                      {c.title}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <button disabled={!sourceKey || working} onClick={() => void fromCard()} title="The model shortens the card into a persona; the card stays as it is.">
            {working ? "Shortening…" : "Fill in from card"}
          </button>
        </div>
      )}
      <div className="actions">
        <button className="primary" onClick={() => void save()} disabled={working}>
          Save
        </button>
        {exists &&
          (armed ? (
            <button
              className="danger"
              onClick={async () => {
                await deletePersona(p.id);
                setNotice(`Deleted ${p.name}.`);
                onDone(null);
              }}
            >
              Delete for good
            </button>
          ) : (
            <button className="danger" onClick={() => setArmed(true)} title="Stories played as this persona keep going, with no persona">
              Delete
            </button>
          ))}
      </div>
    </div>
  );
}
