import { useRef, useState, type DragEvent } from "react";
import type { DynamicShot } from "../../core/cards/types";
import { cleanKeywords, cooldownOf, DEFAULT_COOLDOWN, MAX_COOLDOWN, MAX_SHOTS, type ShotOwnerKind } from "../../core/dynamicShots";
import { importNotice, importShots } from "../../core/formImport";
import { namedForms } from "../../core/forms";
import { keywordAt } from "../../core/keywords";
import { newId } from "../../db/repo";
import { imageFromFile, SPRITE_SIDE } from "../expressionFiles";
import { useStore } from "../store";
import { FormImportDialog, type ImportSource } from "./FormImport";
import { ShotFocusPreview } from "./ShotCut";

const SHAPE_WORD = { triangle: "a slanted triangle", circle: "a circle", square: "a square" } as const;

/** A file's name as a shot's first name and keyword: "sword drawn.png" → "sword drawn". */
const nameFromFile = (file: string) => file.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();

/**
 * The Dynamic Shots of one card: a character, a persona, or a narrative card
 * of any type. Each shot is a picture with keywords that fire it in the Visual
 * Novel view, a cooldown, and a focus point chosen by dragging the preview.
 * Every change saves at once.
 *
 * With `form`, the shots of one of a character's Forms: while the character is
 * in that Form only these fire, and with none no shots fire (the default
 * form's aren't inherited). "Import from another form" copies chosen shots
 * from the default form or another Form.
 */
