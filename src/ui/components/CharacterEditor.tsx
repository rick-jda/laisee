import { useRef, useState } from "react";
import { bytesToDataUrl } from "../../core/cards/png";
import type { Character } from "../../core/cards/types";
import { newId } from "../../db/repo";
import { useStore } from "../store";
import { Avatar } from "./Avatar";
import { LimitedField } from "./LimitedField";

const blank = (): Character => ({
  id: newId(),
  name: "",
  description: "",
  personality: "",
  scenario: "",
  firstMessage: "",
  alternateGreetings: [],
  exampleDialogue: "",
  systemPrompt: "",
  postHistoryInstructions: "",
  creatorNotes: "",
  creator: "",
  characterVersion: "",
  tags: [],
  avatar: "",
  sourceData: {},
});

export function CharacterEditor({ id }: { id: string | null }) {
  const existing = useStore((s) => s.characters.find((c) => c.id === id));
  const { saveCharacter, deleteCharacter, newStory, setView, setNotice, setError } = useStore.getState();
  const [c, setC] = useState<Character>(() => existing ?? blank());
  const [armed, setArmed] = useState(false);
  const [tagText, setTagText] = useState(c.tags.join(", "));
  const avatarInput = useRef<HTMLInputElement>(null);
  const update = (patch: Partial<Character>) => setC((x) => ({ ...x, ...patch }));

  const save = async () => {
    if (!c.name.trim()) {
      setError("Give the character a name first.");
      return false;
    }
    const tags = tagText.split(",").map((t) => t.trim()).filter(Boolean);
    const alternateGreetings = c.alternateGreetings.filter((g) => g.trim());
    await saveCharacter({ ...c, name: c.name.trim(), tags, alternateGreetings });
    setNotice(`Saved ${c.name.trim()}.`);
    return true;
  };

  const pickAvatar = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError("That image is over 8 MB. Pick a smaller one.");
      return;
    }
    update({ avatar: bytesToDataUrl(new Uint8Array(await file.arrayBuffer()), file.type || "image/png") });
  };

  return (
    <section className="page">
      <header className="page-header">
        <button className="ghost" onClick={() => setView({ name: "characters" })}>
          ← Characters
        </button>
        <div className="actions">
          {existing && (
            <button
              onClick={async () => {
                if (await save()) await newStory(c.id);
              }}
            >
              Save and start story
            </button>
          )}
          <button className="primary" onClick={() => void save()}>
            Save
          </button>
        </div>
      </header>
      <div className="page-body narrow">
        <div className="editor-top">
          <button className="avatar-btn" onClick={() => avatarInput.current?.click()} title="Change picture">
            <Avatar src={c.avatar} name={c.name} size={96} />
          </button>
          <input ref={avatarInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void pickAvatar(e.target.files?.[0])} />
          <div className="grow">
            <label className="stack">
              Name
              <input value={c.name} onChange={(e) => update({ name: e.target.value })} placeholder="Mira" />
            </label>
            <label className="stack">
              Tags <span className="muted small">(comma separated)</span>
              <input value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="fantasy, tavern" />
            </label>
          </div>
        </div>

        <LimitedField label="Description" limit="character.description" rows={8} value={c.description} onChange={(v) => update({ description: v })} hint="Who they are, how they look, what they want. Use {{char}} and {{user}} for names." />
        <LimitedField label="Personality" limit="character.personality" rows={3} value={c.personality} onChange={(v) => update({ personality: v })} />
        <LimitedField label="Scenario" limit="character.scenario" rows={3} value={c.scenario} onChange={(v) => update({ scenario: v })} hint="The situation when the story starts. For a setting shared by many stories, use a premise card instead." />
        <LimitedField label="First message" limit="character.firstMessage" rows={5} value={c.firstMessage} onChange={(v) => update({ firstMessage: v })} hint="The character's opening line in a new story." />

        <div className="field">
          <div className="field-head">
            <span>Alternate greetings</span>
            <button className="small-btn" onClick={() => update({ alternateGreetings: [...c.alternateGreetings, ""] })}>
              Add
            </button>
          </div>
          {c.alternateGreetings.length === 0 && <p className="field-note">Other opening lines to swipe between.</p>}
          {c.alternateGreetings.map((g, i) => (
            <div key={i} className="row">
              <textarea
                rows={2}
                value={g}
                aria-label={`Alternate greeting ${i + 1}`}
                onChange={(e) => update({ alternateGreetings: c.alternateGreetings.map((x, j) => (j === i ? e.target.value : x)) })}
              />
              <button className="ghost icon" aria-label="Remove greeting" onClick={() => update({ alternateGreetings: c.alternateGreetings.filter((_, j) => j !== i) })}>
                ✕
              </button>
            </div>
          ))}
        </div>

        <LimitedField label="Example dialogue" limit="character.exampleDialogue" rows={5} value={c.exampleDialogue} onChange={(v) => update({ exampleDialogue: v })} hint="Shows the model how the character talks. Dropped first when the context fills up." />

        <details className="advanced">
          <summary>Advanced</summary>
          <LimitedField label="System prompt" limit="character.systemPrompt" rows={4} value={c.systemPrompt} onChange={(v) => update({ systemPrompt: v })} hint="Replaces LMRP's default system prompt for this character." />
          <LimitedField label="Post-history instructions" limit="character.postHistoryInstructions" rows={3} value={c.postHistoryInstructions} onChange={(v) => update({ postHistoryInstructions: v })} hint="Sent right after the latest message, where models pay the most attention." />
          <label className="stack">
            Creator notes <span className="muted small">(never sent to the model)</span>
            <textarea rows={3} value={c.creatorNotes} onChange={(e) => update({ creatorNotes: e.target.value })} />
          </label>
        </details>

        {existing && (
          <div className="danger-zone">
            <p className="muted small">Deleting keeps this character's stories, and its lore cards stay in your library.</p>
            {armed ? (
              <button
                className="danger"
                onClick={async () => {
                  await deleteCharacter(c.id);
                  setView({ name: "characters" });
                }}
              >
                Delete {c.name} for good
              </button>
            ) : (
              <button className="danger" onClick={() => setArmed(true)}>
                Delete character
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
