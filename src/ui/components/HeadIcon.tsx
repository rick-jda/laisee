import { useEffect, useState, type CSSProperties } from "react";
import type { Lighting } from "../../core/lighting";
import { headCrop, headPlacement, type HeadCrop, type SpriteFrame } from "../../core/framing";
import { useRelit } from "../relight";

/**
 * The style that fills a square icon with one head square of a picture (see
 * core/framing headCrop): the picture scaled so the square is as tall as the
 * icon, lifted so the square's top is the icon's top, and shifted so the
 * square's middle is the icon's middle. Goes with the .head-picture class.
 */
export function headPictureStyle(h: HeadCrop): CSSProperties {
  const at = headPlacement(h);
  return { height: `${at.height * 100}%`, top: `${at.top * 100}%`, transform: `translateX(${at.shift * 100}%)` };
}

/** One picture in the icon: the latest on top, the one it replaced fading out under it. */
interface Layer {
  id: number;
  src: string;
  /** The sprite picture it was cut from, before lighting. */
  image: string;
  head: HeadCrop;
}

let layerIds = 0;
const headKey = (h: HeadCrop) => `${h.x},${h.y},${h.size}`;

/**
 * The speaker head icon: a small portrait of whoever is speaking, cut from
 * their sprite as it stands now (the same mood variant and Form as their
 * figure), relit for the location like the sprites, and crossfading at the
 * sprite fade speed when the picture or the speaker changes. It's the
 * fallback for a speaker the stage has no room for, and it names who's
 * talking in text that shows no names. Shown in RPG mode only (the Visual
 * Novel box has none).
 *
 * Only the picture and its framing go in, so a later Vertical mode can stand
 * it wherever its own text box is.
 */
export function HeadIcon({
  name,
  image,
  frame,
  light,
  fadeMs,
  className = "",
}: {
  name: string;
  image: string;
  /** The picture's framing; its head square, else the top third of what the stage shows. */
  frame: SpriteFrame | null | undefined;
  light: Lighting | null;
  fadeMs: number;
  className?: string;
}) {
  const lit = useRelit(image, light);
  const ready = image && !lit.busy ? lit.src : "";
  const head = headCrop(frame);
  const cut = headKey(head);
  const [layers, setLayers] = useState<Layer[]>([]);

  useEffect(() => {
    if (!ready) return;
    const top = layers[layers.length - 1];
    if (top && top.src === ready && headKey(top.head) === cut) return;
    // The same picture relit, or cut another way: swap at once, as the stage does for a relight.
    if (top && top.image === image) {
      setLayers((l) => [...l.slice(0, -1), { ...top, src: ready, head }]);
      return;
    }
    let live = true;
    const next = new Image();
    next.src = ready;
    // Wait until the new picture can be drawn, so the fade never shows an empty icon.
    void next
      .decode()
      .catch(() => undefined)
      .then(() => {
        if (!live) return;
        const id = ++layerIds;
        const layer = { id, src: ready, image, head };
        if (!fadeMs) {
          setLayers([layer]);
          return;
        }
        // Keep only the picture showing now to fade out under the new one.
        setLayers((l) => [...l.slice(-1), layer]);
        setTimeout(() => setLayers((l) => l.filter((x) => x.id >= id)), fadeMs + 50);
      });
    return () => {
      live = false;
    };
    // head is read through cut, which changes with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, cut, image, fadeMs]);

  return (
    <div className={`head-icon ${className}`} role="img" aria-label={name} title={name} style={{ "--vn-fade": `${fadeMs}ms` } as CSSProperties}>
      {layers.map((l, i) => {
        const newest = i === layers.length - 1;
        // The very first picture just appears; after that a new one fades in over the old.
        const motion = !fadeMs ? "" : newest ? (layers.length > 1 ? "in" : "") : "out";
        return <img key={l.id} className={`head-picture ${motion}`} src={l.src} alt="" draggable={false} style={headPictureStyle(l.head)} />;
      })}
    </div>
  );
}
