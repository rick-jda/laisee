// A stand-in model server for trying LAISEE without a real model.
// It speaks the OpenAI-style API and Ollama's own /api/chat, and streams a canned reply.
// Usage: node scripts/fake-model.mjs [port]   (default 11434, Ollama's port)
// Set FAKE_MODEL_LOG=path to save each request's body there, to check what LAISEE sent.
// Travel cues from the location dropdown get a short travel reply naming the destination.
// Impersonate cues get a short player turn in asterisk style.
// It also answers LAISEE's background requests (chronicle notes, <<term>> cards and character's thoughts)
// the Draw Things look tags, and the Quick Campaign Creator's chat with plausible canned answers, so those features can be tried too.
// Characters with expressions get a <laisee-face> tag on each reply, cycling through their names.
// In RPG mode each reply ends with a <laisee-choices> block (every third one leaves it off, for the fallback).
// Characters with Forms on Auto switch to their first Form on the second reply, with a <laisee-form> tag.
// Set FAKE_MODEL_LONG=1 for replies several pages long in the Visual Novel and RPG views (typewriter, auto-advance).
// Pictures (OpenAI image_url parts or Ollama's images list) are accepted, and a reply to one says what it "sees".
// /api/show says the model can see pictures; set FAKE_MODEL_VISION=0 to make it a text-only model.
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
const thoughts = [
  "<laisee-inner>\nmood: Nervous\nthoughts: They didn't see the letter under the till. Keep smiling, Mira.\n</laisee-inner>",
  "<laisee-inner>\nmood: Scared\nthoughts: If the captain recognises me, it's over.\n</laisee-inner>",
];

/** RPG mode's options for the player, taking turns between two sets. */
const choiceSets = [
  ["I tell her the road was flooded.", "\"Then we'd better hurry.\"", "I ask what's under the till."],
  ["I break free and run for the gangplank.", "\"Let go of me!\"", "I keep my head down and look for the captain."],
];
function choicesFor(n) {
  return `<laisee-choices>\n${choiceSets[n % choiceSets.length].map((c, i) => `${i + 1}. ${c}`).join("\n")}\n</laisee-choices>`;
}

/** Thoughts for a character the player picked in the thoughts box. */
function pickedThoughts(who) {
  return `<laisee-inner>\nwho: ${who}\nmood: Wary\nthoughts: Nobody's looking at me yet. Good. I'll hear what they're planning before I say a word.\n</laisee-inner>`;
}

const chronicle = JSON.stringify({
  now: { time: "night, the storm still blowing", here: "the player and Mira on the harbor docks", things: "the ship's horn sounding; Mira has the tavern keys", condition: "both soaked", goal: "find out why the ship is leaving early", tension: "the dockhands won't say who paid them" },
  entries: [{ summary: "Dockhands dragged the player and Mira from the tavern to the harbor as the ship cast off.", kind: "move", importance: 2, keywords: ["harbor", "ship"], involves: ["Mira"] }],
  scene: { to: "The Harbor", cause: "story", reason: "dockhands dragged everyone to the docks", description: "Rain-slick docks where ships cast off at the horn." },
});
const quiet = JSON.stringify({ now: { time: "night, a storm outside", here: "the player and Mira in the tavern", goal: "get a room for the night" }, entries: [{ summary: "Mira told the player they were late; the others left for the harbor.", kind: "event", importance: 1, keywords: ["harbor"], involves: ["Mira"] }], scene: null });

// Quick Campaign Creator: proposes cards, and writes them once the player says yes.
const campaignCards = {
  first:
    "<laisee-card>\ntype: premise\ntitle: The Lantern Coast\ncontent:\nA cozy mystery in Gullhaven, a fishing village where the lighthouse has started blinking a pattern no one taught it. Gentle and curious in tone, with warm neighbours and small secrets.\n</laisee-card>\n\n" +
    "<laisee-card>\ntype: location\ntitle: The Drowned Bell\nkeywords: Drowned Bell, tavern\ncontent:\nGullhaven's harbour tavern: low beams, a peat fire, and a ship's bell over the door that rings by itself before storms.\n</laisee-card>",
  second:
    "<laisee-card>\ntype: npc\ntitle: Odile Marsh\nkeywords: Odile, keeper\ncontent:\nThe lighthouse keeper, seventy and sharp. She swears she hasn't touched the lamp's shutters in a week.\n</laisee-card>\n\n" +
    "<laisee-card>\ntype: opening\ncontent:\nRain taps the windows of the Drowned Bell. You've just set down your bag when the bell over the door rings, though no one has come in. Across the room, an old woman in an oilskin coat looks straight at you. \"You saw it too, didn't you,\" she says. \"The light.\"\n</laisee-card>",
};

