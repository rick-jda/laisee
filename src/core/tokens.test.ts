import { describe, expect, it } from "vitest";
import { estimateTokens } from "./tokens";

describe("estimateTokens", () => {
  it("counts English prose with the conservative chars-per-3.5 margin", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("a".repeat(350))).toBe(100);
  });

  it("counts CJK characters at about one token each instead of 3.5x fewer", () => {
    // 1000 CJK characters used to estimate as 286 tokens; real tokenizers emit
    // ~1 per character, which overflowed the context window without a warning.
    const cjk = "ア".repeat(1000);
    expect(estimateTokens(cjk)).toBeGreaterThanOrEqual(900);
    expect(estimateTokens(cjk)).toBeLessThanOrEqual(1100);
    // Han, kana and full-width forms count too.
    expect(estimateTokens("漢".repeat(100))).toBeGreaterThanOrEqual(90);
    expect(estimateTokens("ｆｕｌｌ１２３".repeat(10))).toBeGreaterThanOrEqual(60);
  });

  it("adds wide and Latin parts instead of mixing them into one ratio", () => {
    const mixed = "漢".repeat(100) + "a".repeat(350);
    // ~100 wide tokens + ~100 Latin tokens, not (450 chars)/3.5 ≈ 129.
    expect(estimateTokens(mixed)).toBeGreaterThanOrEqual(180);
    expect(estimateTokens(mixed)).toBeLessThanOrEqual(220);
  });
});