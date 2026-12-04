import { Fragment, type ReactNode } from "react";
import { splitHalfOpen } from "../../core/expressions";

/**
 * Shows roleplay text the way players write it: *actions* in italics and
 * **emphasis** in bold. Everything else is plain text; no HTML is ever
 * interpreted, so a reply can't inject markup. With `loose`, a half-open
 * action the player typed ("*shakes head") is in italics too, without its
 * lone asterisk, as the mood reader treats it.
 */
export function RichText({ text, loose = false }: { text: string; loose?: boolean }) {
  const parts: ReactNode[] = [];
  const pattern = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  const plain = (t: string) => {
    if (!loose) return void parts.push(<Fragment key={key++}>{t}</Fragment>);
    for (const run of splitHalfOpen(t)) parts.push(run.action ? <em key={key++}>{run.text}</em> : <Fragment key={key++}>{run.text}</Fragment>);
  };
  while ((m = pattern.exec(text))) {
    if (m.index > last) plain(text.slice(last, m.index));
    parts.push(m[1] !== undefined ? <strong key={key++}>{m[1]}</strong> : <em key={key++}>{m[2]}</em>);
    last = m.index + m[0].length;
  }
  if (last < text.length) plain(text.slice(last));
  return <>{parts}</>;
}
