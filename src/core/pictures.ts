/**
 * Pictures the player attaches to a message, for vision models (Gemma 3,
 * Qwen2.5-VL, LLaVA, Llama 3.2 Vision and others) to see.
 *
 * Pictures are kept as data URLs on the message. The prompt sends only the
 * newest few, since every picture costs hundreds of tokens and the model
 * reads it again on every turn; older ones become a short note in the text,
 * so the model still knows a picture was shown there.
 */

/** Most pictures on one message. */
export const MAX_PICTURES_PER_MESSAGE = 4;
/** Most pictures sent in one prompt: the newest ones. */
export const MAX_PICTURES_IN_PROMPT = 4;
/**
 * Rough tokens one picture takes in the context. Models differ (Gemma 3 uses
 * 256, LLaVA 576, Qwen2.5-VL grows with the picture's size, to about 1,300
 * for a 1024-pixel picture), so this errs on the generous side.
 */
export const PICTURE_TOKENS = 800;
/** Longest side, in pixels, pictures are scaled down to before they're kept. */
export const PICTURE_MAX_SIDE = 1024;

/** What an older picture, no longer sent, becomes in the text. */
export const PICTURE_SHOWN_EARLIER = "[{{user}} showed a picture here.]";
/** What a picture becomes when the model can't see pictures. */
export const PICTURE_NOT_SEEN = "[{{user}} showed a picture here, but you can't see it.]";

/** A message as the prompt sees it: its text and any pictures with it. */
export interface WithPictures {
  content: string;
  images?: string[];
}

/**
 * Keeps the newest `max` pictures across the history and turns older ones
 * into a note in their message's text. With `see` false (a model that can't
 * take pictures), every picture becomes a note. Messages without pictures
 * come back as they were.
 */
export function limitPictures<T extends WithPictures>(history: T[], { max = MAX_PICTURES_IN_PROMPT, see = true } = {}): T[] {
  let left = see ? max : 0;
  const out = history.slice();
  for (let i = out.length - 1; i >= 0; i--) {
    const m = out[i]!;
    if (!m.images?.length) continue;
    const keep = Math.max(0, Math.min(left, m.images.length));
    left -= keep;
    // The newest pictures of a message are the ones kept, so a long run of them shows its end.
    const kept = keep ? m.images.slice(m.images.length - keep) : [];
    const dropped = m.images.length - keep;
    const note = see ? PICTURE_SHOWN_EARLIER : PICTURE_NOT_SEEN;
    const notes = dropped ? Array(dropped).fill(note).join(" ") : "";
    const { images: _drop, ...rest } = m;
    out[i] = {
      ...rest,
      content: notes ? (m.content.trim() ? `${notes}\n${m.content}` : notes) : m.content,
      ...(kept.length ? { images: kept } : {}),
    } as T;
  }
  return out;
}

/** The tokens a message's pictures take. */
export function pictureTokens(m: { images?: string[] }): number {
  return (m.images?.length ?? 0) * PICTURE_TOKENS;
}

/** "data:image/jpeg;base64,AAAA" → "AAAA", as Ollama's API takes it. */
export function dataUrlBase64(url: string): string {
  const comma = url.indexOf(",");
  return url.startsWith("data:") && comma >= 0 ? url.slice(comma + 1) : url;
}

/** True for a data URL holding an image. */
export function isPictureDataUrl(url: string): boolean {
  return /^data:image\/[\w.+-]+;base64,/.test(url);
}

/**
 * Whether the connection's model can see pictures: true or false when its
 * server says, null when it can't tell (the attach button is offered then,
 * with a word of warning).
 */
export type VisionSupport = boolean | null;

type Turn = { role: string; content: string; images?: string[] };

/**
 * Turns for the OpenAI-style chat API: a turn with pictures carries its
 * content as a list of parts, text first, then each picture as an image_url.
 * Turns without pictures stay plain strings, which every server accepts.
 */
export function openAiMessages(turns: Turn[]): unknown[] {
  return turns.map(({ role, content, images }) =>
    images?.length
      ? { role, content: [...(content ? [{ type: "text", text: content }] : []), ...images.map((url) => ({ type: "image_url", image_url: { url } }))] }
      : { role, content },
  );
}

/** Turns for Ollama's /api/chat: pictures go in an images list, as bare base64. */
export function ollamaMessages(turns: Turn[]): unknown[] {
  return turns.map(({ role, content, images }) => (images?.length ? { role, content, images: images.map(dataUrlBase64) } : { role, content }));
}
