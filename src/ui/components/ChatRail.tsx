import { useEffect, useState, type RefObject } from "react";
import { messageText } from "../../db/repo";
import type { Message } from "../../db/repo";
import type { MemoryView } from "../memory";
import { shortTokens, usageParts } from "../memory";
import { contextAdvice } from "../../core/adapters/contextSize";
import { useStore } from "../store";

/**
 * A column of tick marks beside the chat, one per message, in place of a
 * scroll bar. Click a tick to jump to its message. Ticks for the messages on
 * screen are darker; the red tick is the oldest message the model still
 * remembers, and the faint ticks above it are out of its view.
 */
export function ChatRail({
  messages,
  scroller,
  memory,
  names,
}: {
  messages: Message[];
  scroller: RefObject<HTMLDivElement | null>;
  memory: MemoryView | null;
  names: { user: string; char: string };
}) {
  const [visible, setVisible] = useState<Set<string>>(new Set());
  const [tip, setTip] = useState<{ i: number; top: number } | null>(null);
  const hover = tip?.i ?? null;

  // Follow which messages are on screen.
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const shown = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.msgId!;
          if (e.isIntersecting) shown.add(id);
          else shown.delete(id);
        }
        setVisible(new Set(shown));
      },
      { root },
    );
    root.querySelectorAll<HTMLElement>("[data-msg-id]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [scroller, messages.length, messages[0]?.id]);

  if (messages.length < 2) return null;

  const memoryIdx = memory?.firstInMemoryId ? messages.findIndex((m) => m.id === memory.firstInMemoryId) : -1;
  const jump = (id: string) => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-msg-id="${CSS.escape(id)}"]`);
    // The memory line sits just above the first message in memory; bring both into view.
    const target = id === memory?.firstInMemoryId ? (el?.previousElementSibling as HTMLElement | null) ?? el : el;
    target?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const hovered = hover !== null ? messages[hover] : null;

  return (
    <nav className="chat-rail" aria-label="Jump to a message" onMouseLeave={() => setTip(null)}>
      <div className="ticks">
        {messages.map((m, i) => {
          const isMemory = i === memoryIdx;
          const forgotten = memoryIdx > 0 ? i < memoryIdx : !!memory?.noneInMemory;
          const who = m.role === "user" ? names.user : names.char;
          return (
            <button
              key={m.id}
              tabIndex={-1}
              className={`tick ${m.role} ${visible.has(m.id) ? "seen" : ""} ${forgotten ? "forgotten" : ""} ${isMemory ? "memory" : ""}`}
              aria-label={`Message ${i + 1}, ${who}${isMemory ? ", where the model's memory starts" : forgotten ? ", out of the model's memory" : ""}`}
              onMouseEnter={(e) => setTip({ i, top: e.currentTarget.offsetTop + e.currentTarget.offsetHeight / 2 })}
              onClick={() => jump(m.id)}
            >
              <span />
            </button>
          );
        })}
      </div>
      {hovered && hover !== null && (
        <div className="rail-tip" style={{ top: tip!.top }} role="tooltip">
          {hover === memoryIdx && <div className="rail-tip-memory">The model's memory starts here</div>}
          {hover < memoryIdx && <div className="rail-tip-forgotten">Out of the model's memory</div>}
          <strong>{hovered.role === "user" ? names.user : names.char}</strong>
          <span>{preview(messageText(hovered))}</span>
        </div>
      )}
    </nav>
  );
}

function preview(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 90 ? `${flat.slice(0, 88)}…` : flat || "(empty)";
}

/** "6.1k / 8k" with a thin bar showing what fills the model's context; opens the prompt inspector. */
export function ContextMeter({ memory, onOpen }: { memory: MemoryView | null; onOpen: () => void }) {
  const server = useStore((s) => (s.activeProfileId ? (s.serverContext[s.activeProfileId] ?? null) : null));
  if (!memory) return null;
  const advice = contextAdvice(memory.prompt.contextSize, server);
  const warn = advice?.level === "high";
  const p = memory.prompt;
  const parts = usageParts(p);
  const size = Math.max(1, p.contextSize);
  const pct = (n: number) => `${Math.min(100, (n / size) * 100)}%`;
  const used = parts.setup + parts.history;
  const out = p.historyTotal - p.historyIncluded;
  const title = [
    `If the model replied now (approximate tokens, of ${p.contextSize.toLocaleString()}):`,
    `Setup, character and cards: ${parts.setup.toLocaleString()}`,
    `Chat history: ${parts.history.toLocaleString()} (${p.historyIncluded} of ${p.historyTotal} messages)`,
    `Kept free for the reply: ${parts.reply.toLocaleString()}`,
    ...(advice && advice.level !== "ok" ? [`${advice.text} Change it under Settings.`] : []),
    out > 0 ? `${out} older ${out === 1 ? "message is" : "messages are"} out of the model's memory.` : "Every message fits.",
    "Click for the full breakdown.",
  ].join("\n");
  return (
    <button className={`context-meter ${warn ? "warn" : ""}`} onClick={onOpen} title={title} aria-label={`Context: about ${used.toLocaleString()} of ${p.contextSize.toLocaleString()} tokens used. Open the prompt inspector.`}>
      <span className="meter-text">
        {warn && "⚠ "}
        {shortTokens(used)} / {shortTokens(p.contextSize)}
      </span>
      <span className="meter-bar" aria-hidden="true">
        <span className="seg setup" style={{ width: pct(parts.setup) }} />
        <span className="seg history" style={{ width: pct(parts.history) }} />
        <span className="seg free" style={{ width: pct(parts.free) }} />
        <span className="seg reply" style={{ width: pct(parts.reply) }} />
      </span>
    </button>
  );
}
