// Compares Real model check runs: reads every report's .json in a folder
// (from scripts/real-model-check.ts) and writes one Markdown table, a row per
// variant and context size, with the runs averaged.
// Usage: npx tsx scripts/model-check-summary.ts <folder> [out.md]
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Run {
  model: string;
  variant: string;
  context: number;
  run: string;
  replies: number;
  emptyReplies: number;
  secondsPerReply: number;
  promptTokens: number;
  repetition: number;
  chronicleRead: number;
  sheetsRead: number | null;
  probes: { after: number; ask: string; hit: boolean }[];
}

const dir = process.argv[2] ?? ".";
const out = process.argv[3] ?? "model-check-summary.md";

function jsonFiles(d: string): string[] {
  return readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    if (statSync(p).isDirectory()) return jsonFiles(p);
    return f.endsWith(".json") ? [p] : [];
  });
}

const runs: Run[] = jsonFiles(dir).flatMap((p) => {
  try {
    const r = JSON.parse(readFileSync(p, "utf8")) as Run;
    return r.variant && Array.isArray(r.probes) ? [r] : [];
  } catch {
    return [];
  }
});

const ORDER = ["off", "sheet", "lean", "lean-cap"];
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const groups = new Map<string, Run[]>();
for (const r of runs) {
  const key = `${r.variant}|${r.context}`;
  groups.set(key, [...(groups.get(key) ?? []), r]);
}
const keys = [...groups.keys()].sort((a, b) => {
  const [va, ca] = a.split("|");
  const [vb, cb] = b.split("|");
  return Number(cb) - Number(ca) || ORDER.indexOf(va!) - ORDER.indexOf(vb!);
});

const pct = (x: number) => `${Math.round(100 * x)}%`;
const lines = [
  "# Real model check: what the Right now sheet can stand in for",
  "",
  `${runs.length} runs${runs[0] ? ` with ${runs[0].model}` : ""}. Each row averages its runs. Probes are questions with fixed answers asked at turns 6, 9 and 12 (higher is better); repetition is the share of four-word runs a reply reuses from earlier replies (lower is better).`,
  "",
  "| Variant | Context | Runs | Probes right | Prompt tokens / turn | Seconds / reply | Repetition | Sheet read | Chronicle read |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ...keys.map((k) => {
    const g = groups.get(k)!;
    const asked = g.reduce((n, r) => n + r.probes.length, 0);
    const right = g.reduce((n, r) => n + r.probes.filter((p) => p.hit).length, 0);
    const sheets = g.map((r) => r.sheetsRead).filter((x): x is number => x !== null);
    return `| ${g[0]!.variant} | ${g[0]!.context} | ${g.length} | ${asked ? `${right}/${asked} (${pct(right / asked)})` : "-"} | ${Math.round(mean(g.map((r) => r.promptTokens)))} | ${mean(g.map((r) => r.secondsPerReply)).toFixed(1)} | ${(100 * mean(g.map((r) => r.repetition))).toFixed(1)}% | ${sheets.length ? pct(mean(sheets)) : "-"} | ${pct(mean(g.map((r) => r.chronicleRead)))} |`;
  }),
  "",
  "## Probes by question",
  "",
  "| Question | " + keys.map((k) => k.replace("|", " @ ")).join(" | ") + " |",
  "| --- | " + keys.map(() => "---").join(" | ") + " |",
  ...[...new Set(runs.flatMap((r) => r.probes.map((p) => `${p.after}|${p.ask}`)))].map((q) => {
    const [after, ask] = [q.slice(0, q.indexOf("|")), q.slice(q.indexOf("|") + 1)];
    const cells = keys.map((k) => {
      const ps = groups.get(k)!.flatMap((r) => r.probes.filter((p) => String(p.after) === after && p.ask === ask));
      return ps.length ? `${ps.filter((p) => p.hit).length}/${ps.length}` : "-";
    });
    return `| Turn ${after}: ${ask.replace(/\|/g, "/")} | ${cells.join(" | ")} |`;
  }),
  "",
];
writeFileSync(out, lines.join("\n"));
console.log(lines.join("\n"));
