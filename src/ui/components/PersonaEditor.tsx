import { useEffect, useRef, useState } from "react";
import { bytesToDataUrl } from "../../core/cards/png";
import type { Persona } from "../../core/cards/types";
import { isNarrator } from "../../core/narrator";
import { PERSONA_TARGET } from "../../core/persona";
import { useStore } from "../store";
import { Avatar } from "./Avatar";
import { LimitedField } from "./LimitedField";
import { ShotsField } from "./ShotsView";

/**
 * Edits one of the player's personas: who they play as. The model sees the
 * name and description with every reply. A new persona can start from a
 * character card, which the model shortens; the card itself is left as it is.
 */
export function PersonaEditor({
  persona,
  onDone,
  attachTo = null,
  fromCharacter,
}: {
  persona: Persona;
  onDone: (p: Persona | null) => void;
  /** A story this new persona is made for: saving makes it the story's Playing as and returns to its chat. */
  attachTo?: { id: string; title: string } | null;
  /** A character to fill this new persona in from, as soon as it opens ("Turn into persona"). */
  fromCharacter?: string;
}) {
  const exists = useStore((s) => s.personas.some((p) => p.id === persona.id));
  const isDefault = useStore((s) => s.defaultPersonaId === persona.id);
  const characters = useStore((s) => s.characters);
  const cards = useStore((s) => s.cards);
  // Saved expressions (edited on their own screen), else ones copied in from a character card.
  const storedExpressions = useStore((s) => s.personas.find((x) => x.id === persona.id)?.expressions);
  const storedSprite = useStore((s) => s.personas.find((x) => x.id === persona.id)?.sprite);
  const storedSprites = useStore((s) => s.personas.find((x) => x.id === persona.id)?.sprites);
  const storedShots = useStore((s) => s.personas.find((x) => x.id === persona.id)?.shots);
  const { savePersona, deletePersona, setDefaultPersona, setNotice, setError, summarizePersona, setView, updateStory } = useStore.getState();
  const avatarInput = useRef<HTMLInputElement>(null);
  const [p, setP] = useState(persona);
  const expressions = storedExpressions ?? p.expressions ?? [];
  const [armed, setArmed] = useState(false);
  /** Where the text came from, when it was made from a character card. */
  const [madeFrom, setMadeFrom] = useState<string | null>(null);
  const [sourceKey, setSourceKey] = useState("");
  const [working, setWorking] = useState(false);

  const mains = characters.filter((c) => !isNarrator(c.id));
  const npcs = cards.filter((c) => c.type === "npc");

  // "Turn into persona" from the Characters library: fill in from that character once, on opening.
  const started = useRef(false);
  useEffect(() => {
    if (!fromCharacter || started.current) return;
    started.current = true;
    void fromCard(`character:${fromCharacter}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromCharacter]);

  /** Saves; returns false when it can't (no name yet). */
  const store = async (quiet = false): Promise<boolean> => {
    const name = p.name.trim();
    if (!name) {
      setError("Give the persona a name first.");
      return false;
    }
    // Expressions are edited on their own screen, so keep whatever is saved there.
    const current = useStore.getState().personas.find((x) => x.id === p.id);
    // Sprites too, on theirs.
    const saved = { ...p, name, expressions: current?.expressions ?? p.expressions ?? [], sprite: (current ? current.sprite : p.sprite) ?? "", sprites: (current ? current.sprites : p.sprites) ?? [], spriteFrame: current ? current.spriteFrame : p.spriteFrame, shots: current ? current.shots : p.shots };
    await savePersona(saved);
    // Made from a story's chat: it becomes the story's persona, and the story carries on where it was.
    if (!quiet && attachTo && useStore.getState().activeStoryId === attachTo.id) {
      await updateStory({ personaId: saved.id });
      setNotice(`Saved ${name}. You're now playing as ${name} in this story.`);
      setView({ name: "chat" });
      return true;
    }
    if (!quiet) {
      setNotice(`Saved ${name}.`);
      onDone(saved);
    }
    return true;
  };
  const save = () => store();

  const pickAvatar = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError("That image is over 8 MB. Pick a smaller one.");
      return;
    }
    const avatar = bytesToDataUrl(new Uint8Array(await file.arrayBuffer()), file.type || "image/png");
    setP((x) => ({ ...x, avatar }));
  };

  /** "Start from a character card": the model shortens the card into the description. */
  async function fromCard(key = sourceKey) {
    const [kind, id] = key.split(":");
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
      // A main character's portrait and expressions come along, so the persona looks the same.
      const looks = main ? { avatar: main.avatar, expressions: main.expressions ?? [], sprite: main.sprite ?? "", sprites: main.sprites ?? [], spriteFrame: main.spriteFrame } : {};
      setP((x) => ({ ...x, name: src.name, description: summary.description, ...looks }));
      const pictures = main?.avatar || main?.expressions?.length ? " Its portrait and expressions were copied too." : "";
      setMadeFrom(`${how}${pictures} The card itself is unchanged. Adjust anything you like, then save.`);
      setSourceKey("");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="card-editor persona-editor">
      {attachTo && (
        <div className="attach-note small">
          <span>
            When you save, you'll play as this persona in <strong>{attachTo.title || "your story"}</strong>. The story carries on where you left it.
          </span>
          <button className="small-btn" onClick={() => setView({ name: "chat" })}>
            Back to story
          </button>
        </div>
      )}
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
      <div className="editor-top">
        <div className="persona-portrait">
          <button className="avatar-btn" onClick={() => avatarInput.current?.click()} title="Change portrait">
            <Avatar src={p.avatar ?? ""} name={p.name} size={88} />
          </button>
          {p.avatar ? (
            <button className="link small" onClick={() => setP({ ...p, avatar: "" })}>
              Remove
            </button>
          ) : (
            <span className="muted small">Add portrait</span>
          )}
        </div>
        <input ref={avatarInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void pickAvatar(e.target.files?.[0])} />
        <div className="grow">
          <label className="stack">
            Name
            <input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} placeholder="Ash" />
          </label>
          <div className="field expressions-summary">
            <div className="field-head">
              <span>Expressions</span>
              <button
                className="small-btn"
                onClick={async () => {
                  if (await store(true)) setView({ name: "expressions", id: p.id, persona: true });
                }}
              >
                {expressions.length ? "Edit expressions" : "Add expressions"}
              </button>
            </div>
            {expressions.length ? (
              <div className="expressions-strip">
                {expressions.slice(0, 8).map((e, i) => (
                  <span key={i} className="expressions-chip" title={e.name}>
                    <img src={e.image} alt="" />
                    <code>{e.name}</code>
                  </span>
                ))}
                {expressions.length > 8 && <span className="muted small">+{expressions.length - 8} more</span>}
              </div>
            ) : (
              <p className="field-note">Extra portraits beside your messages, picked by your mood or by an action like *grins*.</p>
            )}
          </div>
          <div className="field expressions-summary">
            <div className="field-head">
              <span>Sprites</span>
              <button
                className="small-btn"
                onClick={async () => {
                  if (await store(true)) setView({ name: "sprites", id: p.id, persona: true });
                }}
              >
                {storedSprite || storedSprites?.length ? "Edit sprites" : "Add sprites"}
              </button>
            </div>
            <p className="field-note">
              {storedSprite || storedSprites?.length
                ? `${storedSprite ? "Main sprite" : "No main sprite"}${storedSprites?.length ? ` and ${storedSprites.length} variant${storedSprites.length === 1 ? "" : "s"}` : ""}. Shown on the Visual Novel stage when "Show me on stage" is on in the Scene pane.`
                : "Full-body pictures of you for the Visual Novel view. Off stage unless you turn on \"Show me on stage\" in the Scene pane."}
            </p>
          </div>
          <ShotsField
            shots={storedShots}
            onOpen={async () => {
              if (await store(true)) setView({ name: "shots", id: p.id, kind: "persona" });
            }}
          />
        </div>
      </div>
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
