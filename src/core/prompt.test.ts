import { describe, expect, it } from "vitest";
import { buildTurns, DEFAULT_SYSTEM_PROMPT } from "./prompt";

describe("buildTurns", () => {
  it("puts the system prompt first and skips empty messages", () => {
    expect(
      buildTurns("You are Mira.", [
        { role: "user", content: "Hello" },
        { role: "assistant", content: "" },
      ]),
    ).toEqual([
      { role: "system", content: "You are Mira." },
      { role: "user", content: "Hello" },
    ]);
  });

  it("falls back to the default system prompt", () => {
    expect(buildTurns("  ", [])[0]).toEqual({ role: "system", content: DEFAULT_SYSTEM_PROMPT });
  });
});
