import { describe, expect, it } from "vitest";
import {
  addCampaignTo,
  campaignDetailsJson,
  campaignDetailsMap,
  campaignIdFrom,
  campaignIdProblem,
  detailsFor,
  normalizeCampaignId,
  parseCampaignDetails,
  parseCampaignList,
  renameCampaign,
  uniqueCampaignId,
} from "./campaignDetails";

describe("campaign IDs", () => {
  it("are short, readable and in one spelling", () => {
    expect(campaignIdFrom("The Drowned Bell")).toBe("drowned-bell");
    expect(campaignIdFrom("Café Noir: Les Misérables of the Night Market")).toBe("cafe-noir-les-miserables");
    expect(campaignIdFrom("!!!")).toBe("campaign");
    expect(normalizeCampaignId("  Drowned  Bell! ")).toBe("drowned-bell");
  });

  it("are made unique with a number", () => {
    expect(uniqueCampaignId("drowned-bell", [])).toBe("drowned-bell");
    expect(uniqueCampaignId("drowned-bell", ["drowned-bell", "drowned-bell-2"])).toBe("drowned-bell-3");
  });

  it("read a comma-separated list without repeats", () => {
    expect(parseCampaignList("Drowned Bell, salvage-run,, drowned-bell")).toEqual(["drowned-bell", "salvage-run"]);
  });

  it("say what's wrong with a typed ID", () => {
    const stories = [
      { id: "s1", campaignId: "drowned-bell" },
      { id: "s2", campaignId: "salvage-run" },
    ];
    expect(campaignIdProblem("Drowned Bell", "s2", stories)).toMatch(/already uses/);
    expect(campaignIdProblem("drowned-bell", "s1", stories)).toBeNull();
    expect(campaignIdProblem("??", "s1", stories)).toMatch(/at least one/);
  });
});

describe("Campaign-Specific Details", () => {
  const entries = [
    { id: "a", campaigns: ["drowned-bell", "salvage-run"], text: "A smuggler here." },
    { id: "b", campaigns: ["sky-court"], text: "A queen here." },
    { id: "c", campaigns: [], text: "Never sent." },
  ];

  it("apply only in the campaigns they name", () => {
    expect(detailsFor(entries, "salvage-run")).toEqual(["A smuggler here."]);
    expect(detailsFor(entries, "sky-court")).toEqual(["A queen here."]);
    expect(detailsFor(entries, "elsewhere")).toEqual([]);
    expect(campaignDetailsMap([{ id: "m", campaignDetails: entries }, { id: "n" }], "drowned-bell")).toEqual({ m: ["A smuggler here."] });
  });

  it("follow a renamed campaign", () => {
    expect(renameCampaign(entries, "drowned-bell", "bell")?.[0]?.campaigns).toEqual(["bell", "salvage-run"]);
    expect(renameCampaign(entries, "nowhere", "bell")).toBeNull();
  });

  it("take a new campaign on chosen entries and as a new entry", () => {
    const out = addCampaignTo(entries, "new-one", ["b"], "Only in the new one.", () => "d");
    expect(out.find((e) => e.id === "b")?.campaigns).toEqual(["sky-court", "new-one"]);
    expect(out.at(-1)).toEqual({ id: "d", campaigns: ["new-one"], text: "Only in the new one." });
  });

  it("round-trip through storage, dropping empty and malformed entries", () => {
    const json = campaignDetailsJson([...entries, { id: "e", campaigns: [], text: " " }]);
    expect(parseCampaignDetails(json)).toEqual(entries);
    expect(parseCampaignDetails("not json")).toEqual([]);
    expect(parseCampaignDetails('[{"campaigns":["Drowned Bell"],"text":"x"}, 3]')).toEqual([{ id: "detail-1", campaigns: ["drowned-bell"], text: "x" }]);
    expect(campaignDetailsJson([])).toBe("");
  });
});
