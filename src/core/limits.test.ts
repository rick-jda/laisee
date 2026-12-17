import { afterEach, describe, expect, it } from "vitest";
import { canSendByKeyword, type NarrativeCard } from "./cards/types";
import { COMPACT_PROFILE, DESKTOP_PROFILE, LIMITS, limitsProfile, limitState, overCaps, replyTokens, setLimitsProfile } from "./limits";

it("flags text near and over the limit", () => {
  expect(limitState("a".repeat(100), "rule")).toBe("ok");
  expect(limitState("a".repeat(LIMITS.rule * 0.9), "rule")).toBe("near");
  expect(limitState("a".repeat(LIMITS.rule + 1), "rule")).toBe("over");
});

describe("story size profiles", () => {
  afterEach(() => setLimitsProfile("standard"));

  it("switches every limit read afterwards to the compact figures", () => {
    expect(LIMITS.lore).toBe(1000);
    setLimitsProfile("compact");
    expect(limitsProfile().name).toBe("compact");
    expect(LIMITS.lore).toBe(COMPACT_PROFILE.limits.lore);
    expect(limitState("a".repeat(500), "lore")).toBe("over");
    setLimitsProfile("standard");
    expect(LIMITS.lore).toBe(1000);
    expect(limitState("a".repeat(500), "lore")).toBe("ok");
  });

  it("caps reply length only on compact", () => {
    expect(replyTokens(400)).toBe(400);
    setLimitsProfile("compact");
    expect(replyTokens(400)).toBe(250);
    expect(replyTokens(120)).toBe(120);
  });

  it("names the kinds of card over compact's caps", () => {
    expect(overCaps({ lore: 40 })).toEqual([]);
    setLimitsProfile("compact");
    const over = overCaps({ lore: 12, rule: 3, side: 7 });
    expect(over.map((o) => o.kind)).toEqual(["side", "lore"]);
    expect(over[1]!.text).toBe("12 lore cards attached; 10 allowed.");
  });

  it("gives every compact limit a figure no bigger than standard's", () => {
    for (const k of Object.keys(DESKTOP_PROFILE.limits) as (keyof typeof DESKTOP_PROFILE.limits)[]) {
      expect(COMPACT_PROFILE.limits[k], k).toBeLessThanOrEqual(DESKTOP_PROFILE.limits[k]);
    }
  });
});

describe("canSendByKeyword", () => {
  const base: NarrativeCard = { id: "x", type: "lore", title: "T", content: "", activation: "always", keywords: [], priority: 0 };
  it("offers Lore, NPC, Item and Custom cards set to Always, but not a sequel's own cards or the cast", () => {
    expect(canSendByKeyword(base)).toBe(true);
    expect(canSendByKeyword({ ...base, type: "rule" })).toBe(false);
    expect(canSendByKeyword({ ...base, activation: "keyword" })).toBe(false);
    expect(canSendByKeyword({ ...base, type: "custom", sequelPart: "recap" })).toBe(false);
    expect(canSendByKeyword({ ...base, type: "npc", cast: true })).toBe(false);
  });
});
