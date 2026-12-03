import { useEffect, useRef, useState } from "react";
import { expressionKeyword } from "../../core/expressions";
import { LOOK_LIMIT, PLACE_NEGATIVE, PLACE_VARIANT_STRENGTH, SPRITE_NEGATIVE, VARIANT_STRENGTH, placePrompt, portraitPrompt, randomSeed, spritePrompt, type ImageLook } from "../../core/imageGen";
import { useStore } from "../store";

/** What a picture is for: the main portrait, or the expression with this keyword. */
export type PictureTarget = { kind: "main" } | { kind: "expression"; name: string };

/** A picture Draw Things made, waiting for the player to keep or discard it. */
interface Draft {
  target: PictureTarget;
  image: string;
  seed: number;
}

export interface PictureMakerProps {
  /** Character or persona id; their look is kept under it. */
  id: string;
  name: string;
  /** Card text the look is filled in from. */
  description: string;
  personality?: string;
  /** The current main portrait, which expressions start from. */
  avatar: string;
  /** A picture the player asked for from elsewhere on the page (an expression's Redraw button). */
  request: { target: PictureTarget; n: number } | null;
  onKeepMain(image: string): Promise<void>;
  onKeepExpression(name: string, image: string): Promise<void>;
  /** A character or persona (the default), or a place: a location card's main image and variants. */
  subject?: "character" | "place" | "sprite";
}

/**
 * The "Make pictures" panel of the Expressions screen: the character's look,
 * Draw buttons, and a preview to keep or try again. Every picture of one
 * character uses the same style, look and seed, and expressions start from the
 * main portrait, so the set looks like one person.
 */
