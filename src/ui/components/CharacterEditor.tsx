import { CORE_POSES, hasCoreSprites } from "../../core/coreSprites";
import { useRef, useState } from "react";
import { exportCharacterPng, toCardJson } from "../../core/cards/characterCard";
import { bytesToDataUrl } from "../../core/cards/png";
import type { Character } from "../../core/cards/types";
import { expressionKeyword } from "../../core/expressions";
import { isNarrator, narratorCharacter } from "../../core/narrator";
import { newId } from "../../db/repo";
import { getRepo, saveFile } from "../../platform";
import { useStore } from "../store";
import { Avatar } from "./Avatar";
import { LimitedField } from "./LimitedField";
import { FormsEditor } from "./FormsEditor";
import { ShotsField } from "./ShotsView";
import { SideField } from "./SideField";
import { CampaignDetailsField } from "./CampaignDetails";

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
  expressions: [],
  sourceData: {},
});

export function CharacterEditor({ id }: { id: string | null }) {
  const existing = useStore((s) => s.characters.find((c) => c.id === id));
  const { saveCharacter, deleteCharacter, newStory, setView, setNotice, setError, setDefaultPersona } = useStore.getState();
  const defaultPersonaId = useStore((s) => s.defaultPersonaId);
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
    // Campaign IDs are required: details that name no campaign would never be sent.
    const campaignDetails = (c.campaignDetails ?? []).filter((e) => e.text.trim() || e.campaigns.length);
    if (campaignDetails.some((e) => !e.campaigns.length)) {
      setError("Give each Campaign-Specific Details entry at least one campaign ID.");
      return false;
    }
    const tags = tagText.split(",").map((t) => t.trim()).filter(Boolean);
    const alternateGreetings = c.alternateGreetings.filter((g) => g.trim());
    const expressions = (c.expressions ?? []).map((e) => ({ ...e, name: expressionKeyword(e.name) })).filter((e) => e.image);
    // Dynamic Shots (the card's and each Form's) are edited on their own page, so keep whatever is saved there.
    const stored = useStore.getState().characters.find((x) => x.id === c.id);
    const forms = (c.forms ?? []).map((f, i) => {
      const own = stored ? stored.forms?.find((x) => x.id === f.id)?.shots : f.shots;
      const { shots: _, ...rest } = f;
      return { ...rest, name: f.name.trim() || `Form ${i + 1}`, ...(own?.length ? { shots: own } : {}) };
    });
    const shots = stored?.shots ?? c.shots;
    await saveCharacter({ ...c, name: c.name.trim(), tags, alternateGreetings, expressions, forms, shots, campaignDetails });
    setNotice(`Saved ${c.name.trim()}.`);
    return true;
  };

  /** Saves the card in the standard format other roleplay apps read, with its lore. */
  const exportAs = async (format: "png" | "json") => {
    try {
      if (!(await save())) return;
      const repo = await getRepo();
      const loreIds = new Set(await repo.characterCardIds(c.id));
      const lore = useStore.getState().cards.filter((x) => loreIds.has(x.id));
      const current = useStore.getState().characters.find((x) => x.id === c.id) ?? c;
      const base = current.name.replace(/[\\/:*?"<>|]+/g, "").trim() || "character";
      const done =
        format === "png"
          ? await saveFile(`${base}.png`, exportCharacterPng(current, lore), { name: "Character card image", extensions: ["png"] })
          : await saveFile(`${base}.json`, new TextEncoder().encode(JSON.stringify(toCardJson(current, lore), null, 2)), {
              name: "Character card JSON",
              extensions: ["json"],
            });
      if (done) setNotice(`Exported ${current.name} as ${format.toUpperCase()}.`);
    } catch (err) {
      setError(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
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
        <button className="ghost" onClick={() => setView({ name: "cards", filter: "character", id: existing ? c.id : null })}>
          ← Characters
        </button>
        <div className="actions">
          {existing && (
            <>
              <button onClick={() => void exportAs("png")} title="A PNG card other roleplay apps can import">
                Export PNG
              </button>
              <button onClick={() => void exportAs("json")}>Export JSON</button>
            </>
          )}
          {existing && (
            <button
              onClick={async () => {
                if (await save()) await newStory(c.id);
              }}
            >
              Save and start story
            </button>
          )}
          {existing && !isNarrator(c.id) && defaultPersonaId !== c.id && (
            <button
              onClick={async () => {
                if (await save()) await setDefaultPersona(c.id);
              }}
              title={`New stories are played as ${c.name || "this character"}, until you pick someone else under Playing as. They're sent as their short Side Character Mode text.`}
            >
              Play as by default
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

        {!isNarrator(c.id) && (
          <div className="field expressions-summary">
            <div className="field-head">
              <span>Expressions</span>
              <button
                className="small-btn"
                onClick={async () => {
                  if (await save()) setView({ name: "expressions", id: c.id });
                }}
              >
                {c.expressions?.length ? "Edit expressions" : "Add expressions"}
              </button>
            </div>
            {c.expressions?.length ? (
              <div className="expressions-strip">
                {c.expressions.slice(0, 12).map((e, i) => (
                  <span key={i} className="expressions-chip" title={e.name}>
                    <img src={e.image} alt="" />
                    <code>{e.name}</code>
                  </span>
                ))}
                {c.expressions.length > 12 && <span className="muted small">+{c.expressions.length - 12} more</span>}
              </div>
            ) : (
              <p className="field-note">Extra portraits, each picked by a keyword such as angry or smug. They open on their own screen.</p>
            )}
          </div>
        )}

        {!isNarrator(c.id) && (
          <div className="field expressions-summary">
            <div className="field-head">
              <span>Sprites</span>
              <button
                className="small-btn"
                onClick={async () => {
                  if (await save()) setView({ name: "sprites", id: c.id });
                }}
              >
                {c.sprite || c.sprites?.length || hasCoreSprites(c.coreSprites) ? "Edit sprites" : "Add sprites"}
              </button>
            </div>
            {c.sprite || c.sprites?.length || hasCoreSprites(c.coreSprites) ? (
              <div className="expressions-strip sprites-strip">
                {[
                  ...(c.sprite ? [{ name: "neutral", image: c.sprite }] : []),
                  ...CORE_POSES.flatMap((p) => (c.coreSprites?.[p] ? [{ name: p, image: c.coreSprites[p]!.image }] : [])),
                  ...(c.sprites ?? []),
                ].slice(0, 12).map((e, i) => (
                  <span key={i} className="expressions-chip" title={e.name}>
                    <img src={e.image} alt="" />
                    <code>{e.name}</code>
                  </span>
                ))}
              </div>
            ) : (
              <p className="field-note">Full-body pictures for the Visual Novel view: Core Sprites (Neutral and fixed poses such as Attack) and mood sprites picked by the same keywords as expressions.</p>
            )}
          </div>
        )}

        <ShotsField
          shots={c.shots}
          onOpen={async () => {
            if (await save()) setView({ name: "shots", id: c.id, kind: "character" });
          }}
        />

        {!isNarrator(c.id) && (
          <FormsEditor
            c={c}
            update={update}
            openPictures={async (formId, which) => {
              if (!(await save())) return;
              setView(which === "shots" ? { name: "shots", id: c.id, kind: "character", form: formId } : { name: which, id: c.id, form: formId });
            }}
          />
        )}

        <LimitedField label="Description" limit="character.description" rows={8} value={c.description} onChange={(v) => update({ description: v })} hint="Who they are, how they look, what they want. Use {{char}} and {{user}} for names." />
        <LimitedField label="Personality" limit="character.personality" rows={3} value={c.personality} onChange={(v) => update({ personality: v })} />
        {!isNarrator(c.id) && <SideField character={c} onChange={(side, sideBasis) => update({ side, sideBasis })} />}
        {!isNarrator(c.id) && <CampaignDetailsField character={c} onChange={(campaignDetails) => update({ campaignDetails })} />}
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
          <LimitedField label="System prompt" limit="character.systemPrompt" rows={4} value={c.systemPrompt} onChange={(v) => update({ systemPrompt: v })} hint="Replaces LAISEE's default system prompt for this character." />
          <LimitedField label="Post-history instructions" limit="character.postHistoryInstructions" rows={3} value={c.postHistoryInstructions} onChange={(v) => update({ postHistoryInstructions: v })} hint="Sent right after the latest message, where models pay the most attention." />
          <label className="stack">
            Creator notes <span className="muted small">(never sent to the model)</span>
            <textarea rows={3} value={c.creatorNotes} onChange={(e) => update({ creatorNotes: e.target.value })} />
          </label>
        </details>

        {existing && isNarrator(c.id) && (
          <div className="danger-zone">
            <p className="muted small">
              The Narrator is built in, so it can't be deleted. It tells stories that have no character of their own. Reset it to undo your edits.
            </p>
            {armed ? (
              <button
                className="danger"
                onClick={async () => {
                  const original = narratorCharacter();
                  await saveCharacter(original);
                  setC(original);
                  setTagText(original.tags.join(", "));
                  setArmed(false);
                  setNotice("The Narrator is back to its original settings.");
                }}
              >
                Yes, reset the Narrator
              </button>
            ) : (
              <button className="danger" onClick={() => setArmed(true)}>
                Reset to original
              </button>
            )}
          </div>
        )}
        {existing && !isNarrator(c.id) && (
          <div className="danger-zone">
            <p className="muted small">Deleting keeps this character's stories, and its lore cards stay in your library.</p>
            {armed ? (
              <button
                className="danger"
                onClick={async () => {
                  await deleteCharacter(c.id);
                  setView({ name: "cards", filter: "character" });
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
