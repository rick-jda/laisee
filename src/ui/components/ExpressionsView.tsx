import { useEffect, useRef, useState, type DragEvent } from "react";
import type { CharacterForm, CoreSprite, CoreSprites, Expression } from "../../core/cards/types";
import { CORE_POSE_INFO, CORE_POSES, formCore, isCorePose, parseCoreSprites, withPose, type CorePose } from "../../core/coreSprites";
import { cleanAlso, EXPRESSION_NAME_LIMIT, expressionKeyword, findExpression, MAX_EXPRESSIONS, NO_IMAGE, shownImage } from "../../core/expressions";
import { importNotice, importPictures } from "../../core/formImport";
import { formLooks, namedForms, standsAlone } from "../../core/forms";
import { findVariant } from "../../core/locationImages";
import { findSprite } from "../../core/sprites";
import { addImageFiles, imageFromFile, PLACE_SIDE, portraitFromFile, SPRITE_SIDE } from "../expressionFiles";
import { useStore } from "../store";
import { PictureMaker, type PictureTarget } from "./PictureMaker";
import { isNeutral, NO_LIGHTING, parseLighting, parseOwnLighting, type Lighting } from "../../core/lighting";
import { LightPreview, LightSliders } from "./LightingControls";
import { findFigure } from "../figureBox";
import { autoFrame, describeFrame, frameFor, parseFrame, parseOwnFrame, type SpriteFrame } from "../../core/framing";
import { SpriteFraming, type FrameCompare } from "./SpriteFraming";
import { FormImportDialog, type ImportSource } from "./FormImport";
import lacyUrl from "../../assets/test-images/lacy.png";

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
export function ExpressionsView({
  id,
  persona = false,
  location = false,
  sprites = false,
  npc = false,
  form: formId,
  focus,
  backToChat = false,
}: {
  id: string;
  persona?: boolean;
  location?: boolean;
  sprites?: boolean;
  /** An NPC card's sprites (sprites only). */
  npc?: boolean;
  form?: string;
  /** A variant's keyword to open at: its card is scrolled to and its lighting previewed. */
  focus?: string;
  /** Opened from the story: Back returns to it. */
  backToChat?: boolean;
}) {
  const ownCharacter = useStore((s) => (persona || location || npc ? undefined : s.characters.find((c) => c.id === id)));
  // One of the character's Forms: its own pictures, with the default card's behind any it doesn't have.
  const ownForm: CharacterForm | undefined = formId ? ownCharacter?.forms?.find((f) => f.id === formId) : undefined;
  const ownPersona = useStore((s) => (persona ? s.personas.find((p) => p.id === id) : undefined));
  const ownCard = useStore((s) => (location || npc ? s.cards.find((c) => c.id === id) : undefined));
  // A persona or a location works like a character here: a name, a main picture and keyword pictures.
  const owner =
    ownCharacter ??
    (ownPersona && { id: ownPersona.id, name: ownPersona.name, avatar: ownPersona.avatar ?? "", expressions: ownPersona.expressions ?? [], sprite: ownPersona.sprite, sprites: ownPersona.sprites, spriteFrame: ownPersona.spriteFrame, coreSprites: ownPersona.coreSprites }) ??
    (ownCard && { id: ownCard.id, name: ownCard.title, avatar: ownCard.avatar ?? "", expressions: ownCard.expressions ?? [], sprite: ownCard.sprite, sprites: ownCard.sprites, spriteFrame: ownCard.spriteFrame });
  // On the Sprites page the main picture is the main sprite and the list is the sprite variants.
  const base = owner && (sprites ? { id: owner.id, name: owner.name, avatar: owner.sprite ?? "", expressions: owner.sprites ?? [] } : owner);
  const character =
    formId && base
      ? ownForm && { id: base.id, name: `${base.name} (${ownForm.name.trim() || "Form"})`, avatar: (sprites ? ownForm.sprite : ownForm.avatar) ?? "", expressions: (sprites ? ownForm.sprites : ownForm.expressions) ?? [] }
      : base;
  const { saveCharacter, savePersona, saveCard, setView, setNotice, setError } = useStore.getState();
  const back = () => setView(backToChat ? { name: "chat" } : persona ? { name: "character", id } : npc || location ? { name: "cards", id } : { name: "character", id });
  /** Saves a change to the Form being edited. */
  const saveForm = async (patch: Partial<CharacterForm>) => {
    const fresh = useStore.getState().characters.find((c) => c.id === id);
    if (!fresh || !formId) return;
    await saveCharacter({ ...fresh, forms: (fresh.forms ?? []).map((f) => (f.id === formId ? { ...f, ...patch } : f)) });
  };
  // Location pictures are scenery shown wide in the Scene pane, so they're kept larger than portraits.
  const side = location ? PLACE_SIDE : sprites ? SPRITE_SIDE : undefined;
  const itemWord = location ? "variant" : sprites ? "sprite" : "expression";
  // On the Sprites page the main sprite is the Neutral core sprite.
  // NPC cards (from before NPCs were Characters) keep a plain main sprite and no core poses.
  const coreOn = sprites && !npc;
  const mainTitle = location ? "Main image" : coreOn ? "Neutral sprite" : sprites ? "Main sprite" : "Main portrait";
  const mainLabel = mainTitle.toLowerCase();
  const [list, setList] = useState<Expression[]>(() => character?.expressions ?? []);
  // Keywords as typed, until the field loses focus and the engine tidies them.
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  // "Also matches" words as typed, comma-separated, until the field loses focus.
  const [alsoDrafts, setAlsoDrafts] = useState<Record<number, string>>({});
  // Core pose keywords as typed, comma-separated, until the field loses focus.
  const [poseDrafts, setPoseDrafts] = useState<Partial<Record<CorePose, string>>>({});
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trial, setTrial] = useState(location ? "We climb up to the Great Tree." : "Angry and miserable");
  const addInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceAt = useRef<number>(-1);
  const portraitInput = useRef<HTMLInputElement>(null);
  const poseInput = useRef<HTMLInputElement>(null);
  const poseAt = useRef<CorePose | null>(null);
  const [portraitOver, setPortraitOver] = useState(false);
  const [redraw, setRedraw] = useState<{ target: PictureTarget; n: number } | null>(null);
  // The sprite whose framing preview is open: "main" or "v<index>".
  const [framing, setFraming] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const allCharacters = useStore((s) => (sprites ? s.characters : null));
  const allCards = useStore((s) => (sprites ? s.cards : null));
  // Sprite lighting (locations only): settings as dragged, before they're saved, by "main" or "v<index>".
  const [lightDrafts, setLightDrafts] = useState<Record<string, Lighting>>({});
  // Which picture the preview shows Lacy in front of, lit by its settings.
  const [previewKey, setPreviewKey] = useState(() => {
    const at = focus ? (character?.expressions ?? []).findIndex((e) => expressionKeyword(e.name) === focus) : -1;
    return at >= 0 ? `v${at}` : "main";
  });
  const listRef = useRef<HTMLUListElement>(null);
  // Opened at a picture: bring its card (and its sliders) into view.
  useEffect(() => {
    if (!location || !focus) return;
    const card = listRef.current?.querySelector<HTMLElement>(`[data-light-key="${previewKey}"]`);
    card?.scrollIntoView({ block: "end" });
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!character) {
    return (
      <section className="page">
        <div className="page-body narrow">
          <p className="muted">This {location ? "location" : persona ? "persona" : npc ? "NPC" : "character"} no longer exists.</p>
          <button onClick={() => setView(persona || location || npc ? { name: "cards" } : { name: "cards", filter: "character", id })}>{persona || location || npc ? "Back to cards" : "Back to characters"}</button>
        </div>
      </section>
    );
  }

  const persist = async (next: Expression[]) => {
    const tidy = next
      .map((e) => {
        const name = expressionKeyword(e.name);
        const also = cleanAlso(e.also ?? [], name);
        const light = location ? parseOwnLighting(e.light) : null;
        const frame = sprites ? parseOwnFrame(e.frame) : null;
        return { name, image: e.image, ...(also.length ? { also } : {}), ...(light ? { light } : {}), ...(frame ? { frame } : {}) };
      })
      .filter((e) => e.image);
    setList(tidy);
    setDrafts({});
    setAlsoDrafts({});
    if (formId) await saveForm(sprites ? { sprites: tidy } : { expressions: tidy });
    else if (sprites) {
      // Read fresh, so a main sprite framing saved a moment ago isn't written back over.
      const st = useStore.getState();
      const p = ownPersona && st.personas.find((x) => x.id === id);
      const c = ownCharacter && st.characters.find((x) => x.id === id);
      const k = ownCard && st.cards.find((x) => x.id === id);
      if (p) await savePersona({ ...p, sprites: tidy });
      else if (c) await saveCharacter({ ...c, sprites: tidy });
      else if (k) await saveCard({ ...k, sprites: tidy.length ? tidy : undefined });
    } else if (ownPersona) await savePersona({ ...ownPersona, expressions: tidy });
    else if (ownCard) await saveCard({ ...ownCard, expressions: tidy.length ? tidy : undefined });
    else if (ownCharacter) await saveCharacter({ ...ownCharacter, expressions: tidy });
  };

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try {
      const r = await addImageFiles(list, files, character.name, side);
      // On the Sprites page a file named after a core pose ("attack.png") fills that pose, not a mood.
      const known = new Set(list.map((e) => expressionKeyword(e.name)));
      const poses = coreOn ? r.next.filter((e) => !known.has(expressionKeyword(e.name)) && (isCorePose(expressionKeyword(e.name)) || expressionKeyword(e.name) === "neutral")) : [];
      if (poses.length) {
        r.next = r.next.filter((e) => !poses.includes(e));
        r.added -= poses.length;
        for (const e of poses) {
          const k = expressionKeyword(e.name);
          if (k === "neutral") await setPortrait(e.image);
          else if (isCorePose(k)) await savePose(k, { image: e.image });
        }
        setNotice(`Set the ${poses.map((e) => CORE_POSE_INFO[expressionKeyword(e.name) as CorePose | "neutral"].label).join(", ")} core sprite${poses.length === 1 ? "" : "s"}.`);
      }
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
    if (file && index < 0 && inherited[-1 - index]) {
      // A default picture this Form takes its own of, under the same keyword.
      try {
        const image = await imageFromFile(file, side);
        await persist([...list, { name: expressionKeyword(inherited[-1 - index]!.name), image }]);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      return;
    }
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
    if (formId) {
      await saveForm(sprites ? { sprite: avatar } : { avatar });
      return;
    }
    if (sprites) {
      if (ownPersona) await savePersona({ ...ownPersona, sprite: avatar });
      else if (ownCharacter) await saveCharacter({ ...ownCharacter, sprite: avatar });
      else if (ownCard) {
        const fresh = useStore.getState().cards.find((c) => c.id === id);
        if (fresh) await saveCard({ ...fresh, sprite: avatar || undefined });
      }
      return;
    }
    if (ownPersona) await savePersona({ ...ownPersona, avatar });
    else if (ownCard) await saveCard({ ...ownCard, avatar: avatar || undefined });
    else if (ownCharacter) await saveCharacter({ ...ownCharacter, avatar });
  };

  /** The core poses saved for what this page edits (a Form's own only), read fresh. */
  const freshCore = (): CoreSprites => {
    const st = useStore.getState();
    if (formId) return parseCoreSprites(st.characters.find((c) => c.id === id)?.forms?.find((f) => f.id === formId)?.coreSprites);
    if (ownPersona) return parseCoreSprites(st.personas.find((x) => x.id === id)?.coreSprites);
    return parseCoreSprites(st.characters.find((x) => x.id === id)?.coreSprites);
  };
  /** Saves the whole core set. */
  const saveCore = async (core: CoreSprites) => {
    if (formId) {
      await saveForm({ coreSprites: core });
      return;
    }
    const st = useStore.getState();
    const p = ownPersona && st.personas.find((x) => x.id === id);
    const c = ownCharacter && st.characters.find((x) => x.id === id);
    if (p) await savePersona({ ...p, coreSprites: core });
    else if (c) await saveCharacter({ ...c, coreSprites: core });
  };
  /** Sets (or with null, clears) one core pose, keeping its framing unless a new one is given. */
  const savePose = async (pose: CorePose, sprite: CoreSprite | null) => saveCore(withPose(freshCore(), pose, sprite));
  const replacePose = async (pose: CorePose, file: File | undefined) => {
    if (!file) return;
    try {
      const image = await imageFromFile(file, side);
      const was = freshCore()[pose];
      await savePose(pose, { ...(was ?? {}), image });
      setNotice(`${CORE_POSE_INFO[pose].label} sprite ${was ? "changed" : "set"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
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
      throw new Error(`A${npc ? "n NPC" : location ? " location" : persona ? " persona" : " character"} can have up to ${MAX_EXPRESSIONS} ${itemWord}s.`);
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

  /** A variant's own lighting, or null while it follows the main image's. */
  const ownLightOf = (key: string): Lighting | null => (key === "main" ? null : parseOwnLighting(list[Number(key.slice(1))]?.light));
  const mainLight = (): Lighting => lightDrafts.main ?? parseLighting(ownCard?.light) ?? NO_LIGHTING;
  /** A picture's sprite lighting: as being dragged, else as saved, else (a variant) the main image's. */
  const lightOf = (key: string): Lighting => lightDrafts[key] ?? (key === "main" ? mainLight() : (ownLightOf(key) ?? mainLight()));
  const draftLight = (key: string, l: Lighting) => {
    setPreviewKey(key);
    setLightDrafts((d) => ({ ...d, [key]: l }));
  };
  /** Saves a picture's lighting. A variant keeps what it's given, even 0; undefined makes it follow the main image again. */
  const commitLight = async (key: string, l: Lighting | undefined) => {
    const light = key === "main" ? (l && !isNeutral(l) ? l : undefined) : l;
    if (key === "main") {
      const fresh = useStore.getState().cards.find((c) => c.id === id);
      if (fresh) await saveCard({ ...fresh, light });
    } else {
      const at = Number(key.slice(1));
      await persist(list.map((e, i) => (i === at ? { ...e, light } : e)));
    }
    setLightDrafts((d) => {
      const { [key]: _, ...rest } = d;
      return rest;
    });
  };
  const lightSliders = (key: string, label: string) =>
    location ? (
      <LightSliders
        value={lightOf(key)}
        label={label}
        onFocus={() => setPreviewKey(key)}
        onChange={(l) => draftLight(key, l)}
        onCommit={(l) => void commitLight(key, l)}
        {...(key === "main"
          ? {}
          : {
              follows: !lightDrafts[key] && !ownLightOf(key),
              onFollow: () => {
                setPreviewKey(key);
                void commitLight(key, undefined);
              },
            })}
      />
    ) : null;
  // Sprite framing (sprites only, see core/framing). The main sprite's framing goes with the main
  // sprite showing: a Form's own, else the default card's.
  const mainFrameNow: SpriteFrame | null = !sprites
    ? null
    : formId
      ? parseFrame(ownForm?.sprite ? ownForm.spriteFrame : ownCharacter?.spriteFrame)
      : parseFrame(ownPersona ? ownPersona.spriteFrame : ownCard ? ownCard.spriteFrame : ownCharacter?.spriteFrame);
  const frameNote = (key: string): string => {
    if (key === "main") return describeFrame(mainFrameNow);
    if (key.startsWith("c:")) {
      const own = parseOwnFrame(ownCore[key.slice(2) as CorePose]?.frame);
      if (own) return describeFrame(own);
      return mainFrameNow ? `Like Neutral: ${describeFrame(mainFrameNow)}` : describeFrame(null);
    }
    const own = parseOwnFrame(list[Number(key.slice(1))]?.frame);
    if (own) return describeFrame(own);
    return mainFrameNow ? `Like the main sprite: ${describeFrame(mainFrameNow)}` : describeFrame(null);
  };
  /** Saves a sprite's framing. For a variant, null drops its own so it follows the main sprite again. */
  const saveFrame = async (key: string, frame: SpriteFrame | null) => {
    await saveFrameQuiet(key, frame);
    setNotice(frame ? "Framing saved." : key === "main" ? "Framing removed." : `Now framed like the ${mainLabel}.`);
  };
  /** One framing for the main sprite and every variant: the variants drop their own and follow the main sprite. */
  const saveFrameAll = async (frame: SpriteFrame) => {
    await persist(list.map((e) => ({ ...e, frame: undefined })));
    const core = freshCore();
    if (CORE_POSES.some((p) => core[p]?.frame)) await saveCore(Object.fromEntries(Object.entries(core).map(([p, { frame: _f, ...rest }]) => [p, rest])));
    await saveFrameQuiet("main", frame);
    setNotice(`Framing saved for all ${character.name}'s sprites.`);
  };
  const saveFrameQuiet = async (key: string, frame: SpriteFrame | null) => {
    if (key.startsWith("c:")) {
      const pose = key.slice(2) as CorePose;
      const was = freshCore()[pose];
      if (was) {
        const { frame: _old, ...rest } = was;
        await savePose(pose, { ...rest, ...(frame ? { frame } : {}) });
      }
    } else if (key !== "main") {
      const at = Number(key.slice(1));
      await persist(list.map((e, i) => (i === at ? { ...e, frame: frame ?? undefined } : e)));
    } else if (formId) await saveForm({ spriteFrame: parseFrame(frame) ?? undefined });
    else if (ownPersona) {
      const fresh = useStore.getState().personas.find((p) => p.id === id);
      if (fresh) await savePersona({ ...fresh, spriteFrame: parseFrame(frame) ?? undefined });
    } else if (ownCard) {
      const fresh = useStore.getState().cards.find((c) => c.id === id);
      if (fresh) await saveCard({ ...fresh, spriteFrame: parseFrame(frame) ?? undefined });
    } else {
      const fresh = useStore.getState().characters.find((c) => c.id === id);
      if (fresh) await saveCharacter({ ...fresh, spriteFrame: parseFrame(frame) ?? undefined });
    }
  };
  const [autoAll, setAutoAll] = useState(false);
  /** Auto-frames the main sprite and every variant: each centred, head at the same height, feet on the floor. */
  const autoFrameAll = async () => {
    setAutoAll(true);
    try {
      const missed: string[] = [];
      const mainImage = shownImage(character.avatar);
      if (mainImage) {
        const found = await findFigure(mainImage);
        if (found) await saveFrameQuiet("main", autoFrame(found.box, found.aspect));
        else missed.push("the main sprite");
      }
      const next: Expression[] = [];
      for (const e of list) {
        const image = shownImage(e.image);
        const found = image ? await findFigure(image) : null;
        if (image && !found) missed.push(expressionKeyword(e.name) || "a variant");
        next.push(found ? { ...e, frame: autoFrame(found.box, found.aspect) } : e);
      }
      if (list.length) await persist(next);
      const core = freshCore();
      const framedCore: CoreSprites = {};
      for (const pose of CORE_POSES) {
        const c = core[pose];
        if (!c) continue;
        const found = await findFigure(c.image);
        if (!found) missed.push(CORE_POSE_INFO[pose].label);
        framedCore[pose] = found ? { ...c, frame: autoFrame(found.box, found.aspect) } : c;
      }
      if (Object.keys(core).length) await saveCore(framedCore);
      const done = (mainImage ? 1 : 0) + list.filter((e) => shownImage(e.image)).length + Object.keys(core).length - missed.length;
      setNotice(
        `Auto-framed ${done} sprite${done === 1 ? "" : "s"}.` +
          (missed.length ? ` ${missed.join(", ")} ${missed.length === 1 ? "has" : "have"} no see-through background, so frame ${missed.length === 1 ? "it" : "them"} by hand.` : ""),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAutoAll(false);
    }
  };
  const frameButton = (key: string, label: string, disabled = false) =>
    sprites ? (
      <button className="ghost small-btn" disabled={disabled} onClick={() => setFraming(key)} title={`Size, distance, position and crop of ${label} on the Visual Novel stage`}>
        Frame
      </button>
    ) : null;

  // A variant that has since been removed previews the main image instead.
  const previewItem = previewKey === "main" ? undefined : list[Number(previewKey.slice(1))];
  const shownKey = previewItem ? previewKey : "main";
  const previewName = previewItem ? expressionKeyword(previewItem.name) || "this variant" : "the main image";
  const previewOwn = previewItem ? previewItem.image : character.avatar;

  // On a Form's page: the default card's pictures this Form doesn't have its own of. A Form with a
  // main picture of its own borrows none: its missing moods show that main picture (see formLooks).
  const ownMain = formId && standsAlone(character.avatar);
  // Core poses: this page's own, and (a Form without its own Neutral) the default form's it borrows.
  const ownCore: CoreSprites = coreOn ? parseCoreSprites(formId ? ownForm?.coreSprites : (ownCharacter ?? ownPersona)?.coreSprites) : {};
  const shownCore: CoreSprites = coreOn && formId ? formCore(ownForm?.coreSprites, ownForm?.sprite, ownCharacter?.coreSprites) : ownCore;
  const borrows = !!formId && !ownMain;
  const ownKeys = new Set(list.map((e) => expressionKeyword(e.name)));
  const inheritedKeys = new Set((borrows ? (base?.expressions ?? []) : []).map((e) => expressionKeyword(e.name)).filter(Boolean));
  const inherited = borrows ? (base?.expressions ?? []).filter((e) => { const k = expressionKeyword(e.name); return k && !ownKeys.has(k); }) : [];
  const counts = new Map<string, number>();
  list.forEach((_, i) => {
    const k = expressionKeyword(keywordAt(i));
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  });

  /** The framing preview for the sprite picked with its Frame button. */
  const framingDialog = () => {
    const pose = framing!.startsWith("c:") ? (framing!.slice(2) as CorePose) : null;
    const at = framing === "main" || pose ? -1 : Number(framing!.slice(1));
    const item = pose ? ownCore[pose] && { name: pose, image: ownCore[pose]!.image, frame: ownCore[pose]!.frame } : at >= 0 ? list[at] : undefined;
    const mainImage = shownImage(character.avatar) || (formId ? shownImage(base?.avatar) : "");
    const image = item ? shownImage(item.image) : shownImage(character.avatar);
    if (!image) return null;
    const compares: FrameCompare[] = [
      ...(item && mainImage ? [{ key: "main", label: `${character.name}'s Neutral sprite`, image: mainImage, frame: mainFrameNow }] : []),
      ...(allCharacters ?? [])
        .filter((c) => c.id !== id && shownImage(c.sprite))
        .map((c) => ({ key: `c:${c.id}`, label: c.name, image: c.sprite!, frame: parseFrame(c.spriteFrame) })),
      // NPC cards with sprites of their own (a linked NPC stands as its source, already listed).
      ...(allCards ?? [])
        .filter((c) => c.type === "npc" && !c.link && c.id !== id && shownImage(c.sprite))
        .map((c) => ({ key: `n:${c.id}`, label: `${c.title} (NPC)`, image: c.sprite!, frame: parseFrame(c.spriteFrame) })),
      { key: "lacy", label: "Lacy (test sprite)", image: lacyUrl, frame: null },
    ];
    return (
      <SpriteFraming
        key={framing}
        name={character.name}
        label={pose ? `${CORE_POSE_INFO[pose].label} sprite` : item ? `“${expressionKeyword(item.name) || "sprite"}” sprite` : "Neutral sprite"}
        image={image}
        value={item ? frameFor({ spriteFrame: mainFrameNow ?? undefined }, item) : mainFrameNow}
        follows={item ? !parseOwnFrame(item.frame) : undefined}
        compares={compares}
        onSave={(f) => void saveFrame(framing!, f)}
        onSaveAll={list.some((e) => shownImage(e.image)) || Object.keys(ownCore).length ? (f) => void saveFrameAll(f) : undefined}
        onClose={() => setFraming(null)}
      />
    );
  };

  // "Import from another form": a character with Forms can copy pictures between its default form and its Forms.
  const formPictures = (f: { avatar?: string; expressions?: Expression[]; sprite?: string; sprites?: Expression[]; spriteFrame?: SpriteFrame; coreSprites?: CoreSprites }) => ({
    main: (sprites ? f.sprite : f.avatar) ?? "",
    list: (sprites ? f.sprites : f.expressions) ?? [],
    frame: f.spriteFrame,
    core: sprites ? parseCoreSprites(f.coreSprites) : {},
  });
  const importSources: ImportSource[] =
    ownCharacter && namedForms(ownCharacter).length
      ? [
          ...(formId ? [{ id: "", label: "Default form", ...formPictures(ownCharacter) }] : []),
          ...namedForms(ownCharacter)
            .filter((f) => f.id !== formId)
            .map((f) => ({ id: f.id, label: f.name.trim(), ...formPictures(f) })),
        ].map((x) => ({
          id: x.id,
          label: x.label,
          items: [
            ...(x.main ? [{ key: "main", label: sprites ? "Neutral (core)" : mainTitle, image: shownImage(x.main), note: `replaces this form's ${mainLabel}` }] : []),
            ...CORE_POSES.filter((p) => x.core[p]).map((p) => ({ key: `c:${p}`, label: `${CORE_POSE_INFO[p].label} (core)`, image: x.core[p]!.image, note: ownCore[p] ? "replaces this form's" : undefined })),
            ...x.list.filter((e) => e.image).map((e, i) => ({ key: `v${i}`, label: expressionKeyword(e.name) || itemWord, image: shownImage(e.image), note: ownKeys.has(expressionKeyword(e.name)) ? "replaces this form's" : undefined })),
          ],
        }))
      : [];
  const importFrom = async (sourceId: string, keys: string[]) => {
    const fresh = useStore.getState().characters.find((c) => c.id === id);
    const src = sourceId ? fresh?.forms?.find((f) => f.id === sourceId) : fresh;
    if (!fresh || !src) return;
    const from = formPictures(src);
    const picked = from.list.filter((e, i) => e.image && keys.includes(`v${i}`));
    const r = importPictures(list, picked);
    if (r.added || r.replaced) await persist(r.next);
    const poses = CORE_POSES.filter((p) => from.core[p] && keys.includes(`c:${p}`));
    if (poses.length) {
      const core = freshCore();
      for (const p of poses) core[p] = from.core[p]!;
      await saveCore(core);
    }
    const withMain = keys.includes("main") && !!from.main;
    if (withMain) {
      // The main picture, with its framing on the Sprites page. Read fresh, so the pictures just saved stay.
      const patch = sprites ? { sprite: from.main, spriteFrame: from.frame } : { avatar: from.main };
      if (formId) await saveForm(patch);
      else {
        const c = useStore.getState().characters.find((x) => x.id === id);
        if (c) await saveCharacter({ ...c, ...patch });
      }
    }
    const extra = [withMain ? `set the ${mainLabel}` : "", poses.length ? `set ${poses.length} core sprite${poses.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
    setNotice(importNotice(r, itemWord, extra || undefined));
  };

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
        ? findSprite({ id: character.id, sprites: formId ? formLooks(list, character.avatar, base?.expressions) : list, coreSprites: shownCore, expressions: formId ? formLooks(ownForm?.expressions, ownForm?.avatar, owner?.expressions) : (owner?.expressions ?? []) }, trial)
        : findExpression({ ...character, expressions: formId ? formLooks(list, character.avatar, base?.expressions) : list }, trial);

  const mainCard = (
    <li
      className={`expression-card main ${portraitOver ? "over" : ""}`}
      data-light-key="main"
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
        {character.avatar === NO_IMAGE ? (
          <span className="expression-empty">No image</span>
        ) : character.avatar ? (
          <img src={character.avatar} alt={mainTitle} />
        ) : formId && shownImage(base?.avatar) ? (
          <img className="inherited" src={base!.avatar} alt={`${mainTitle} (default)`} />
        ) : (
          <span className="expression-empty">+ Add {location ? "image" : sprites ? "sprite" : "portrait"}</span>
        )}
      </button>
      <div className="expression-info">
        <strong>
                {coreOn ? "Neutral" : mainTitle}
          {formId && !character.avatar ? <span className="pill">Default</span> : formId && character.avatar === NO_IMAGE ? <span className="pill">No image</span> : null}
        </strong>
        <span className="field-note">
          {formId
            ? !character.avatar
              ? `Uses ${base?.name}'s ${mainLabel}. Click it or drop an image to give this form its own, or choose No image.`
              : character.avatar === NO_IMAGE
                ? `This form shows no ${mainLabel}${sprites ? "" : " (just the letter)"}, even though ${base?.name} has one.`
                : `This form's own ${mainLabel}. Click the picture or drop an image on it to change it.`
            : `${location ? "Shows when the scene arrives here and no variant is in view." : sprites ? "The everyday sprite: shows when no mood sprite matches, and for any pose with no picture." : "Shows when no keyword matches."} Click the picture or drop an image on it to change it.`}
        </span>
        <span className="expression-buttons">
          {formId && character.avatar !== NO_IMAGE && (
            <button className="ghost small-btn" onClick={() => void setPortrait(NO_IMAGE)} title={`Show no ${mainLabel} in this form, instead of ${base?.name}'s`}>
              No image
            </button>
          )}
          {character.avatar ? (
            <button className={`ghost small-btn${formId ? "" : " remove"}`} onClick={() => void setPortrait("")} aria-label={formId ? `Use ${base?.name}'s ${mainLabel}` : `Remove the ${mainLabel}`}>
              {formId ? "Use default" : "Remove"}
            </button>
          ) : null}
          {frameButton("main", "the main sprite", !shownImage(character.avatar))}
        </span>
        {sprites && shownImage(character.avatar) && <span className="field-note frame-note">{frameNote("main")}</span>}
        {lightSliders("main", "the main image")}
      </div>
    </li>
  );
  const variantCards = list.map((e, i) => {
      const typed = keywordAt(i);
      const key = expressionKeyword(typed);
      const problem = !key ? "Needs a keyword" : (counts.get(key) ?? 0) > 1 ? "Used twice: the first one wins" : "";
      return (
        <li
          key={i}
          className="expression-card"
          data-light-key={`v${i}`}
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
              {e.image === NO_IMAGE && ownMain ? (
                <img className="inherited" src={character.avatar} alt={`${key || itemWord}: the ${mainLabel}`} title={`Shows this form's ${mainLabel}`} />
              ) : e.image === NO_IMAGE ? (
                <span className="expression-empty">No image</span>
              ) : (
                <img src={e.image} alt={key || itemWord} />
              )}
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
                {e.image !== NO_IMAGE && !ownMain && (
                  <button
                    className="ghost small-btn"
                    title={`Show no picture for ${key || `this ${itemWord}`}${formId ? "" : `, rather than the ${mainLabel}`}`}
                    onClick={() => void persist(list.map((x, j) => (j === i ? { ...x, image: NO_IMAGE } : x)))}
                  >
                    No image
                  </button>
                )}
                <button
                  className={`ghost small-btn${formId && inheritedKeys.has(key) ? "" : " remove"}`}
                  onClick={() => void persist(list.filter((_, j) => j !== i))}
                  aria-label={formId && inheritedKeys.has(key) ? `Use ${base?.name}'s ${key}` : `Remove ${key || itemWord}`}
                >
                  {formId && inheritedKeys.has(key) ? "Use default" : "Remove"}
                </button>
                {frameButton(`v${i}`, key || "this sprite", !shownImage(e.image))}
              </span>
              {sprites && shownImage(e.image) && <span className="field-note frame-note">{frameNote(`v${i}`)}</span>}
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
          {lightSliders(`v${i}`, key || "this variant")}
        </li>
      );
    });

  /** One core pose's card: its own picture, else (a Form) the default form's, else Neutral, faded. */
  const poseCard = (pose: CorePose) => {
    const info = CORE_POSE_INFO[pose];
    const own = ownCore[pose];
    const shown = shownCore[pose];
    const neutral = shownImage(character.avatar) || (formId && !character.avatar ? shownImage(base?.avatar) : "");
    const fromDefault = !!formId && !ownMain && !!parseCoreSprites(ownCharacter?.coreSprites)[pose];
    return (
      <li
        key={pose}
        className={`expression-card main core-pose ${own ? "" : "unset"}`}
        onDragOver={(ev) => ev.preventDefault()}
        onDrop={(ev) => {
          const files = Array.from(ev.dataTransfer.files);
          if (files.length !== 1 || /\.zip$/i.test(files[0]!.name)) return;
          ev.preventDefault();
          ev.stopPropagation();
          setDragging(false);
          void replacePose(pose, files[0]);
        }}
      >
        <button
          className="expression-img"
          title={`${own ? "Replace" : "Choose"} the ${info.label} sprite (or drop an image on it)`}
          onClick={() => {
            poseAt.current = pose;
            poseInput.current?.click();
          }}
        >
          {own ? (
            <img src={own.image} alt={info.label} />
          ) : shown ? (
            <img className="inherited" src={shown.image} alt={`${info.label} (default)`} />
          ) : neutral ? (
            <img className="inherited" src={neutral} alt={`${info.label}: shows Neutral`} />
          ) : (
            <span className="expression-empty">+ Add sprite</span>
          )}
        </button>
        <div className="expression-info">
          <strong>
            {info.label}
            {!own && <span className="pill">{shown ? "Default" : "Neutral"}</span>}
          </strong>
          <span className="field-note">
            {info.hint}{" "}
            {own
              ? ""
              : shown
                ? `Uses ${base?.name}'s until this form has its own.`
                : "No picture yet, so it shows Neutral."}
          </span>
          <span className="expression-buttons">
            {own && (
              <button className={`ghost small-btn${fromDefault ? "" : " remove"}`} onClick={() => void savePose(pose, null)} aria-label={fromDefault ? `Use ${base?.name}'s ${info.label} sprite` : `Remove the ${info.label} sprite`}>
                {fromDefault ? "Use default" : "Remove"}
              </button>
            )}
            {own && frameButton(`c:${pose}`, `the ${info.label} sprite`)}
          </span>
          {own && <span className="field-note frame-note">{frameNote(`c:${pose}`)}</span>}
          {own ? (
            <label className="stack expression-also">
              <span className="small muted">Keywords</span>
              <input
                value={poseDrafts[pose] ?? (own.keywords ?? []).join(", ")}
                placeholder={POSE_KEYWORD_EXAMPLES[pose]}
                onChange={(ev) => setPoseDrafts({ ...poseDrafts, [pose]: ev.target.value })}
                onBlur={() => {
                  const typed = poseDrafts[pose];
                  if (typed === undefined) return;
                  const keywords = cleanAlso(typed);
                  setPoseDrafts(({ [pose]: _, ...rest }) => rest);
                  void savePose(pose, { image: own.image, ...(own.frame ? { frame: own.frame } : {}), ...(keywords.length ? { keywords } : {}) });
                }}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter") (ev.target as HTMLInputElement).blur();
                }}
                aria-label={`Words that show the ${info.label} sprite in normal play`}
              />
              <span className="field-note">
                {own.keywords?.length ? "Shows in normal play when the mood has one of these, like a mood sprite." : "None: only game mechanics show this pose."}
              </span>
            </label>
          ) : shown?.keywords?.length ? (
            <span className="field-note">Keywords: {shown.keywords.join(", ")}</span>
          ) : null}
        </div>
      </li>
    );
  };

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
          ← {backToChat ? "Back to the story" : character.name}
        </button>
        <div className="actions">
          {importSources.length > 0 && <button onClick={() => setImporting(true)}>Import from another form</button>}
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
        ref={poseInput}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          if (poseAt.current) void replacePose(poseAt.current, e.target.files?.[0]);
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

      {importing && (
        <FormImportDialog
          title={`Import ${itemWord}s into ${formId ? ownForm?.name.trim() || "this form" : "the default form"}`}
          sources={importSources}
          onImport={importFrom}
          onClose={() => setImporting(false)}
        />
      )}

      <div className="page-body">
        <h1 className="expressions-title">{formId ? `${character.name}: ${sprites ? "sprites" : "expressions"}` : location ? `Pictures of ${character.name}` : sprites ? `${character.name}'s sprites` : `${character.name}'s expressions`}</h1>
        {formId && (
          <p className="muted expressions-intro">
            Pictures for this form only. Any keyword it doesn't have uses {base?.name}'s default picture, listed further down. Choose <strong>No image</strong> on any of
            them to show nothing instead.
          </p>
        )}
        <p className="muted expressions-intro">
          {sprites ? (
            <>
              Sprites are full-body pictures of {character.name} that stand on the stage in the Visual Novel and RPG views (switch to them in the Scene pane)
              {npc ? <>, whenever a reply names {character.name} while the card is attached to the story</> : null}. Pictures with a
              see-through background look best.{" "}
              {npc ? (
                <>
                  Each variant has a keyword, such as <code>angry</code>, picked by the mood you set for {character.name} in the chat header.
                </>
              ) : (
                <>
                  Each variant has a keyword, picked by the same mood as {persona ? "your" : "the"} expressions: give a sprite the same keyword as an expression,
                  such as <code>angry</code>, and the two always match.
                </>
              )}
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
          description={[ownCharacter?.description ?? ownPersona?.description ?? ownCard?.content ?? "", ownForm?.appearance ?? ""].filter(Boolean).join("\n\n")}
          personality={ownCharacter?.personality}
          avatar={shownImage(character.avatar) || shownImage(base?.avatar)}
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

        {location && (
          <LightPreview
            light={lightOf(shownKey)}
            target={previewName}
            image={previewOwn}
            saving={Object.keys(lightDrafts).length > 0}
          />
        )}

        {sprites && (shownImage(character.avatar) || list.some((e) => shownImage(e.image)) || Object.keys(ownCore).length > 0) && (
          <div className="auto-frame-all">
            <button onClick={() => void autoFrameAll()} disabled={autoAll} title="Centre every sprite, heads at the same height, feet on the floor">
              {autoAll ? "Framing…" : "Auto-frame all sprites"}
            </button>
            <span className="muted small">
              Sets every sprite on this page to the same standard height, centred with its feet on the floor, so {character.name} stands in proportion with
              other auto-framed characters. Fine-tune any of them with Frame.
            </span>
          </div>
        )}

        {coreOn ? (
          <>
            <section className="core-sprites" aria-labelledby="core-sprites-title">
              <div className="core-head">
                <h2 id="core-sprites-title">Core Sprites</h2>
                <span className="pill core">Fixed poses</span>
              </div>
              <p className="muted small">
                Essential poses every character can have. Neutral is the everyday sprite, and a pose with no picture shows Neutral. Game modes can call on a
                pose by name. Give a pose keywords to also show it in normal play, like a mood sprite; leave them empty to keep it for game mechanics only.
                Drop a file named after a pose (<code>attack.png</code>) to fill it.
              </p>
              <ul className="expressions-list core-list" ref={listRef}>
                {mainCard}
                {CORE_POSES.map(poseCard)}
              </ul>
            </section>
            <h2 className="mood-sprites-title">Mood sprites</h2>
            <p className="muted small">Free-named sprites for moods and expressions, picked by the mood each reply shows (see below).</p>
            <ul className="expressions-list">{variantCards}</ul>
          </>
        ) : (
          <ul className="expressions-list" ref={listRef}>
            {mainCard}
            {variantCards}
          </ul>
        )}
        {ownMain && (base?.expressions ?? []).length > 0 && (
          <p className="muted small form-own-main">
            This form has its own {mainLabel}, so a mood it has no {itemWord} for (or one set to No image) shows that {mainLabel}, not {base?.name}'s {itemWord} for the same
            mood. Clear the {mainLabel} to borrow {base?.name}'s {itemWord}s again.
          </p>
        )}
        {formId && inherited.length > 0 && (
          <div className="form-inherited">
            <div className="field-head">
              <h2>From {base?.name}'s default form</h2>
              <button
                className="small-btn"
                title={`Show no ${mainLabel} in this form, instead of ${base?.name}'s. The moods below are left as they are.`}
                disabled={character.avatar === NO_IMAGE}
                onClick={() => void setPortrait(NO_IMAGE)}
              >
                No image for the {mainLabel}
              </button>
            </div>
            <p className="muted small">
              This form uses these until you give it its own, or gives it a {mainLabel} of its own (then any mood it has no {itemWord} for shows that). Choose No image to show nothing for one, rather than {base?.name}'s picture.
            </p>
            <ul className="expressions-list inherited-list">
              {inherited.map((e) => {
                const key = expressionKeyword(e.name);
                return (
                  <li key={key} className="expression-card inherited">
                    <div className="expression-main">
                      <span className="expression-img">{e.image === NO_IMAGE ? <span className="expression-empty">No image</span> : <img src={e.image} alt={key} />}</span>
                      <div className="expression-info">
                        <code>{key}</code>
                        <span className="pill">Default</span>
                        <span className="expression-buttons">
                          <button className="ghost small-btn" onClick={() => void persist([...list, { name: key, image: NO_IMAGE }])}>
                            No image
                          </button>
                          <button
                            className="ghost small-btn"
                            onClick={() => {
                              replaceAt.current = -1 - inherited.indexOf(e);
                              replaceInput.current?.click();
                            }}
                          >
                            Replace
                          </button>
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {list.length === 0 && !formId && (
          <p className="muted">
            {location
              ? `No variants yet. ${character.name} always shows the main image.`
              : sprites
                ? `No mood sprites yet. ${character.name} always shows the Neutral sprite (or a core pose, once something calls for one).`
                : `No expressions yet. ${character.name} always shows the main portrait.`}
          </p>
        )}

        {framing && sprites && framingDialog()}

        <div className="expressions-help">
          <h2>How a picture is chosen</h2>
          {sprites ? (
            npc ? (
              <ol>
                <li>
                  The mood you set or type for {character.name} in the chat header (Mood, then pick {character.name}), if one of its words is a sprite's keyword or
                  "also matches" word. The model's hidden tag only describes the story's own character, so an NPC's sprite changes when you set its mood.
                </li>
                <li>Otherwise, a close word ("amused" shows <code>happy</code>), then the Neutral sprite.</li>
              </ol>
            ) : (
            <ol>
              <li>
                The same mood that picks {persona ? "your" : `${character.name}'s`} portrait: {persona ? "the mood you set in the chat header, then an action between asterisks in your message, then one in the Author's note it was sent with" : "the mood you set or type in the chat header, then the expression the model names with each reply"}.
                A sprite whose keyword or "also matches" word is in that mood wins.
              </li>
              <li>Otherwise, the sprite with the same keyword as the expression that mood shows, so an expression's "also matches" words work for its sprite too.</li>
              <li>Otherwise, a close word ("amused" shows <code>happy</code>), then the Neutral sprite.</li>
            </ol>
            )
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
              <li>Otherwise, a keyword in the asterisk actions of the Author's note the message was sent with.</li>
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
          {coreOn && (
            <p className="muted small">
              A core pose with keywords is picked the same way, after any mood sprite with the same keyword. A pose without keywords is kept for game modes
              that call on it by name, such as an attack in RPG mode, and never shows from a mood.
            </p>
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
                {hit.image === NO_IMAGE ? <span className="expression-empty">No image</span> : <img src={hit.image} alt="" />}
                <span>
                  Shows {hit.pose && isCorePose(hit.pose) ? <>the {CORE_POSE_INFO[hit.pose].label} core sprite, by </> : null}<code>{hit.name}</code>
                  {hit.image === NO_IMAGE ? ", set to No image" : ""}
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

/** Hints for each core pose's Keywords field. */
const POSE_KEYWORD_EXAMPLES: Record<CorePose, string> = {
  ready: "ready, braced",
  action: "running, leaping",
  attack: "none",
  defend: "guarded, shielding",
  injured: "hurt, wounded",
  defeated: "exhausted, kneeling",
  dying: "none",
};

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
