import { useEffect, useState, type CSSProperties } from "react";

/** How long one picture takes to fade into the next, in ms (matches the CSS animation). */
const FADE_MS = 450;
/** The directions a drifting (Ken Burns) picture can pan in; each picture gets one of them. */
const DRIFTS = ["drift-a", "drift-b", "drift-c", "drift-d"];

/**
 * The current location's picture behind the chat. It sits outside the
 * scrolling messages, so it stays put while the chat scrolls, and fades from
 * one picture to the next when the location or its variant changes.
 * `strength` is how strongly the picture shows over the page colour, which
 * acts as the scrim that keeps text readable.
 *
 * With `arrive` (a move on the Visual Novel stage), a new picture instead fades
 * in slowly over `arriveMs` and keeps drifting, slowly zooming and panning (the
 * Ken Burns effect), for as long as it stays.
 */
export function SceneBackdrop({ image, strength, arrive = false, arriveMs = 2200 }: { image: string; strength: number; arrive?: boolean; arriveMs?: number }) {
  // What's showing, the picture being faded out (kept for one fade), and the picture that arrived drifting.
  const [state, setState] = useState({ image, leaving: "", drift: arrive ? image : "" });
  if (state.image !== image) {
    // Worked out while drawing, so the new picture never shows for a moment before its fade starts.
    setState({ image, leaving: state.image, drift: arrive && image ? image : "" });
  }
  const { leaving, drift } = state;
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setState((s) => ({ ...s, leaving: "" })), FADE_MS + 50);
    return () => clearTimeout(t);
  }, [leaving]);

  if (!image && !leaving) return null;
  const drifting = !!image && drift === image;
  return (
    <div className="scene-backdrop" aria-hidden="true" style={{ opacity: strength, "--arrive-ms": `${arriveMs}ms` } as CSSProperties}>
      {leaving && <img key={`out:${leaving.slice(-32)}`} className={`backdrop-layer ${image ? "" : "fade-out"}`} src={leaving} alt="" />}
      {image && (
        <img
          key={`in:${image.slice(-32)}:${image.length}`}
          className={`backdrop-layer ${drifting ? `arrive ${DRIFTS[image.length % DRIFTS.length]}` : leaving ? "fade-in" : ""}`}
          src={image}
          alt=""
        />
      )}
    </div>
  );
}
