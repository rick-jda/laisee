// A stand-in model server for trying LMRP without a real model.
// It speaks the OpenAI-style API and Ollama's own /api/chat, and streams a canned reply.
// Usage: node scripts/fake-model.mjs [port]   (default 11434, Ollama's port)
// Set FAKE_MODEL_LOG=path to save each request's body there, to check what LMRP sent.
// It also answers LMRP's background requests (chronicle notes and <<term>> cards)
// with plausible canned answers, so those features can be tried too.
// Set FAKE_MODEL_API_KEY=key to make it ask for that key, like a server started with --api-key.
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 11434);
const story = [
  "The tavern door creaks open and the smell of rain follows you in. " +
  "Mira looks up from behind the bar, one eyebrow raised. \"You're late,\" she says. \"The others already left for the harbor.\"",
  "A horn sounds from the docks. Before you can answer, two dockhands burst in, grab you both by the arms and hurry you out into the rain, down to the harbor where the ship is casting off.",
];
let turn = 0;

const chronicle = JSON.stringify({
  entries: [{ summary: "Dockhands dragged the player and Mira from the tavern to the harbor as the ship cast off.", kind: "move", importance: 2, keywords: ["harbor", "ship"], involves: ["Mira"] }],
  scene: { to: "The Harbor", cause: "story", reason: "dockhands dragged everyone to the docks", description: "Rain-slick docks where ships cast off at the horn." },
});
const quiet = JSON.stringify({ entries: [{ summary: "Mira told the player they were late; the others left for the harbor.", kind: "event", importance: 1, keywords: ["harbor"], involves: ["Mira"] }], scene: null });

function answerFor(body) {
  const req = JSON.parse(body || "{}");
  const system = req.messages?.[0]?.content ?? "";
  if (system.startsWith("You keep the chronicle")) return turn >= 2 ? chronicle : quiet;
  if (system.startsWith("You write reference cards")) {
    const term = /Term: (.*)/.exec(req.messages?.[1]?.content ?? "")?.[1] ?? "it";
    return `${term} is a brass compass that points toward whatever its holder fears most. Mira keeps it behind the bar and won't say where she got it.`;
  }
  return story[turn++ % story.length];
}

createServer((req, res) => {
  const key = process.env.FAKE_MODEL_API_KEY;
  if (key && req.headers.authorization !== `Bearer ${key}`) {
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message: "Invalid or missing API key" } }));
    return;
  }
  if (req.url === "/v1/models") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ data: [{ id: "fake-roleplay-7b" }, { id: "fake-storyteller-13b" }] }));
    return;
  }
  const native = req.url === "/api/chat";
  if ((req.url === "/v1/chat/completions" || native) && req.method === "POST") {
    let body = "";
    let timer;
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (process.env.FAKE_MODEL_LOG) writeFileSync(process.env.FAKE_MODEL_LOG, body);
      const reply = answerFor(body);
      res.writeHead(200, { "Content-Type": native ? "application/x-ndjson" : "text/event-stream" });
      const words = reply.split(/(?<= )/);
      let i = 0;
      timer = setInterval(() => {
        if (i < words.length) {
          const piece = words[i++];
          res.write(
            native
              ? JSON.stringify({ message: { role: "assistant", content: piece }, done: false }) + "\n"
              : `data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`,
          );
        } else {
          clearInterval(timer);
          res.end(native ? JSON.stringify({ message: { role: "assistant", content: "" }, done: true }) + "\n" : "data: [DONE]\n\n");
        }
      }, 40);
    });
    // Stop if LMRP hangs up (the Stop button). Not req "close": that fires once the body is read.
    res.on("close", () => clearInterval(timer));
    return;
  }
  res.writeHead(404).end();
}).listen(port, "127.0.0.1", () => console.log(`Fake model server on http://127.0.0.1:${port}/v1`));
