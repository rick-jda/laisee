/** Fills in {{char}} and {{user}}, plus the older <BOT> and <USER> spellings, ignoring case. */
export function fillMacros(text: string, names: { char: string; user: string }): string {
  return text
    .replace(/\{\{\s*char\s*\}\}|<bot>/gi, names.char)
    .replace(/\{\{\s*user\s*\}\}|<user>/gi, names.user);
}