export function ShotsView({ id, kind, form, backToChat = false }: { id: string; kind: ShotOwnerKind; form?: string; backToChat?: boolean }) {
  // Each selector returns a stored object as is, so the page only re-renders when that card changes.
  const ownCharacter = useStore((s) => (kind === "character" ? s.characters.find((x) => x.id === id) : undefined));
  const ownPersona = useStore((s) => (kind === "persona" ? s.personas.find((x) => x.id === id) : undefined));
  const ownCard = useStore((s) => (kind === "card" ? s.cards.find((x) => x.id === id) : undefined));
  const ownForm = form ? ownCharacter?.forms?.find((f) => f.id === form) : undefined;
  const owner =
    (form ? ownForm && ownCharacter && { name: `${ownCharacter.name}, ${ownForm.name.trim() || "Form"}`, shots: ownForm.shots ?? [] } : undefined) ??
    (!form && ownCharacter && { name: ownCharacter.name, shots: ownCharacter.shots ?? [] }) ??
    (ownPersona && { name: ownPersona.name, shots: ownPersona.shots ?? [] }) ??
    (ownCard && { name: ownCard.title, shots: ownCard.shots ?? [] });
  const shape = useStore((s) => s.shotShape);
  const { setView, setNotice, setError } = useStore.getState();
  const [keywordDrafts, setKeywordDrafts] = useState<Record<string, string>>({});
  const [cooldownDrafts, setCooldownDrafts] = useState<Record<string, string>>({});
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trial, setTrial] = useState("");
  const [importing, setImporting] = useState(false);
  const addInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceId = useRef("");

  const back = () => setView(backToChat ? { name: "chat" } : kind === "character" ? { name: "character", id } : { name: "cards", id });

  if (!owner) {
    return (
      <section className="page">
        <div className="page-body narrow">
          <p className="muted">This card no longer exists.</p>
          <button onClick={() => setView({ name: "cards" })}>Back to cards</button>
        </div>
      </section>
    );
  }
  const shots = owner.shots;
  // The other forms of a character with Forms, to import shots from.
  const importSources: ImportSource[] =
    ownCharacter && namedForms(ownCharacter).length
      ? [
          ...(form ? [{ id: "", label: "Default form", shots: ownCharacter.shots ?? [] }] : []),
          ...namedForms(ownCharacter)
            .filter((f) => f.id !== form)
            .map((f) => ({ id: f.id, label: f.name.trim(), shots: f.shots ?? [] })),
        ].map((x) => ({ id: x.id, label: x.label, items: x.shots.map((s) => ({ key: s.id, label: s.name || s.keywords[0] || "Untitled", image: s.image, note: s.keywords.join(", ") })) }))
      : [];
  const importFrom = async (sourceId: string, keys: string[]) => {
    const c = useStore.getState().characters.find((x) => x.id === id);
    const pool = (sourceId ? c?.forms?.find((f) => f.id === sourceId)?.shots : c?.shots) ?? [];
    const r = importShots(shots, pool.filter((s) => keys.includes(s.id)), newId);
    if (r.added) await persist(r.next);
    setNotice(importNotice(r, "shot"));
  };

  /** Saves the card's shots, reading it fresh so nothing saved meanwhile is written back over. */
  const persist = async (next: DynamicShot[]) => {
    const st = useStore.getState();
    if (kind === "character" && form) {
      const c = st.characters.find((x) => x.id === id);
      if (c) await st.saveCharacter({ ...c, forms: (c.forms ?? []).map((f) => (f.id === form ? { ...f, shots: next.length ? next : undefined } : f)) });
    } else if (kind === "character") {
      const c = st.characters.find((x) => x.id === id);
      if (c) await st.saveCharacter({ ...c, shots: next });
    } else if (kind === "persona") {
      const p = st.personas.find((x) => x.id === id);
      if (p) await st.savePersona({ ...p, shots: next });
    } else {
      const c = st.cards.find((x) => x.id === id);
      if (c) await st.saveCard({ ...c, shots: next });
    }
  };
  const change = (shotId: string, patch: Partial<DynamicShot>) => void persist(shots.map((s) => (s.id === shotId ? { ...s, ...patch } : s)));

  const addFiles = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(f.name));
    if (!images.length) return;
    setBusy(true);
    const added: DynamicShot[] = [];
    const problems: string[] = [];
    for (const file of images) {
      if (shots.length + added.length >= MAX_SHOTS) {
        problems.push(`A card can hold up to ${MAX_SHOTS} shots.`);
        break;
      }
      try {
        const name = nameFromFile(file.name);
        added.push({ id: newId(), name, image: await imageFromFile(file, SPRITE_SIDE), keywords: name ? [name] : [] });
      } catch (e) {
        problems.push(e instanceof Error ? e.message : String(e));
      }
    }
    setBusy(false);
    if (added.length) {
      await persist([...shots, ...added]);
      setNotice(`Added ${added.length} shot${added.length === 1 ? "" : "s"}. Check each one's keywords.`);
    }
    if (problems.length) setError(problems.join(" "));
  };

  const replace = async (file: File | undefined) => {
    if (!file) return;
    try {
      change(replaceId.current, { image: await imageFromFile(file, SPRITE_SIDE), focus: undefined });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void addFiles(Array.from(e.dataTransfer.files));
  };

  // Which shot the trial line would fire (cooldowns aside): the keyword mentioned first.
  const trialHit = trial.trim()
    ? shots
        .map((s) => ({ s, at: keywordAt(trial, s.keywords) }))
        .filter((x) => x.at >= 0)
        .sort((a, b) => a.at - b.at)[0]?.s
    : undefined;

  return (
    <section
      className={`page shots-page ${dragging ? "dragging" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <header className="page-header">
        <button className="ghost" onClick={back}>
          ← {backToChat ? "Back to the story" : form ? (ownCharacter?.name ?? owner.name) : owner.name}
        </button>
        <div className="actions">
          {importSources.length > 0 && (
            <button onClick={() => setImporting(true)} disabled={shots.length >= MAX_SHOTS}>
              Import from another form
            </button>
          )}
          <button className="primary" onClick={() => addInput.current?.click()} disabled={busy || shots.length >= MAX_SHOTS}>
            {busy ? "Adding…" : "Add shots"}
          </button>
        </div>
      </header>
      <input
        ref={addInput}
        type="file"
        multiple
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          void addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <input
        ref={replaceInput}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          void replace(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {importing && (
        <FormImportDialog title={`Import shots into ${form ? (ownForm?.name.trim() || "this form") : "the default form"}`} sources={importSources} onImport={importFrom} onClose={() => setImporting(false)} />
      )}

      <div className="page-body">
        <h1 className="expressions-title">{owner.name}: Dynamic Shots</h1>
        <p className="muted expressions-intro">
          A Dynamic Shot is a special pose or close-up that cuts in over the scene for a moment in the Visual Novel view, cut as {SHAPE_WORD[shape]} (change the shape
          in Settings &gt; Appearance) while the scene behind is darkened a little. It fires when one of its keywords comes up in a reply or in the line you wrote just
          before it, then rests for its cooldown, and fades away when you send your next prompt or press Continue. Drag a preview to choose which part of the picture the
          slice shows. Dynamic Shots don't show in the Chat view.
        </p>
        {ownForm && ownCharacter && (
          <p className="muted expressions-intro">
            {shots.length
              ? `While ${ownCharacter.name} is in this form, only these shots fire. ${ownCharacter.name}'s other shots wait until they're back in a form that uses them.`
              : `While ${ownCharacter.name} is in this form, only its own shots fire, and it has none yet, so no shots fire. Add pictures here, or use Import from another form to copy some of ${ownCharacter.name}'s default shots${ownCharacter.shots?.length ? ` (${ownCharacter.shots.length})` : ""} or another form's.`}
          </p>
        )}
        {!form && ownCharacter && namedForms(ownCharacter).length > 0 && (
          <p className="muted expressions-intro">
            These are the default form's shots, and they fire only in the default form. Each Form has its own shots (open them from the form, under Forms), and a
            Form with none fires none. Import from another form copies shots between them.
          </p>
        )}

        <button className={`expressions-drop ${dragging ? "over" : ""}`} onClick={() => addInput.current?.click()} disabled={busy}>
          <strong>Drop images here</strong>
          <span>
            or click to choose files. Each file's name becomes the shot's name and first keyword: <code>draws her sword.png</code> → <code>draws her sword</code>.
          </span>
        </button>

        {shots.length > 0 && (
          <label className="stack shots-try">
            Try a line <span className="muted small">(which shot it would fire, cooldowns aside)</span>
            <input value={trial} onChange={(e) => setTrial(e.target.value)} placeholder="She draws her sword and steps forward." />
            {trial.trim() && <span className={`small ${trialHit ? "" : "muted"}`}>{trialHit ? `Fires “${trialHit.name || "Untitled"}”.` : "No shot fires."}</span>}
          </label>
        )}

        {shots.length === 0 ? (
          <p className="muted">No Dynamic Shots yet.</p>
        ) : (
          <ul className="shots-list">
            {shots.map((s) => {
              const kw = keywordDrafts[s.id] ?? s.keywords.join(", ");
              const cd = cooldownDrafts[s.id] ?? String(cooldownOf(s));
              return (
                <li key={s.id} className={`shot-item ${trialHit?.id === s.id ? "hit" : ""}`}>
                  <ShotFocusPreview shot={s} shape={shape} onFocus={(focus) => change(s.id, { focus })} />
                  <div className="shot-fields">
                    <label className="stack">
                      Name
                      <input defaultValue={s.name} key={`n:${s.name}`} onBlur={(e) => e.target.value.trim() !== s.name && change(s.id, { name: e.target.value.trim() })} placeholder="Sword drawn" />
                    </label>
                    <label className="stack">
                      Keywords <span className="muted small">(comma separated, whole words, any case)</span>
                      <input
                        value={kw}
                        onChange={(e) => setKeywordDrafts((d) => ({ ...d, [s.id]: e.target.value }))}
                        onBlur={() => {
                          setKeywordDrafts(({ [s.id]: _, ...rest }) => rest);
                          const next = cleanKeywords(kw.split(","));
                          if (next.join("\n") !== s.keywords.join("\n")) change(s.id, { keywords: next });
                        }}
                        placeholder="draws her sword, unsheathes"
                        className={s.keywords.length ? "" : "warn"}
                      />
                      {!s.keywords.length && <span className="small warn-text">No keywords yet, so it never fires.</span>}
                    </label>
                    <label className="stack shot-cooldown">
                      Cooldown
                      <span className="row">
                        <input
                          type="number"
                          min={0}
                          max={MAX_COOLDOWN}
                          value={cd}
                          onChange={(e) => setCooldownDrafts((d) => ({ ...d, [s.id]: e.target.value }))}
                          onBlur={() => {
                            setCooldownDrafts(({ [s.id]: _, ...rest }) => rest);
                            const n = cooldownOf({ cooldown: cd === "" ? DEFAULT_COOLDOWN : Number(cd) });
                            if (n !== cooldownOf(s)) change(s.id, { cooldown: n === DEFAULT_COOLDOWN ? undefined : n });
                          }}
                          aria-label="Cooldown in turns"
                        />
                        <span className="muted small">turns before it can fire again (default {DEFAULT_COOLDOWN})</span>
                      </span>
                    </label>
                    <div className="row">
                      <button
                        className="small-btn"
                        onClick={() => {
                          replaceId.current = s.id;
                          replaceInput.current?.click();
                        }}
                      >
                        Replace picture
                      </button>
                      {s.focus && (
                        <button className="small-btn" onClick={() => change(s.id, { focus: undefined })}>
                          Centre
                        </button>
                      )}
                      <button className="small-btn danger" onClick={() => void persist(shots.filter((x) => x.id !== s.id))}>
                        Remove
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/** The Dynamic Shots row in a card's editor: a strip of the shots and a button that opens their page. */
export function ShotsField({ shots, onOpen }: { shots: DynamicShot[] | undefined; onOpen: () => void }) {
  const list = shots ?? [];
  return (
    <div className="field expressions-summary">
      <div className="field-head">
        <span>Dynamic Shots</span>
        <button className="small-btn" onClick={onOpen}>
          {list.length ? "Edit shots" : "Add shots"}
        </button>
      </div>
      {list.length ? (
        <div className="expressions-strip">
          {list.slice(0, 12).map((s) => (
            <span key={s.id} className="expressions-chip" title={s.keywords.join(", ") || "No keywords yet"}>
              <img src={s.image} alt="" />
              <code>{s.name || s.keywords[0] || "shot"}</code>
            </span>
          ))}
          {list.length > 12 && <span className="muted small">+{list.length - 12} more</span>}
        </div>
      ) : (
        <p className="field-note">Special poses or close-ups that cut in over the Visual Novel stage for a moment when one of their keywords comes up.</p>
      )}
    </div>
  );
}
