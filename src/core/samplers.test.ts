import { describe, expect, it } from "vitest";
import {
  BUILT_IN_PRESETS,
  ollamaSamplerOptions,
  openAiSamplerFields,
  parsePresets,
  parseSamplers,
  parseStopText,
  sameSettings,
  serializeSamplers,
  stopText,
  type Samplers,
} from "./samplers";

const everything: Samplers = {
  minP: 0.05,
  topP: 0.9,
  topK: 40,
  repPen: 1.05,
  repPenRange: 1024,
  dryMultiplier: 0.8,
  dryBase: 1.75,
  dryAllowedLength: 2,
  xtcProbability: 0.5,
  xtcThreshold: 0.1,
  stop: ["User:"],
};

describe("sampler fields per server", () => {
  it("sends llama.cpp its own names, DRY and XTC included", () => {
    expect(openAiSamplerFields("llamacpp", everything)).toEqual({
      min_p: 0.05, top_p: 0.9, top_k: 40, repeat_penalty: 1.05, repeat_last_n: 1024,
      dry_multiplier: 0.8, dry_base: 1.75, dry_allowed_length: 2, xtc_probability: 0.5, xtc_threshold: 0.1, stop: ["User:"],
    });
  });

  it("sends KoboldCpp its range name", () => {
    const f = openAiSamplerFields("koboldcpp", everything);
    expect(f).toMatchObject({ repetition_penalty: 1.05, rep_pen_range: 1024, dry_multiplier: 0.8, xtc_probability: 0.5 });
    expect(f).not.toHaveProperty("repeat_last_n");
  });

  it("sends LM Studio only what its endpoint lists", () => {
    expect(openAiSamplerFields("lmstudio", everything)).toEqual({ top_p: 0.9, top_k: 40, repeat_penalty: 1.05, stop: ["User:"] });
  });

  it("gives Ollama native options without DRY or XTC", () => {
    expect(ollamaSamplerOptions(everything)).toEqual({ min_p: 0.05, top_p: 0.9, top_k: 40, repeat_penalty: 1.05, repeat_last_n: 1024, stop: ["User:"] });
  });

  it("leaves unset values and empty stop lists out", () => {
    expect(openAiSamplerFields("llamacpp", { minP: 0.1, stop: [] })).toEqual({ min_p: 0.1 });
    expect(openAiSamplerFields("custom", undefined)).toEqual({});
    expect(ollamaSamplerOptions({})).toEqual({});
  });
});

describe("saving samplers and presets", () => {
  it("round-trips samplers with the picked preset", () => {
    expect(parseSamplers(serializeSamplers(everything, "creative"))).toEqual({ samplers: everything, preset: "creative" });
    expect(parseSamplers(null)).toBeNull();
    expect(parseSamplers('{"minP":"x","topK":40,"junk":1}')).toEqual({ samplers: { topK: 40 } });
  });

  it("reads saved presets and skips broken ones", () => {
    const list = parsePresets(JSON.stringify([{ id: "a", name: "Mine", temperature: 1.1, samplers: { minP: 0.1 } }, { name: "no id" }]));
    expect(list).toEqual([{ id: "a", name: "Mine", temperature: 1.1, samplers: { minP: 0.1 } }]);
    expect(parsePresets("nope")).toEqual([]);
  });

  it("tells whether settings still match a preset", () => {
    const balanced = BUILT_IN_PRESETS[0]!;
    expect(sameSettings(balanced, { temperature: balanced.temperature, samplers: { ...balanced.samplers, stop: [] } })).toBe(true);
    expect(sameSettings(balanced, { temperature: 1, samplers: balanced.samplers })).toBe(false);
  });

  it("reads stop words one per line with \\n for a line break", () => {
    expect(parseStopText("User:\n\n\\n\\n")).toEqual(["User:", "\n\n"]);
    expect(stopText(["User:", "\n\n"])).toBe("User:\n\\n\\n");
  });
});
