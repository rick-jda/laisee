import { useRef, useState, type DragEvent } from "react";
import type { Expression } from "../../core/cards/types";
import { cleanAlso, EXPRESSION_NAME_LIMIT, expressionKeyword, findExpression, MAX_EXPRESSIONS } from "../../core/expressions";
import { findVariant } from "../../core/locationImages";
import { findSprite } from "../../core/sprites";
import { addImageFiles, imageFromFile, PLACE_SIDE, portraitFromFile, SPRITE_SIDE } from "../expressionFiles";
import { useStore } from "../store";
import { PictureMaker, type PictureTarget } from "./PictureMaker";

/**
 * One screen for all of a character's (or persona's) expressions: drop or pick
 * images (or a zip of them), set each one's keyword, replace or remove images,
 * and try a mood to see which expression it would show. Every change saves at once.
 *
 * A location card's pictures use the same screen: a main image and variants
 * for landmarks, picked by words in the story rather than by mood (see
 * core/locationImages).
 *
 * Sprites (full-body pictures for the Visual Novel view) use it too, on their
 * own page: a main sprite and variants picked by the same moods as
 * expressions (see core/sprites).
 */
export function ExpressionsView({ id, persona = false, location = false, sprites = false }: { id: string; persona?: boolean; location?: boolean; sprites?: boolean }) {
  const ownCharacter = useStore((s) => (persona || location ? undefined : s.characters.find((c) => c.id === id)));
  const ownPersona = useStore((s) => (persona ? s.personas.find((p) => p.id === id) : undefined));
  const ownCard = useStore((s) => (location ? s.cards.find((c) => c.id === id) : undefined));
  // A persona or a location works like a character here: a name, a main picture and keyword pictures.
  const owner =
    ownCharacter ??
    (ownPersona && { id: ownPersona.id, name: ownPersona.name, avatar: ownPersona.avatar ?? "", expressions: ownPersona.expressions ?? [], sprite: ownPersona.sprite, sprites: ownPersona.sprites }) ??
    (ownCard && { id: ownCard.id, name: ownCard.title, avatar: ownCard.avatar ?? "", expressions: ownCard.expressions ?? [] });
  // On the Sprites page the main picture is the main sprite and the list is the sprite variants.
  const character = owner && (sprites ? { id: owner.id, name: owner.name, avatar: owner.sprite ?? "", expressions: owner.sprites ?? [] } : owner);
  const { saveCharacter, savePersona, saveCard, setView, setNotice, setError } = useStore.getState();
  const back = () => setView(persona || location ? { name: "cards", id } : { name: "character", id });
  // Location pictures are scenery shown wide in the Scene pane, so they're kept larger than portraits.
  const side = location ? PLACE_SIDE : sprites ? SPRITE_SIDE : undefined;
  const itemWord = location ? "variant" : sprites ? "sprite" : "expression";
  const mainTitle = location ? "Main image" : sprites ? "Main sprite" : "Main portrait";
  const mainLabel = mainTitle.toLowerCase();
  const [list, setList] = useState<Expression[]>(() => character?.expressions ?? []);
  // Keywords as typed, until the field loses focus and the engine tidies them.
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  // "Also matches" words as typed, comma-separated, until the field loses focus.
  const [alsoDrafts, setAlsoDrafts] = useState<Record<number, string>>({});
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trial, setTrial] = useState(location ? "We climb up to the Great Tree." : "Angry and miserable");
  const addInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceAt = useRef<number>(-1);
  const portraitInput = useRef<HTMLInputElement>(null);
  const [portraitOver, setPortraitOver] = useState(false);
  const [redraw, setRedraw] = useState<{ target: PictureTarget; n: number } | null>(null);

  if (!character) {
    return (
      <section className="page">
        <div className="page-body narrow">
          <p className="muted">This {location ? "location" : persona ? "persona" : "character"} no longer exists.</p>
          <button onClick={() => setView(persona || location ? { name: "cards" } : { name: "characters" })}>{persona || location ? "Back to cards" : "Back to characters"}</button>
        </div>
      </section>
    );
  }

  const persist = async (next: Expression[]) => {
    const tidy = next
      .map((e) => {
        const name = expressionKeyword(e.name);
        const also = cleanAlso(e.also ?? [], name);
        return also.length ? { name, image: e.image, also } : { name, image: e.image };
      })
      .filter((e) => e.image);
    setList(tidy);
    setDrafts({});
    setAlsoDrafts({});
    if (sprites) {
      if (ownPersona) await savePersona({ ...ownPersona, sprites: tidy });
      else if (ownCharacter) await saveCharacter({ ...ownCharacter, sprites: tidy });
    } else if (ownPersona) await savePersona({ ...ownPersona, expressions: tidy });
    else if (ownCard) await saveCard({ ...ownCard, expressions: tidy.length ? tidy : undefined });
    else if (ownCharacter) await saveCharacter({ ...ownCharacter, expressions: tidy });
  };

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try {
      const r = await addImageFiles(list, files, character.name, side);
      if (r.added || r.replaced.length) {
        await persist(r.next);
        const parts = [r.added ? `Added ${r.added} ${itemWord}${r.added === 1 ? "" : "s"}` : "", r.replaced.length ? `replaced ${r.replaced.join(", ")}` : ""].filter(Boolean);
        setNotice(`${parts.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()));
      }
      if (r.problems.length) setError(r.problems.join(" "));
    } catch (err) {
      setError(`Couldn't add those files: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const replaceImage = async (index: number, file: File | undefined) => {
    if (!file || !list[index]) return;
    try {
      const image = await imageFromFile(file, side);
      await persist(list.map((e, i) => (i === index ? { ...e, image } : e)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  /** Sets (or with no image, clears) the main portrait, saved at once like the expressions. */
  const setPortrait = async (avatar: string) => {
    if (sprites) {
      if (ownPersona) await savePersona({ ...ownPersona, sprite: avatar });
      else if (ownCharacter) await saveCharacter({ ...ownCharacter, sprite: avatar });
      return;
    }
    if (ownPersona) await savePersona({ ...ownPersona, avatar });
    else if (ownCard) await saveCard({ ...ownCard, avatar: avatar || undefined });
    else if (ownCharacter) await saveCharacter({ ...ownCharacter, avatar });
  };

  const replacePortrait = async (file: File | undefined) => {
    if (!file) return;
    try {
      await setPortrait(location || sprites ? await imageFromFile(file, side) : await portraitFromFile(file));
      setNotice(`${mainTitle} changed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  /** Adds a drawn picture under its keyword, or replaces the picture already there. */
  const keepExpression = async (name: string, image: string) => {
    const small = await imageFromFile(dataUrlToFile(image, `${name}.png`), side);
    const at = list.findIndex((e) => expressionKeyword(e.name) === name);
    if (at < 0 && list.length >= MAX_EXPRESSIONS)
      throw new Error(`A ${location ? "location" : persona ? "persona" : "character"} can have up to ${MAX_EXPRESSIONS} ${itemWord}s.`);
    await persist(at >= 0 ? list.map((e, i) => (i === at ? { ...e, image: small } : e)) : [...list, { name, image: small }]);
    setNotice(at >= 0 ? `Replaced ${name}.` : `Added ${name}.`);
  };

  const keywordAt = (i: number) => drafts[i] ?? list[i]!.name;
  const commitKeyword = (i: number) => {
    if (drafts[i] === undefined) return;
    void persist(list.map((e, j) => (j === i ? { ...e, name: drafts[i]! } : e)));
  };

  const alsoAt = (i: number) => alsoDrafts[i] ?? (list[i]!.also ?? []).join(", ");
  const commitAlso = (i: number) => {
    if (alsoDrafts[i] === undefined) return;
    void persist(list.map((e, j) => (j === i ? { ...e, also: cleanAlso(alsoDrafts[i]!) } : e)));
  };

  const counts = new Map<string, number>();
  list.forEach((_, i) => {
    const k = expressionKeyword(keywordAt(i));
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  });

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void addFiles(Array.from(e.dataTransfer.files));
  };

  const hit = !trial.trim()
    ? null
    : location
      ? findVariant({ id: character.id, expressions: list }, trial)
      : sprites
        ? findSprite({ id: character.id, sprites: list, expressions: owner?.expressions ?? [] }, trial)
        : findExpression({ ...character, expressions: list }, trial);

  return (
    <section
      className={`page expressions-page ${location ? "location" : ""} ${sprites ? "sprites" : ""} ${dragging ? "dragging" : ""}`}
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
          ← {character.name}
        </button>
        <div className="actions">
          <button className="primary" onClick={() => addInput.current?.click()} disabled={busy || list.length >= MAX_EXPRESSIONS}>
            {busy ? "Adding…" : "Add images"}
          </button>
        </div>
      </header>
      <input
        ref={addInput}
        type="file"
        multiple
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif,.zip,application/zip"
        onChange={(e) => {
          void addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <input
        ref={portraitInput}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          void replacePortrait(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={replaceInput}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          void replaceImage(replaceAt.current, e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      <div className="page-body">
        <h1 className="expressions-title">{location ? `Pictures of ${character.name}` : sprites ? `${character.name}'s sprites` : `${character.name}'s expressions`}</h1>
        <p className="muted expressions-intro">
          {sprites ? (
            <>
              Sprites are full-body pictures of {character.name} that stand on the stage in the Visual Novel view (switch to it in the Scene pane). Pictures with a
              see-through background look best. Each variant has a keyword, picked by the same mood as {persona ? "your" : "the"} expressions: give a sprite the same
              keyword as an expression, such as <code>angry</code>, and the two always match.
            </>
          ) : location ? (
            <>
              The main image shows in the Scene pane while {character.name} is the current location. Add variants for landmarks or other views of it: each has a
              keyword, and when someone in the story mentions it there, that variant shows instead. Keywords are always lower case with words joined, so "Great
              Tree" becomes <code>greattree</code>.
            </>
          ) : persona ? (
            <>Each picture has a keyword. When your mood, or an action you write, contains that word, the picture shows beside your message as {character.name}.</>
          ) : (
            <>
              Each picture has a keyword. When a mood contains that word, the picture shows beside {character.name}'s reply, in the chat header and in the
              Thoughts strip.
            </>
          )}
          {!location && (
            <>
              {" "}
              Keywords are always lower case with words joined, so "Very Angry" becomes <code>veryangry</code>.
            </>
          )}
        </p>

        <PictureMaker
          id={character.id}
          name={character.name}
          description={ownCharacter?.description ?? ownPersona?.description ?? ownCard?.content ?? ""}
          personality={ownCharacter?.personality}
          avatar={character.avatar}
          request={redraw}
          subject={location ? "place" : sprites ? "sprite" : "character"}
          onKeepMain={async (image) => {
            await setPortrait(location || sprites ? await imageFromFile(dataUrlToFile(image, "main.png"), side) : image);
            setNotice(`${mainTitle} changed.`);
          }}
          onKeepExpression={keepExpression}
        />

        <button className={`expressions-drop ${dragging ? "over" : ""}`} onClick={() => addInput.current?.click()} disabled={busy}>
          <strong>Drop images or a zip here</strong>
          <span>
            or click to choose files. Each file's name becomes its keyword: {location ? <><code>great tree.png</code> → <code>greattree</code></> : <><code>angry.png</code> → <code>angry</code></>}. A file with an existing keyword replaces that picture.
          </span>
        </button>

        <ul className="expressions-list">
          <li
            className={`expression-card main ${portraitOver ? "over" : ""}`}
            onDragOver={(ev) => {
              ev.preventDefault();
              if (!portraitOver) setPortraitOver(true);
            }}
            onDragLeave={(ev) => {
              if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setPortraitOver(false);
            }}
            onDrop={(ev) => {
              // One image dropped here becomes the main portrait; anything else goes to the page.
              setPortraitOver(false);
              const files = Array.from(ev.dataTransfer.files);
              if (files.length !== 1 || /\.zip$/i.test(files[0]!.name)) return;
              ev.preventDefault();
              ev.stopPropagation();
              setDragging(false);
              void replacePortrait(files[0]);
            }}
          >
            <button
              className="expression-img"
              title={`${character.avatar ? "Replace" : "Choose"} the ${mainLabel} (or drop an image on it)`}
              onClick={() => portraitInput.current?.click()}
            >
              {character.avatar ? <img src={character.avatar} alt={mainTitle} /> : <span className="expression-empty">+ Add {location ? "image" : sprites ? "sprite" : "portrait"}</span>}
            </button>
            <div className="expression-info">
              <strong>{mainTitle}</strong>
              <span className="field-note">
                {location ? "Shows when the scene arrives here and no variant is in view." : "Shows when no keyword matches."} Click the picture or drop an image on it to
                change it.
              </span>
              {character.avatar ? (
                <button className="ghost small-btn remove" onClick={() => void setPortrait("")} aria-label={`Remove the ${mainLabel}`}>
                  Remove
                </button>
              ) : null}
            </div>
          </li>
          {list.map((e, i) => {
            const typed = keywordAt(i);
            const key = expressionKeyword(typed);
            const problem = !key ? "Needs a keyword" : (counts.get(key) ?? 0) > 1 ? "Used twice: the first one wins" : "";
            return (
              <li
                key={i}
                className="expression-card"
                onDragOver={(ev) => ev.preventDefault()}
                onDrop={(ev) => {
                  // One image dropped on a card replaces its picture; anything else goes to the page.
                  const files = Array.from(ev.dataTransfer.files);
                  if (files.length !== 1 || /\.zip$/i.test(files[0]!.name)) return;
                  ev.preventDefault();
                  ev.stopPropagation();
                  setDragging(false);
                  void replaceImage(i, files[0]);
                }}
              >
                <div className="expression-main">
                  <button
                    className="expression-img"
                    title="Replace this picture (or drop an image on it)"
                    onClick={() => {
                      replaceAt.current = i;
                      replaceInput.current?.click();
                    }}
                  >
                    <img src={e.image} alt={key || itemWord} />
                  </button>
                  <div className="expression-info">
                    <label className="stack">
                      <span className="small muted">Keyword</span>
                      <input
                        value={typed}
                        maxLength={EXPRESSION_NAME_LIMIT * 2}
                        placeholder={location ? "greattree" : "angry"}
                        className={problem ? "invalid" : ""}
                        onChange={(ev) => setDrafts({ ...drafts, [i]: ev.target.value })}
                        onBlur={() => commitKeyword(i)}
                        onKeyDown={(ev) => {
                          if (ev.key === "Enter") (ev.target as HTMLInputElement).blur();
                        }}
                      />
                    </label>
                    {problem ? (
                      <span className="field-note warn">{problem}</span>
                    ) : (
                      <span className="field-note">
                        {typed !== key ? (
                          <>
                            Saved as <code>{key}</code>.{" "}
                          </>
                        ) : null}
                        File name <code>{key}.{extOf(e.image)}</code>
                      </span>
                    )}
                    <span className="expression-buttons">
                      <button
                        className="ghost small-btn"
                        disabled={!key}
                        title={`Draw this ${itemWord} again with Draw Things`}
                        onClick={() => setRedraw({ target: { kind: "expression", name: key }, n: (redraw?.n ?? 0) + 1 })}
                      >
                        Redraw
                      </button>
                      <button className="ghost small-btn remove" onClick={() => void persist(list.filter((_, j) => j !== i))} aria-label={`Remove ${key || itemWord}`}>
                        Remove
                      </button>
                    </span>
                  </div>
                </div>
                <label className="stack expression-also">
                  <span className="small muted">Also matches</span>
                  <input
                    value={alsoAt(i)}
                    placeholder={location ? "other names, e.g. old oak" : (ALSO_EXAMPLES[key] ?? "other words, comma separated")}
                    onChange={(ev) => setAlsoDrafts({ ...alsoDrafts, [i]: ev.target.value })}
                    onBlur={() => commitAlso(i)}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter") (ev.target as HTMLInputElement).blur();
                    }}
                    aria-label={`Other words that show ${key || `this ${itemWord}`}`}
                  />
                </label>
              </li>
            );
          })}
        </ul>
        {list.length === 0 && (
          <p className="muted">
            {location
              ? `No variants yet. ${character.name} always shows the main image.`
              : sprites
                ? `No sprite variants yet. ${character.name} always shows the main sprite.`
                : `No expressions yet. ${character.name} always shows the main portrait.`}
          </p>
        )}

        <div className="expressions-help">
          <h2>How a picture is chosen</h2>
          {sprites ? (
            <ol>
              <li>
                The same mood that picks {persona ? "your" : `${character.name}'s`} portrait: {persona ? "the mood you set in the chat header, then an action between asterisks" : "the mood you set or type in the chat header, then the expression the model names with each reply"}.
                A sprite whose keyword or "also matches" word is in that mood wins.
              </li>
              <li>Otherwise, the sprite with the same keyword as the expression that mood shows, so an expression's "also matches" words work for its sprite too.</li>
              <li>Otherwise, a close word ("amused" shows <code>happy</code>), then the main sprite.</li>
            </ol>
          ) : location ? (
            <>
              <ol>
                <li>
                  A variant whose keyword or "also matches" word has been mentioned since the scene arrived at {character.name}, in your messages or the
                  replies. The latest mention wins.
                </li>
                <li>Otherwise, the picture you picked under the image in the Scene pane.</li>
                <li>Otherwise, the main image.</li>
              </ol>
              <p className="muted small">
                A variant stays until another one is mentioned, you pick a different picture, or the scene moves somewhere else. Coming back to{" "}
                {character.name} later starts on the main image again. Mentions while the scene is somewhere else don't count.
              </p>
              <p className="muted small">
                Words only join within a phrase, so "the Great Tree" shows <code>greattree</code> but "It was great. Tree after tree." doesn't. Within one
                message the last place mentioned wins: "We left the river for the Great Tree" shows <code>greattree</code>.
              </p>
            </>
          ) : persona ? (
            <ol>
              <li>
                On your latest message: the mood you set for {character.name} in the chat header (Mood, then pick {character.name}), if one of its words is a
                keyword or an "also matches" word.
              </li>
              <li>
                Otherwise, a keyword in the actions you write with asterisks: <code>*grins*</code> shows <code>grins</code>. One asterisk before or after
                works too (<code>*very angry</code> or <code>very angry*</code>), up to the nearest comma or full stop. Words with no asterisk don't count,
                so "I'm not angry" doesn't show <code>angry</code>.
              </li>
              <li>Otherwise, the main portrait.</li>
            </ol>
          ) : (
            <ol>
              <li>The mood you set or type for {character.name} in the chat header, if one of its words is a keyword or an "also matches" word.</li>
              <li>
                Otherwise, the expression the model names at the start of each reply. It is told the keywords above, and to answer <code>none</code> when none
                of them is close.
              </li>
              <li>Otherwise, the main portrait.</li>
            </ol>
          )}
          {!location && (
          <>
          <p className="muted small">
            Words are read left to right and the first keyword found wins, so "Angry and miserable" shows <code>angry</code> even when <code>miserable</code> exists too. Words only join within a phrase, so "Calm. Very, angry" shows <code>angry</code>, not <code>veryangry</code>.
          </p>
          <p className="muted small">
            When nothing matches, a close word is tried: "amused" shows <code>happy</code>, and "slightly amused" shows <code>slightlyhappy</code> if you have
            it. Only words of the same kind count, so "angry" never shows <code>happy</code>; with no close picture, the main portrait shows. Add your own
            words under any picture in "Also matches".
          </p>
          </>
          )}
          <label className="stack expressions-try">
            <span>{location ? "Try a line from the story" : "Try a mood"}</span>
            <input value={trial} onChange={(e) => setTrial(e.target.value)} placeholder={location ? "We climb up to the Great Tree." : "Angry and miserable"} />
          </label>
          <div className="expressions-try-result">
            {hit ? (
              <>
                <img src={hit.image} alt="" />
                <span>
                  Shows <code>{hit.name}</code>
                </span>
              </>
            ) : (
              <span className="muted">
                {location
                  ? trial.trim()
                    ? "No keyword in that line, so the picture already showing stays."
                    : "Type a line to see which picture it picks."
                  : trial.trim()
                    ? `No keyword in that mood, so the ${mainLabel} shows.`
                    : "Type a mood to see which picture it picks."}
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Hints for the "Also matches" field of common keywords. */
const ALSO_EXAMPLES: Record<string, string> = {
  happy: "amused, glad, cheerful",
  sad: "gloomy, tearful",
  angry: "furious, annoyed",
  smug: "smirking, cocky",
  surprised: "shocked, startled",
  scared: "afraid, nervous",
};

/** A data: URL as a file, so drawn pictures go through the same shrinking as dropped ones. */
function dataUrlToFile(dataUrl: string, name: string): File {
  const [head, b64 = ""] = dataUrl.split(",", 2);
  const type = /^data:([^;,]+)/.exec(head ?? "")?.[1] ?? "image/png";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type });
}

function extOf(dataUrl: string): string {
  const t = /^data:image\/([a-z0-9.+-]+)/i.exec(dataUrl)?.[1]?.toLowerCase() ?? "png";
  return t === "jpeg" ? "jpg" : t.replace(/\+.*$/, "");
}
