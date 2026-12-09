import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { MAX_PICTURES_PER_MESSAGE, PICTURE_MAX_SIDE } from "../../core/pictures";
import { useStore, visionOf } from "../store";
import { PictureIcon } from "./Icons";

/**
 * Pictures attached to the message being written, for vision models to see:
 * picked with the picture button, pasted, or dropped on the prompt box. They
 * are scaled down and kept as JPEG data URLs. When the model's server says it
 * can't see pictures, the button is greyed out and nothing can be added.
 */
export function usePictures() {
  const vision = useStore((s) => visionOf(s, s.profiles.find((p) => p.id === s.activeProfileId)));
  const model = useStore((s) => s.profiles.find((p) => p.id === s.activeProfileId)?.model ?? "");
  const [pictures, setPictures] = useState<string[]>([]);
  const [error, setError] = useState("");
  const canAttach = vision !== false && !!model;
  const room = MAX_PICTURES_PER_MESSAGE - pictures.length;

  const add = async (files: Iterable<File>) => {
    const images = [...files].filter((f) => f.type.startsWith("image/"));
    if (!images.length || !canAttach) return;
    const take = images.slice(0, Math.max(0, room));
    setError(images.length > take.length ? `Up to ${MAX_PICTURES_PER_MESSAGE} pictures go with one message.` : "");
    const urls: string[] = [];
    for (const f of take) {
      const url = await pictureDataUrl(f).catch(() => null);
      if (url) urls.push(url);
      else setError(`Couldn't read ${f.name || "that picture"}.`);
    }
    if (urls.length) setPictures((p) => [...p, ...urls].slice(0, MAX_PICTURES_PER_MESSAGE));
  };
  const remove = (i: number) => {
    setPictures((p) => p.filter((_, j) => j !== i));
    setError("");
  };
  const clear = () => {
    setPictures([]);
    setError("");
  };
  /** Takes the pictures for sending and empties the tray. */
  const take = () => {
    const out = pictures;
    clear();
    return out;
  };

  // Pasting a picture into the prompt box attaches it; text pastes as usual.
  const onPaste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (!files.length || !canAttach) return;
    e.preventDefault();
    void add(files);
  };
  const [dragging, setDragging] = useState(false);
  const hasFiles = (e: DragEvent) => canAttach && [...e.dataTransfer.types].includes("Files");
  const dropProps = {
    onDragOver: (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (e: DragEvent) => {
      setDragging(false);
      if (!hasFiles(e)) return;
      e.preventDefault();
      void add(e.dataTransfer.files);
    },
  };

  const title = !model
    ? "Pick a model in Settings to attach pictures."
    : vision === false
      ? `${model} can't see pictures. To show it one, pick a vision model such as Gemma 3, Qwen2.5-VL or LLaVA in Settings.`
      : room <= 0
        ? `Up to ${MAX_PICTURES_PER_MESSAGE} pictures go with one message.`
        : vision
          ? "Attach a picture for the model to see (or paste or drop one in)"
          : "Attach a picture for the model to see (or paste or drop one in). Your server doesn't say whether this model can see pictures; if it can't, it may ignore them or answer with an error.";

  return { pictures, add, remove, clear, take, error, canAttach, room, vision, title, onPaste, dropProps, dragging };
}

export type PicturesState = ReturnType<typeof usePictures>;

/** The picture button with its hidden file picker. */
export function AttachPictureButton({ state, className = "", label }: { state: PicturesState; className?: string; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const disabled = !state.canAttach || state.room <= 0;
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => input.current?.click()}
        disabled={disabled}
        title={state.title}
        aria-label={label ? undefined : "Attach a picture"}
      >
        {label ?? <PictureIcon />}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) void state.add(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}

/** The pictures waiting to go with the next message, each with a remove button. */
export function PictureTray({ state, className = "" }: { state: PicturesState; className?: string }) {
  if (!state.pictures.length && !state.error) return null;
  return (
    <div className={`picture-tray ${className}`}>
      {state.pictures.map((url, i) => (
        <span key={`${i}:${url.length}`} className="picture-thumb">
          <img src={url} alt={`Picture ${i + 1} to send`} />
          <button type="button" className="picture-remove" onClick={() => state.remove(i)} aria-label={`Remove picture ${i + 1}`} title="Remove">
            ×
          </button>
        </span>
      ))}
      {state.vision === false && state.pictures.length > 0 && <span className="picture-warn">This model can't see pictures; they'll go as a note.</span>}
      {state.error && <span className="picture-warn">{state.error}</span>}
    </div>
  );
}

/** Pictures sent with a message, as thumbnails that open full size. */
export function MessagePictures({ images, className = "" }: { images?: string[]; className?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  if (!images?.length) return null;
  return (
    <>
      <div className={`msg-pictures ${className}`}>
        {images.map((url, i) => (
          <button key={i} type="button" className="msg-picture" onClick={() => setOpen(url)} title="Show full size" aria-label={`Show picture ${i + 1} full size`}>
            <img src={url} alt="" />
          </button>
        ))}
      </div>
      {open && (
        <div className="overlay picture-viewer" role="dialog" aria-label="Picture" onClick={() => setOpen(null)}>
          <img src={open} alt="Picture you showed" />
        </div>
      )}
    </>
  );
}

/**
 * Reads a picture file as a JPEG data URL no larger than PICTURE_MAX_SIDE on
 * its longest side. Vision servers all take JPEG, and it keeps the story small.
 * Transparent parts are filled white.
 */
async function pictureDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, PICTURE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.88);
  } finally {
    bitmap.close();
  }
}
