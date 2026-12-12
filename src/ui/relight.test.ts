import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// relight.ts paints onto a canvas, loads pictures through Image and hands out
// blob URLs; the suite runs in the node environment, so all three are stubbed
// here. The module is re-imported per test (vi.resetModules) so its
// module-level cache never leaks between tests.

const SRC = "data:image/png;base64,AA=="; // short enough for keyOf to use verbatim
const SIDE = 2;

// Mirrors relight.ts's (unexported) keyOf for short sources:
// `${brightness}|${warmth}|${maxSide}|${tag}` with tag = src.
const key = (brightness: number) => `${brightness}|0|${SIDE}|${SRC}`;

const created: string[] = [];
const revoked: string[] = [];
let blobN = 0;

class FakeURL extends URL {
  static createObjectURL(_blob: Blob): string {
    const url = `blob:fake/${++blobN}`;
    created.push(url);
    return url;
  }
  static revokeObjectURL(url: string): void {
    revoked.push(url);
  }
}

class FakeImage {
  naturalWidth = 2;
  naturalHeight = 2;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  #src = "";
  get src(): string {
    return this.#src;
  }
  set src(v: string) {
    this.#src = v;
    queueMicrotask(() => this.onload?.());
  }
}

function fakeCanvas() {
  return {
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage: () => {},
      getImageData: () => ({ data: new Uint8ClampedArray(64) }),
      putImageData: () => {},
    }),
    toBlob: (cb: (blob: Blob | null) => void) => {
      cb(new Blob(["x"]));
    },
  };
}

beforeEach(() => {
  created.length = 0;
  revoked.length = 0;
  blobN = 0;
  vi.resetModules();
  vi.stubGlobal("URL", FakeURL);
  vi.stubGlobal("Image", FakeImage);
  vi.stubGlobal("document", { createElement: () => fakeCanvas() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const freshRelight = () => import("./relight");

describe("relight blob URL lifecycle", () => {
  it("holds an evicted picture's URL until the last display lets go", async () => {
    const { relight, setShown } = await freshRelight();
    const urls: string[] = [];
    for (let b = 0; b < 16; b++) urls.push(await relight(SRC, { brightness: b, warmth: 0 }, SIDE));
    setShown(key(0), true); // the player is looking at the first variant
    urls.push(await relight(SRC, { brightness: 16, warmth: 0 }, SIDE)); // the 17th pushes key 0 out
    // Evicted while displayed: the URL is parked, not revoked.
    expect(revoked).not.toContain(urls[0]);
    setShown(key(0), false); // the player looks away
    expect(revoked).toContain(urls[0]); // only now is it let go
    // Letting go again must not revoke twice.
    setShown(key(0), false);
    expect(revoked.filter((u) => u === urls[0])).toHaveLength(1);
  });

  it("revokes an evicted picture nobody displays, once its promise settles", async () => {
    const { relight } = await freshRelight();
    const urls: string[] = [];
    for (let b = 0; b < 16; b++) urls.push(await relight(SRC, { brightness: b, warmth: 0 }, SIDE));
    urls.push(await relight(SRC, { brightness: 16, warmth: 0 }, SIDE)); // evicts key 0, nobody displays it
    // No arbitrary delay any more: the revoke lands when the promise resolves.
    await vi.waitFor(() => expect(revoked).toContain(urls[0]));
    expect(revoked).toHaveLength(1);
  });

  it("serves cache hits and reorders so a re-hit key is evicted last", async () => {
    const { relight } = await freshRelight();
    const urls: string[] = [];
    for (let b = 0; b < 16; b++) urls.push(await relight(SRC, { brightness: b, warmth: 0 }, SIDE));
    const again = await relight(SRC, { brightness: 0, warmth: 0 }, SIDE);
    expect(again).toBe(urls[0]); // a hit hands back the very same URL…
    expect(created).toHaveLength(16); // …without painting a new one
    urls.push(await relight(SRC, { brightness: 16, warmth: 0 }, SIDE)); // 17 distinct keys
    await vi.waitFor(() => expect(revoked).toContain(urls[1]));
    // The re-hit first key went to the back of the line, not the front.
    expect(revoked).not.toContain(urls[0]);
  });
});