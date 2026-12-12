import { useEffect, useRef, useState } from "react";
import { isNeutral, lightingGains, type Lighting } from "../core/lighting";

/**
 * Relit sprites (see core/lighting), worked out once per picture and lighting
 * and kept as ready-made images, rather than filtered by the browser on every
 * repaint. An SVG filter on a full-size sprite is redrawn in software each
 * time anything near it repaints, which made the sliders lag; scaling the
 * pixels once on a canvas takes a few milliseconds and then costs nothing.
 *
 * See-through parts stay see-through: only red, green and blue are scaled,
 * never alpha.
 */

/** How many relit pictures are kept; older ones are let go. */
const KEEP = 16;
const cache = new Map<string, Promise<string>>();
/** How many displayed pictures point at each key's URL. */
const displayed = new Map<string, number>();
/** Evicted keys whose blob URL waits for the last display to let go (key -> url). */
const waiting = new Map<string, string>();

/** Revokes an evicted key's parked URL once nothing displays it any more. */
function dropIfUnseen(key: string): void {
  if (cache.has(key)) return;
  const url = waiting.get(key);
  if (url === undefined) return;
  waiting.delete(key);
  URL.revokeObjectURL(url);
}

/**
 * Marks a relit picture as displayed (or stops). While a key is displayed, its
 * eviction parks the blob URL instead of revoking it; the last let-go releases
 * it. Counting is per key, so several pictures sharing one entry are safe.
 */
export function setShown(key: string | null, shown: boolean): void {
  if (!key) return;
  const n = displayed.get(key) ?? 0;
  if (shown) {
    displayed.set(key, n + 1);
    return;
  }
  if (n <= 1) displayed.delete(key);
  else displayed.set(key, n - 1);
  if (!displayed.has(key)) dropIfUnseen(key);
}

function keyOf(src: string, light: Lighting, maxSide: number): string {
  // Long data: URLs are told apart by length and a sample, which is plenty for pictures in one session.
  const tag = src.length > 200 ? `${src.length}:${src.slice(0, 64)}:${src.slice(-64)}` : src;
  return `${light.brightness}|${light.warmth}|${maxSide}|${tag}`;
}

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't read the picture."));
    img.src = src;
  });
}

async function make(src: string, light: Lighting, maxSide: number): Promise<string> {
  const g = lightingGains(light);
  const img = await load(src);
  const scale = maxSide > 0 ? Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight)) : 1;
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return src;
  ctx.drawImage(img, 0, 0, w, h);
  if (g) {
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    const [gr, gg, gb] = g.gain;
    const lift = g.lift * 255;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] === 0) continue;
      px[i] = px[i]! * gr + lift;
      px[i + 1] = px[i + 1]! * gg + lift;
      px[i + 2] = px[i + 2]! * gb + lift;
    }
    ctx.putImageData(data, 0, 0);
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob ? URL.createObjectURL(blob) : src;
}

/** A picture relit, as an image URL. Neutral lighting with no shrinking gives the picture back as it is. */
export function relight(src: string, light: Lighting | null | undefined, maxSide = 0): Promise<string> {
  const l = light ?? { brightness: 0, warmth: 0 };
  if (!src || (isNeutral(l) && !maxSide)) return Promise.resolve(src);
  const key = keyOf(src, l, maxSide);
  let hit = cache.get(key);
  if (hit) {
    // Most recently used goes last.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  hit = make(src, l, maxSide).catch(() => src);
  cache.set(key, hit);
  while (cache.size > KEEP) {
    const [oldKey, old] = cache.entries().next().value as [string, Promise<string>];
    cache.delete(oldKey);
    // The URL is only safe to revoke once the picture is made *and* no
    // displayed picture points at it any more; a still-displayed key parks
    // its URL in `waiting` for the last setShown(key, false) to drop.
    void old.then((url) => {
      if (!url.startsWith("blob:")) return;
      if (displayed.get(oldKey)) waiting.set(oldKey, url);
      else URL.revokeObjectURL(url);
    });
  }
  return hit;
}

/** How long the sliders wait for a pause in dragging before relighting. */
const SETTLE_MS = 40;

/**
 * A picture relit for display. While a new lighting is being worked out the
 * last finished picture stays up and `busy` is true, so a "Relighting…" note
 * can show until it's done.
 */
export function useRelit(src: string, light: Lighting | null | undefined, maxSide = 0): { src: string; busy: boolean } {
  const b = light?.brightness ?? 0;
  const w = light?.warmth ?? 0;
  const plain = !src || (b === 0 && w === 0 && !maxSide);
  const [done, setDone] = useState<{ key: string; picture: string; url: string } | null>(null);
  const key = plain ? "" : keyOf(src, { brightness: b, warmth: w }, maxSide);
  const picture = keyOf(src, { brightness: 0, warmth: 0 }, maxSide);
  // Whichever key the picture on screen belongs to; null while plain or unset.
  const shownKey = useRef<string | null>(null);

  useEffect(() => {
    if (plain) return;
    let live = true;
    const t = setTimeout(() => {
      void relight(src, { brightness: b, warmth: w }, maxSide).then((url) => {
        if (live) setDone({ key, picture, url });
      });
    }, SETTLE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [plain, src, b, w, maxSide, key, picture]);

  // Display ref-counting: the URL on screen always belongs to done.key (both
  // the direct case and the `done.picture === picture` fallback show
  // done.url). Acquire the new key before releasing the old one so there is
  // never a moment where the shown URL is uncounted; unmount lets go too.
  useEffect(() => {
    const shown = plain || !done ? null : done.key;
    if (shown === shownKey.current) return;
    const prev = shownKey.current;
    shownKey.current = shown;
    if (shown) setShown(shown, true);
    if (prev) setShown(prev, false);
  }, [plain, done]);

  useEffect(
    () => () => {
      const prev = shownKey.current;
      shownKey.current = null;
      if (prev) setShown(prev, false);
    },
    [],
  );

  if (plain) return { src, busy: false };
  if (done?.key === key) return { src: done.url, busy: false };
  // Still working: keep showing the last result for this picture if there is one, else the picture as drawn.
  return { src: done?.picture === picture ? done.url : src, busy: true };
}
