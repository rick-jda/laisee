// A stand-in model server for trying LMRP without a real model.
// It speaks the same OpenAI-style API as Ollama and streams a canned reply.
// Usage: node scripts/fake-model.mjs [port]   (default 11434, Ollama's port)
// Set FAKE_MODEL_LOG=path to save each request's body there, to check what LMRP sent.
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 11434);
const reply =
  "The tavern door creaks open and the smell of rain follows you in. " +
  "Mira looks up from behind the bar, one eyebrow raised. \"You're late,\" she says. \"The others already left for the harbor.\"";

createServer((req, res) => {
  if (req.url === "/v1/models") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ data: [{ id: "fake-roleplay-7b" }, { id: "fake-storyteller-13b" }] }));
    return;
  }
  if (req.url === "/v1/chat/completions" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => process.env.FAKE_MODEL_LOG && writeFileSync(process.env.FAKE_MODEL_LOG, body));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const words = reply.split(/(?<= )/);
    let i = 0;
    const timer = setInterval(() => {
      if (i < words.length) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: words[i++] } }] })}\n\n`);
      } else {
        clearInterval(timer);
        res.end("data: [DONE]\n\n");
      }
    }, 40);
    // Stop if LMRP hangs up (the Stop button). Not req "close": that fires once the body is read.
    res.on("close", () => clearInterval(timer));
    return;
  }
  res.writeHead(404).end();
}).listen(port, "127.0.0.1", () => console.log(`Fake model server on http://127.0.0.1:${port}/v1`));
