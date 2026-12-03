import { useEffect, useRef, useState } from "react";

/** How long one picture takes to fade into the next, in ms (matches the CSS animation). */
const FADE_MS = 450;

/**
 * The current location's picture behind the chat. It sits outside the
 * scrolling messages, so it stays put while the chat scrolls, and fades from
 * one picture to the next when the location or its variant changes.
 * `strength` is how strongly the picture shows over the page colour, which
 * acts as the scrim that keeps text readable.
 */
export function SceneBackdrop({ image, strength }: { image: string; strength: number }) {
  // The picture being faded out, kept for one fade after the image changes.
  const [leaving, setLeaving] = useState<string>("");
  const last = useRef(image);
  useEffect(() => {
    if (last.current === image) return;
    setLeaving(last.current);
    last.current = image;
    const t = setTimeout(() => setLeaving(""), FADE_MS + 50);
    return () => clearTimeout(t);
  }, [image]);

  if (!image && !leaving) return null;
  return (
    <div className="scene-backdrop" aria-hidden="true" style={{ opacity: strength }}>
      {leaving && <img key={`out:${leaving.slice(-32)}`} className={`backdrop-layer ${image ? "" : "fade-out"}`} src={leaving} alt="" />}
      {image && <img key={`in:${image.slice(-32)}:${image.length}`} className={`backdrop-layer ${leaving ? "fade-in" : ""}`} src={image} alt="" />}
    </div>
  );
}