export function PictureMaker(p: PictureMakerProps) {
  const place = p.subject === "place";
  const sprite = p.subject === "sprite";
  const { getLook, saveLook, describeLook, drawPicture, stopPicture, setView, setError } = useStore.getState();
  const style = useStore((s) => s.imageStyle);
  const serverUrl = useStore((s) => s.imageServerUrl);
  const [look, setLook] = useState<ImageLook | null>(null);
  const [prompt, setPrompt] = useState("");
  const [filling, setFilling] = useState(false);
  const [drawing, setDrawing] = useState<PictureTarget | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [newName, setNewName] = useState("");
  const [fromMain, setFromMain] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    void getLook(p.id).then((l) => {
      if (!live) return;
      setLook(l);
      setPrompt(l.prompt);
    });
    return () => {
      live = false;
      stopPicture();
    };
  }, [p.id]);

  useEffect(() => {
    if (!p.request) return;
    // Asked for from an expression further down: bring the panel, with its preview, into view.
    panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    // A redraw wants a different picture, so it takes a new seed; the main portrait still keeps it alike.
    void draw(p.request.target, randomSeed());
  }, [p.request?.n]);

  const commitPrompt = async (text = prompt): Promise<ImageLook | null> => {
    if (!look) return null;
    const next = { ...look, prompt: text.slice(0, LOOK_LIMIT) };
    setLook(next);
    if (next.prompt !== look.prompt) await saveLook(p.id, next);
    return next;
  };

  const fill = async () => {
    setFilling(true);
    try {
      const text = await describeLook({ name: p.name, description: p.description, personality: p.personality }, place ? "place" : "character");
      setPrompt(text);
      return await commitPrompt(text);
    } finally {
      setFilling(false);
    }
  };

  /** Draws a picture. A retry (seed given) uses a new seed; the first try uses the character's own. */
  async function draw(target: PictureTarget, seed?: number) {
    if (!look || drawing) return;
    setProblem(null);
    let current = (await commitPrompt()) ?? look;
    // A first picture with no look yet: read it from the card first.
    if (!current.prompt.trim() && p.description.trim()) current = (await fill()) ?? current;
    const useSeed = seed ?? current.seed;
    const expression = target.kind === "expression" ? target.name : undefined;
    const start = target.kind === "expression" && fromMain && p.avatar ? await asPng(p.avatar) : undefined;
    // A place's keyword has lost its spaces ("greattree"); the words typed for it are kept in its look.
    if (place && expression && expressionKeyword(newName) === expression && newName.trim() !== expression) {
      current = { ...current, words: { ...current.words, [expression]: newName.trim() } };
      setLook(current);
      await saveLook(p.id, current);
    }
    const variant = expression ? (current.words?.[expression] ?? expression) : undefined;
    setDrawing(target);
    try {
      const image = await drawPicture({
        prompt: place
          ? placePrompt({ style, look: current.prompt, name: p.name, variant })
          : sprite
            ? spritePrompt({ style, look: current.prompt, name: p.name, expression })
            : portraitPrompt({ style, look: current.prompt, name: p.name, expression }),
        negativePrompt: place ? PLACE_NEGATIVE : sprite ? SPRITE_NEGATIVE : undefined,
        seed: useSeed,
        initImage: start,
        strength: place ? PLACE_VARIANT_STRENGTH : VARIANT_STRENGTH,
      });
      if (image) setDraft({ target, image, seed: useSeed });
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setDrawing(null);
    }
  }

  const keep = async () => {
    if (!draft || !look) return;
    try {
      if (draft.target.kind === "main") {
        await p.onKeepMain(draft.image);
        // The seed of a kept main portrait becomes the character's, so later pictures follow it.
        if (draft.seed !== look.seed) {
          const next = { ...look, seed: draft.seed };
          setLook(next);
          await saveLook(p.id, next);
        }
      } else {
        await p.onKeepExpression(draft.target.name, draft.image);
        if (expressionKeyword(newName) === draft.target.name) setNewName("");
      }
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const newKey = expressionKeyword(newName);
  const label = (t: PictureTarget) => (t.kind === "main" ? (place ? "main image" : sprite ? "main sprite" : "main portrait") : t.name);
  const variantWord = place ? "variant" : sprite ? "sprite" : "expression";

  return (
    <div className="card picture-maker" ref={panel}>
      <div className="picture-maker-head">
        <h2>Make pictures</h2>
        <span className="muted small">
          With Draw Things at {serverUrl}.{" "}
          <button className="link" onClick={() => setView({ name: "settings" })}>
            Picture settings
          </button>
        </span>
      </div>
      <label className="stack">
        <span className="small muted">{place ? `How ${p.name} looks` : `${p.name}'s look`}</span>
        <textarea
          rows={2}
          value={prompt}
          maxLength={LOOK_LIMIT}
          disabled={!look || filling}
          placeholder={
            filling ? "Reading the card…" : place ? "ancient pine forest, mossy ground, mist between the trees, morning light" : "young woman, long silver hair, green eyes, black leather coat"
          }
          onChange={(e) => setPrompt(e.target.value)}
          onBlur={() => void commitPrompt()}
        />
      </label>
      <div className="picture-maker-row">
        <button onClick={() => void fill()} disabled={!look || filling || !p.description.trim()}>
          {filling ? "Reading the card…" : "Fill in from the card"}
        </button>
        <span className="muted small">
          Seed {look?.seed ?? "…"}{" "}
          <button
            className="link"
            disabled={!look}
            title={place ? "Gives this place a different look in new pictures" : "Gives this character a different face in new pictures"}
            onClick={() => {
              if (!look) return;
              const next = { ...look, seed: randomSeed() };
              setLook(next);
              void saveLook(p.id, next);
            }}
          >
            New seed
          </button>
        </span>
      </div>
      <div className="picture-maker-row">
        <button className="primary" onClick={() => void draw({ kind: "main" })} disabled={!look || !!drawing}>
          {p.avatar ? `Draw a new ${label({ kind: "main" })}` : `Draw the ${label({ kind: "main" })}`}
        </button>
        <span className="row">
          <input
            value={newName}
            placeholder={place ? "Great Tree" : "smiling"}
            aria-label={`Keyword for a new ${variantWord}`}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && newKey) void draw({ kind: "expression", name: newKey });
            }}
          />
          <button onClick={() => void draw({ kind: "expression", name: newKey })} disabled={!look || !!drawing || !newKey}>
            Draw {variantWord}
          </button>
        </span>
      </div>
      {p.avatar ? (
        <label className="check">
          <input type="checkbox" checked={fromMain} onChange={(e) => setFromMain(e.target.checked)} />
          {place
            ? "Start variants from the main image, so they look like the same place"
            : sprite
              ? "Start sprites from the main sprite, so they look like the same person"
              : "Start expressions from the main portrait, so they look like the same person"}
        </label>
      ) : (
        <p className="muted small">
          {place
            ? "Draw the main image first: variants start from it, so they look like the same place."
            : sprite
              ? "Draw the main sprite first: the other sprites start from it, so they look like the same person."
              : "Draw the main portrait first: expressions start from it, so they look like the same person."}
        </p>
      )}

      {drawing && (
        <p className="status busy">
          Drawing the {label(drawing)}… This can take a minute.{" "}
          <button className="link" onClick={() => stopPicture()}>
            Stop
          </button>
        </p>
      )}
      {problem && <p className="status err">{problem}</p>}
      {draft && (
        <div className="picture-draft">
          <img src={draft.image} alt={`New ${label(draft.target)}`} />
          <div className="stack">
            <strong>New {label(draft.target)}</strong>
            <span className="muted small">
              {draft.target.kind === "main"
                ? p.avatar
                  ? `Keep it to replace the ${label(draft.target)}.`
                  : `Keep it as the ${label(draft.target)}.`
                : "Keep it to add it, or replace the picture with this keyword."}
            </span>
            <div className="actions">
              <button className="primary" onClick={() => void keep()}>
                Keep
              </button>
              <button onClick={() => void draw(draft.target, randomSeed())} disabled={!!drawing}>
                Try again
              </button>
              <button className="ghost" onClick={() => setDraft(null)}>
                Discard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Any stored image as PNG, the starting-picture format every picture server reads. */
async function asPng(dataUrl: string): Promise<string> {
  if (dataUrl.startsWith("data:image/png")) return dataUrl;
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap.close();
    return canvas.toDataURL("image/png");
  } catch {
    return dataUrl;
  }
}
