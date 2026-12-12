/**
 * Reads a server-sent events stream and yields each event's data payload.
 * Multi-line data fields are joined with newlines; comments and other fields are ignored.
 */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  // Text not yet ending in a line break, and the lines of the event being read.
  let pending = "";
  let event: string[] = [];
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
      // Lines end in \n, \r\n or \r. Each complete line is read once; a \r at the very
      // end waits for the next chunk, which may start with the \n that belongs to it.
      let from = 0;
      const re = /\r\n|\n|\r(?!$)/g;
      for (let m = re.exec(pending); m; m = re.exec(pending)) {
        const line = pending.slice(from, m.index);
        from = m.index + m[0].length;
        if (line === "") {
          const data = eventData(event);
          event = [];
          if (data !== null) yield data;
        } else event.push(line);
      }
      pending = pending.slice(from);
      if (done) {
        // The stream ended: whatever is left (a last line with no break, a lone \r) closes the event.
        const last = pending.replace(/\r$/, "");
        if (last) event.push(last);
        const data = eventData(event);
        if (data !== null) yield data;
        finished = true;
        return;
      }
    }
  } finally {
    // Stop the download if the consumer bailed out early.
    if (!finished) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function eventData(lines: string[]): string | null {
  const data = lines
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).replace(/^ /, ""));
  return data.length ? data.join("\n") : null;
}
