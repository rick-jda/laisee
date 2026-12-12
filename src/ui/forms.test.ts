import { describe, expect, it } from "vitest";
import type { Message } from "../db/repo";
import { formAt, formsTimeline, lastOfRole } from "./forms";

const msg = (id: string, role: Message["role"], forms?: Record<string, string>): Message => ({
  id,
  storyId: "s",
  parentId: null,
  role,
  swipes: [id],
  activeSwipe: 0,
  createdAt: 0,
  ...(forms ? { forms: [forms] } : {}),
});

describe("formsTimeline", () => {
  it("matches formAt at every message", () => {
    const messages = [msg("a", "assistant"), msg("b", "user", { c: "wolf" }), msg("c", "assistant"), msg("d", "assistant", { c: "human", x: "ghost" }), msg("e", "user")];
    expect(formsTimeline(messages, "c")).toEqual(messages.map((_, i) => formAt(messages, i, "c")));
    expect(formsTimeline(messages, "x")).toEqual(messages.map((_, i) => formAt(messages, i, "x")));
    expect(formsTimeline([], "c")).toEqual([]);
  });
});

describe("lastOfRole", () => {
  it("finds the newest message from one side", () => {
    const messages = [msg("a", "user"), msg("b", "assistant"), msg("c", "user")];
    expect(lastOfRole(messages, "assistant")?.id).toBe("b");
    expect(lastOfRole(messages, "user")?.id).toBe("c");
    expect(lastOfRole([], "user")).toBeUndefined();
  });
});
