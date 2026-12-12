import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export type Handler = (req: IncomingMessage, body: string, res: ServerResponse) => void;

/** Starts a throwaway HTTP server on a random loopback port. */
export async function startServer(handler: Handler): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => handler(req, body, res));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Writes an OpenAI-style streaming reply, one chunk per piece of text. The
 *  optional finishReason adds the final chunk reporting why the server
 *  stopped ("length" = cut at max tokens, "stop" = finished on its own). */
export function streamReply(res: ServerResponse, pieces: string[], finishReason?: string): void {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  for (const piece of pieces) {
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
  }
  if (finishReason) {
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finishReason }] })}\n\n`);
  }
  res.end("data: [DONE]\n\n");
}