function campaignAnswer(req) {
  const system = req.messages[0].content;
  const last = [...req.messages].reverse().find((m) => m.role === "user")?.content ?? "";
  if (system.includes("Sequel rules")) return sequelChatAnswer(system, last);
  const written = (system.match(/^\[(\w+)\] /gm) ?? []).length;
  if (/^(yes|yep|sure|ok|please|go ahead)/i.test(last.trim())) {
    if (written === 0) return `Here they are.\n\n${campaignCards.first}\n\nNext: a side character and an opening scene. I'd suggest Odile, the lighthouse keeper, meeting you in the tavern. Shall I write those?`;
    if (written < 4) return `Done.\n\n${campaignCards.second}\n\nThat's a premise, a starting place, a side character and an opening. You can press Create campaign, or add a main character first.`;
    return "Everything's written. Press Create campaign whenever you're ready.";
  }
  return "So you'd like something gentle and mysterious by the sea. Here's an idea:\n\n- **Premise:** Gullhaven, a fishing village whose lighthouse blinks a pattern no one taught it.\n- **Starting place:** the Drowned Bell, a harbour tavern whose bell rings before storms.\n\nShall I write these two cards?";
}

// Planning a sequel with Lacy: a time skip rewrites a carried character's details and the open threads; asking for an opening writes one.
function sequelChatAnswer(system, last) {
  const who = /^\[(?:main|player|side)_character, carried from "[^"]*"\] (.+)$/m.exec(system)?.[1] ?? "Wren";
  if (/opening|greeting|first message/i.test(last))
    return `Here's an opening that picks up after the gap.\n\n<laisee-card>\ntype: opening\ncontent:\nThree winters have passed since the night the bell rang under the water. The harbour has a new lighthouse now, and a new harbourmaster, but the debt you owe has not been forgotten: this morning a sealed letter was waiting for you at the Drowned Bell.\n</laisee-card>\n\nAnything else to change, or shall we create the sequel?`;
  if (/year|later|time|skip/i.test(last))
    return `Three years later, then. I've moved ${who} on to match, and trimmed the threads that would have faded by now.\n\n<laisee-card>\ntype: campaign_details\ntitle: ${who}\ncontent:\nThree years after the storm on the docks, ${who} runs a small salvage boat out of the harbour and has spent every spare coin trying to find out who rang the drowned bell.\n</laisee-card>\n\n<laisee-card>\ntype: open_threads\ncontent:\n- Nobody knows who or what rang the bell under the water; ${who} is still looking.\n- The harbourmaster's favour is about to be called in.\n</laisee-card>\n\nWould you like an opening scene that bridges the three years?`;
  return "Happy to. Tell me what should be different: how much time has passed, where someone stands now, or which threads to drop or add.";
}

// Genre chat: asks one question, then writes a genre card, and rewrites it on feedback.
const weirdWest = (extra) =>
  "<laisee-card>\ntype: genre\ntitle: Weird west\ncontent:\n" +
  "Weird west. The frontier, where gunsmoke meets the uncanny and the land itself is haunted.\n" +
  "Tropes: drifters with pasts, cursed gold, preachers who know too much, towns with a secret, deals at the crossroads.\n" +
  "Conventions: the supernatural is real but rare and costly; guns help, but never against everything; the law is far away.\n" +
  "Tone and themes: dusty, eerie and morally grey; guilt, survival, the price of a new start.\n" +
  `Style: spare, sun-bleached prose; heat, dust, creaking wood and long silences; laconic dialogue.${extra ? " " + extra : ""}\n` +
  "Pacing: long, quiet rides broken by sudden showdowns; dread builds at night.\n" +
  "Stakes: a town, a soul, a debt; stories turn a simple job into a reckoning.\n" +
  "Avoid: cartoon cowboys, explaining the monsters, modern slang.\n</laisee-card>";

