import { expect, it } from "vitest";
import { LIMITS, limitState } from "./limits";

it("flags text near and over the limit", () => {
  expect(limitState("a".repeat(100), "rule")).toBe("ok");
  expect(limitState("a".repeat(LIMITS.rule * 0.9), "rule")).toBe("near");
  expect(limitState("a".repeat(LIMITS.rule + 1), "rule")).toBe("over");
});
