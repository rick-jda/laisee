import { useRef } from "react";
import { bytesToDataUrl } from "../../core/cards/png";
import { imageType, isZip, readZip } from "../../core/cards/zip";
import type { Expression } from "../../core/cards/types";
import { EXPRESSION_NAME_LIMIT, expressionNameFromFile, MAX_EXPRESSIONS, normalizeExpressionName } from "../../core/expressions";
import { useStore } from "../store";
import { Avatar } from "./Avatar";

/** Longest side of a stored expression image, in pixels. Portraits show at 96 px at most. */
const MAX_SIDE = 512;

/**
 * Extra portraits for a character, each with the name the model writes to
 * pick it. Adding a file whose name matches an existing expression replaces
 * that expression's image.
 */
export function ExpressionsField({ value, characterName, onChange }: { value: Expression[]; characterName: string; onChange: (next: Expression[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const replaceAt = useRef<number | null>(null);
  const { setError } = useStore.getState();

  const counts = new Map<string, number>();
  for (const e of value) {
    const k = normalizeExpressionName(e.name);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const at = replaceAt.current;
    replaceAt.current = null;
    const next = [...value];
    const tooBig: string[] = [];
    let full = 0;
    let images: File[];
    try {
      images = await expandZips(Array.from(files), at === null);
    } catch (err) {
      setError(`Couldn't read that zip: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (!images.length) {
      setError("No PNG, JPEG, WebP or GIF images found there.");
      return;
    }
    for (const file of images) {
      if (file.size > 8 * 1024 * 1024) {
        tooBig.push(file.name);
        continue;
      }
      const image = await shrink(file);
      if (at !== null && next[at]) {
        next[at] = { ...next[at]!, image };
        break;
      }
      const name = expressionNameFromFile(file.name, characterName);
      const same = name ? next.findIndex((e) => normalizeExpressionName(e.name) === name) : -1;
      if (same >= 0) next[same] = { ...next[same]!, image };
      else if (next.length < MAX_EXPRESSIONS) next.push({ name, image });
      else full++;
    }
    onChange(next);
    if (tooBig.length) setError(`Skipped ${tooBig.join(", ")}: over 8 MB.`);
    else if (full) setError(`A character can have up to ${MAX_EXPRESSIONS} expressions, so ${full} ${full === 1 ? "image was" : "images were"} left out.`);
  };

  const pick = (index: number | null) => {
    replaceAt.current = index;
    if (input.current) {
      input.current.multiple = index === null;
      input.current.click();
    }
  };

  return (
    <div className="field expressions">
      <div className="field-head">
        <span>Expressions</span>
        <button className="small-btn" onClick={() => pick(null)} disabled={value.length >= MAX_EXPRESSIONS}>
          Add images
        </button>
      </div>
      <p className="field-note">
        Extra portraits, such as smug, angry or blushing. With each reply the model picks one by name, and it shows beside that reply. When it picks none, or a name that isn't here, the main portrait shows. Images are named after their files, so <code>angry.png</code> becomes "angry". A zip of images, such as a SillyTavern expression pack, works too.
      </p>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,.zip,application/zip"
        hidden
        onChange={(e) => {
          void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      {value.length > 0 && (
        <ul className="expression-grid">
          {value.map((e, i) => {
            const key = normalizeExpressionName(e.name);
            const problem = !key ? "Give it a name" : (counts.get(key) ?? 0) > 1 ? "Name used twice; the first one wins" : "";
            return (
              <li key={i} className="expression-tile">
                <button className="avatar-btn" onClick={() => pick(i)} title="Change image">
                  <Avatar src={e.image} name={e.name || "?"} size={64} />
                </button>
                <input
                  value={e.name}
                  maxLength={EXPRESSION_NAME_LIMIT}
                  aria-label={`Expression ${i + 1} name`}
                  placeholder="name"
                  className={problem ? "invalid" : ""}
                  title={problem || undefined}
                  onChange={(ev) => onChange(value.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))}
                />
                {problem && <span className="field-note warn">{problem}</span>}
                <button className="ghost icon remove" aria-label={`Remove ${e.name || "expression"}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Swaps any zip for the images inside it, named after their files. Mac zips'
 * hidden __MACOSX copies are left out. With `allowZip` off (replacing one
 * image), zips are ignored.
 */
async function expandZips(files: File[], allowZip: boolean): Promise<File[]> {
  const out: File[] = [];
  for (const file of files) {
    const looksZip = /\.zip$/i.test(file.name) || file.type === "application/zip";
    if (!looksZip) {
      if (imageType(file.name) || file.type.startsWith("image/")) out.push(file);
      continue;
    }
    if (!allowZip) continue;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isZip(bytes)) throw new Error(`${file.name} isn't a zip file.`);
    for (const entry of readZip(bytes)) {
      const base = entry.name.split("/").pop() ?? "";
      const type = imageType(base);
      if (!type || base.startsWith(".") || entry.name.startsWith("__MACOSX/")) continue;
      out.push(new File([(await entry.read()) as BlobPart], base, { type }));
    }
  }
  return out;
}

/** Scales an image down to MAX_SIDE so the library stays small. Falls back to the file as-is. */
async function shrink(file: File): Promise<string> {
  const original = () => file.arrayBuffer().then((b) => bytesToDataUrl(new Uint8Array(b), file.type || "image/png"));
  if (file.type === "image/gif") return original();
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1) {
      bitmap.close();
      return original();
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    // WebP keeps transparency and stays small; browsers without it fall back to PNG.
    return canvas.toDataURL("image/webp", 0.9);
  } catch {
    return original();
  }
}