function genreAnswer(req) {
  const users = req.messages.filter((m) => m.role === "user");
  if (users.length <= 1) return "A weird west sounds great. Two quick questions:\n\n1. How dark should it get: **eerie and melancholy**, or **full horror**?\n2. Any touchstones, like a book, film or game it should feel like?";
  if (users.length === 2) return `Here's a first take: eerie rather than gory, with the supernatural kept rare.\n\n${weirdWest("")}\n\nWant more humour in it, or a harder edge? You can save it to your library from the right.`;
  return `Done, with a touch of gallows humour.\n\n${weirdWest("Dry gallows humour.")}\n\nSave it whenever you're happy with it.`;
}

/** Flattens OpenAI-style content parts to text, noting the pictures each turn carried. */
function flatten(req) {
  for (const m of req.messages ?? []) {
    if (Array.isArray(m.content)) {
      m.pictures = m.content.filter((p) => p.type === "image_url").length;
      m.content = m.content.filter((p) => p.type === "text").map((p) => p.text).join("\n");
    } else if (Array.isArray(m.images)) m.pictures = m.images.length;
  }
  return req;
}

function answerFor(body) {
  const req = flatten(JSON.parse(body || "{}"));
  const system = req.messages?.[0]?.content ?? "";
  if (system.startsWith("You are Lacy, LAISEE's genre assistant")) return genreAnswer(req);
  if (system.startsWith("You are Lacy")) return campaignAnswer(req);
  if (system.startsWith("You keep the chronicle")) return turn >= 2 ? chronicle : quiet;
  // Create sequel: one subject's campaign-specific details for the sequel.
  if (/^A roleplay story, ".*",? has ended, and a sequel/.test(system)) {
    const name = /^(?:Character|Card): (.*)$/m.exec(req.messages?.[1]?.content ?? "")?.[1] ?? "It";
    if (/\(nothing recorded\)/.test(req.messages?.[1]?.content ?? "") && !system.includes("main character") && !system.includes("the player plays")) return "NOTHING";
    return `${name} came through the night at the harbour changed: dragged from the tavern by dockhands as the ship cast off, ${name} now owes the harbourmaster a favour and no longer trusts the bell's warnings. That debt is still unpaid.`;
  }
  // Create sequel: the sequel's own recap, relationships and open threads.
  if (system.startsWith("You write the bridge between a finished roleplay story")) {
    if (system.includes('"Previously on…" recap'))
      return "Ash came to the harbour town looking for the bell that drowned with the old chapel. With Wren's help Ash found the map in the tavern cellar and slipped past the harbourmaster's men.\n\nThe night ended in a storm on the docks: the bell rang once beneath the water, the lighthouse went dark, and Ash was dragged aboard a departing ship owing the harbourmaster a favour.";
    if (system.includes("relationship ledger"))
      return "- Wren and Ash: Wren trusts Ash and owes Ash a debt for the rescue in the cellar.\n- Ash and the harbourmaster: Ash owes the harbourmaster a favour that has not been named yet.";
    return "- The bell rang once under the water; nobody knows who or what rang it.\n- Ash still owes the harbourmaster an unnamed favour.\n- Wren promised to find out who put out the lighthouse.";
  }
  if (system.startsWith("You write reference cards")) {
    const term = /Term: (.*)/.exec(req.messages?.[1]?.content ?? "")?.[1] ?? "it";
    return `${term} is a brass compass that points toward whatever its holder fears most. Mira keeps it behind the bar and won't say where she got it.`;
  }
  if (system.startsWith("You write the private inner thoughts")) {
    // A picked character ("who: Odile" in the format) gets thoughts of their own.
    const who = /\nwho: (?!their name)(.+)\n/.exec(system)?.[1];
    return who ? pickedThoughts(who) : thoughts[0];
  }
  if (system.startsWith("You suggest what the player")) return choicesFor(turn);
  if (system.startsWith("You turn a roleplay character card")) {
    const name = /Name: (.*)/.exec(req.messages?.[1]?.content ?? "")?.[1] ?? "They";
    return `${name} keeps the lighthouse on Gull Rock, a weathered woman in her forties with salt-grey hair and a heavy oilskin coat. She came to the coast after the wreck that took her brother, and she wants to learn who put out the light that night.`;
  }
  if (system.startsWith("You write prompts for an image generator") && system.includes("location card")) {
    return "ancient pine forest, mossy ground, tall dark trunks, mist between the trees, shafts of morning light, ferns";
  }
  if (system.startsWith("You write prompts for an image generator")) {
    return "woman in her late thirties, wiry build, weathered skin, dark hair tied back, sleeves rolled up, rope-burned hands, grey wool sweater";
  }
  // A move picked from the Scene pane's location dropdown: a short reply that takes everyone there.
  const lastTurn = req.messages?.at(-1)?.content ?? "";
  // Impersonate: the player's own next turn, in their voice, with a "Name:" label to be tidied away.
  const playerTurn = /\[Write (.+?)'s next turn/.exec(lastTurn);
  if (playerTurn) {
    const mood = /is feeling (\w+)/.exec(lastTurn)?.[1];
    const act = mood === "nervous" ? "*fidgets with the strap of my bag*" : "*shakes the rain off my coat and leans on the bar*";
    return `${playerTurn[1]}: ${act} "Flooded road, Mira. I came as fast as I could. Who's still here?"`;
  }
  // A picture with the player's last message: describe it, as a vision model would.
  if (req.messages?.at(-1)?.pictures) {
    turn++;
    return "Mira takes the picture from you and tilts it toward the lamp. \"A drawing of a woman with long hair, in soft colours,\" she says slowly. \"Where did you get this? I've seen that face before, down at the harbor.\"";
  }
  const travel = /^\[Scene change: .*? goes (?:from .*? )?to (.+?) now\./.exec(lastTurn)?.[1];
  const text = travel
    ? `You shoulder your pack and step out into the drizzle. Mira grabs her coat and falls in beside you, and the lane winds down past the net sheds until the roofs of ${travel} rise out of the mist.`
    : process.env.FAKE_MODEL_LONG
      ? Array(4).fill(story[turn % story.length]).join("\n\n")
      : story[turn % story.length];
  // With Character's Thoughts on, every other reply "forgets" the block, so the fallback gets tried too.
  const withThoughts = system.includes("## Inner thoughts") && turn % 2 === 0;
  // With expressions on the character, start with one of the listed names, taking turns.
  const faces = /chosen from this list: (.*?)\. Use exactly/.exec(system)?.[1]?.split(", ") ?? [];
  const face = faces.length ? `<laisee-face>${faces[turn % faces.length]}</laisee-face>\n` : "";
  // Forms on Auto: the instruction's own example tag switches form on every odd reply.
  const formTag = turn % 2 === 1 ? (/such as (<laisee-form>[^<]*<\/laisee-form>)/.exec(system)?.[1] ?? "") : "";
  const formLine = formTag ? `${formTag}\n` : "";
  // The thoughts box switched to someone: the format names them ("who: Odile").
  const picked = /\nwho: (?!their name)(.+)\n/.exec(system)?.[1];
  const block = picked ? pickedThoughts(picked) : thoughts[turn % thoughts.length];
  // RPG mode: options for the player's next move at the very end, except on every third reply,
  // which "forgets" them so the fallback gets tried too.
  const options = system.includes("## Choices") && turn % 3 !== 2 ? `\n\n${choicesFor(turn)}` : "";
  const reply = withThoughts ? `${formLine}${face}${text}\n\n${block}` : `${formLine}${face}${text}`;
  turn++;
  return reply + options;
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
  if (req.url === "/api/show" && req.method === "POST") {
    res.setHeader("Content-Type", "application/json");
    const vision = process.env.FAKE_MODEL_VISION !== "0";
    res.end(JSON.stringify({ capabilities: vision ? ["completion", "vision"] : ["completion"], model_info: { "general.architecture": "llama", "llama.context_length": 8192 } }));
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
    // Stop if LAISEE hangs up (the Stop button). Not req "close": that fires once the body is read.
    res.on("close", () => clearInterval(timer));
    return;
  }
  res.writeHead(404).end();
}).listen(port, "127.0.0.1", () => console.log(`Fake model server on http://127.0.0.1:${port}/v1`));
