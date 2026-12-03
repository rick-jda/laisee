// A stand-in for Draw Things' HTTP API server, for trying LAISEE's picture making without a Mac.
// It answers GET / with settings like Draw Things does, and /sdapi/v1/txt2img and /img2img with a
// plain PNG: a coloured face whose colour comes from the seed and whose mouth follows the prompt
// (smiling, frowning or flat), so kept and redrawn pictures can be told apart. A prompt for a place
// ("scenery") gets a wide landscape instead: sky and hills coloured by the seed, with a big tree when
// a tree is in the foreground of the prompt and a river when water is.
// Usage: node scripts/fake-drawthings.mjs [port]   (default 7860, Draw Things' port)
// Set FAKE_DT_LOG=path to save each request's body there (init_images shortened), to check what LAISEE sent.
// Set FAKE_DT_DELAY=ms to make each picture take that long (default 800).
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { deflateSync } from "node:zlib";

const port = Number(process.argv[2] ?? 7860);
const delay = Number(process.env.FAKE_DT_DELAY ?? 800);
const W = 256;
const H = 384;

function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/** A simple face: background from the seed, skin circle, two eyes, a mouth shaped by the mood. */
function picture(seed, prompt) {
  const bg = hsl(seed % 360, 0.45, 0.55);
  const skin = [240, 205, 170];
  const dark = [40, 30, 30];
  const mood = /happy|smil|grin|joy|laugh/i.test(prompt) ? 1 : /angry|sad|frown|cry|upset|miser/i.test(prompt) ? -1 : 0;
  const cx = W / 2;
  const cy = H / 2 - 20;
  const r = 80;
  const rows = [];
  for (let y = 0; y < H; y++) {
    const row = Buffer.alloc(1 + W * 3);
    for (let x = 0; x < W; x++) {
      let c = bg;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < r * r) c = skin;
      for (const ex of [cx - 28, cx + 28]) if ((x - ex) ** 2 + (y - (cy - 18)) ** 2 < 64) c = dark;
      const my = cy + 35 - mood * ((dx * dx) / 160);
      if (Math.abs(dx) < 34 && Math.abs(y - my) < 3) c = dark;
      row[1 + x * 3] = c[0];
      row[2 + x * 3] = c[1];
      row[3 + x * 3] = c[2];
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]).toString("base64");
}

/** A simple landscape: sky, hills, and a tree or a river when the prompt asks for one. */
function scenery(seed, prompt) {
  const w = 384;
  const h = 256;
  const sky = hsl((seed % 60) + 190, 0.55, 0.72);
  const hill = hsl((seed % 80) + 90, 0.4, 0.38);
  const ground = hsl((seed % 80) + 100, 0.35, 0.28);
  const trunk = [92, 64, 40];
  const leaves = [46, 110, 56];
  const water = [70, 130, 190];
  const tree = /(tree|oak)[^,]* in the foreground/i.test(prompt);
  const river = /(river|stream|water|lake)[^,]* in the foreground/i.test(prompt);
  const rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x++) {
      const horizon = 150 + 18 * Math.sin(x / 40 + (seed % 7));
      let c = y < horizon ? sky : y < 190 ? hill : ground;
      if (river && y > 175 && Math.abs(x - 190 - (y - 175) * 1.6) < 14 + (y - 175) * 0.5) c = water;
      if (tree) {
        if (Math.abs(x - 190) < 14 && y > 110 && y < 230) c = trunk;
        if ((x - 190) ** 2 / 1.6 + (y - 90) ** 2 < 70 * 70 && y < 150) c = leaves;
      }
      row[1 + x * 3] = c[0];
      row[2 + x * 3] = c[1];
      row[3 + x * 3] = c[2];
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]).toString("base64");
}

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    if (req.method === "GET" && (req.url === "/" || req.url === "")) {
      return send(res, 200, { model: "fake_drawthings_v1.ckpt", width: W, height: H, steps: 8, seed: -1, sampler: "DPM++ 2M Karras" });
    }
    if (req.method === "POST" && /^\/sdapi\/v1\/(txt2img|img2img)$/.test(req.url ?? "")) {
      let body;
      try {
        body = JSON.parse(raw || "{}");
      } catch {
        return send(res, 400, { error: "bad json" });
      }
      if (process.env.FAKE_DT_LOG) {
        const logged = { path: req.url, ...body, init_images: body.init_images?.map((s) => `${String(s).slice(0, 24)}… (${String(s).length} chars)`) };
        writeFileSync(process.env.FAKE_DT_LOG, JSON.stringify(logged, null, 2));
      }
      const seed = Number.isInteger(body.seed) && body.seed >= 0 ? body.seed : Math.floor(Math.random() * 1e9);
      setTimeout(() => send(res, 200, { images: [(/scenery/i.test(String(body.prompt)) ? scenery : picture)(seed, String(body.prompt ?? ""))] }), delay);
      return;
    }
    send(res, 404, { error: "not found" });
  });
}).listen(port, "127.0.0.1", () => console.log(`Fake Draw Things on http://127.0.0.1:${port}`));
