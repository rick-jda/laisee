import type { FigureBox } from "../core/framing";

/** Most pixels across that are looked at; plenty to find a figure's edges. */
const SCAN = 256;
/** How opaque a pixel must be to count as part of the figure (of 255). */
const SOLID = 32;

/**
 * Finds the figure in a sprite picture by its see-through surroundings (see
 * core/framing autoFrame), with the picture's width over its height. Null
 * when the picture has no see-through background to tell the figure from, or
 * can't be read.
 */
export async function findFigure(src: string): Promise<{ box: FigureBox; aspect: number } | null> {
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = src;
  });
  if (!img || !img.naturalWidth || !img.naturalHeight) return null;
  const scale = Math.min(1, SCAN / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const box = boxFromAlpha((x, y) => data[(y * w + x) * 4 + 3]!, w, h);
  return box ? { box, aspect: img.naturalWidth / img.naturalHeight } : null;
}

/**
 * The figure's box from a picture's alpha, or null when it has no see-through
 * background. Rows and columns need a few solid pixels to count, so stray
 * specks and soft edges don't widen the box.
 */
export function boxFromAlpha(alpha: (x: number, y: number) => number, w: number, h: number): FigureBox | null {
  const rows = new Array<number>(h).fill(0);
  const cols = new Array<number>(w).fill(0);
  let clear = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (alpha(x, y) >= SOLID) {
        rows[y]!++;
        cols[x]!++;
      } else clear++;
    }
  // Almost nothing see-through: a plain background Auto can't see past.
  if (clear < w * h * 0.05) return null;
  const minRow = Math.max(2, Math.round(w * 0.015));
  const minCol = Math.max(2, Math.round(h * 0.015));
  const top = rows.findIndex((n) => n >= minRow);
  const left = cols.findIndex((n) => n >= minCol);
  if (top < 0 || left < 0) return null;
  const bottom = h - 1 - [...rows].reverse().findIndex((n) => n >= minRow);
  const right = w - 1 - [...cols].reverse().findIndex((n) => n >= minCol);
  return { left: left / w, right: (right + 1) / w, top: top / h, bottom: (bottom + 1) / h };
}
