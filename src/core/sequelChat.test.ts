import { describe, expect, it } from "vitest";
import { builderSystemPrompt, mergeCards, mergeDetails, splitCampaignReply, type CampaignCard } from "./campaign";
import { askMessage, carriedCard, detailsMessage, partMessage, presentationMessages, sequelChatDraft, sequelChatPlan } from "./sequelChat";
import type { SequelSubject } from "./sequel";

const wren: SequelSubject = { id: "wren", kind: "character", name: "Wren", text: "A thief.", role: "main" };
const ash: SequelSubject = { id: "ash", kind: "character", name: "Ash", text: "A sailor.", role: "player" };
const hobb: SequelSubject = { id: "hobb", kind: "character", name: "Hobb", text: "A ferryman.", role: "side" };
const guild: SequelSubject = { id: "guild", kind: "lore", name: "The Guild", text: "Thieves.", keywords: ["guild"] };
const bell: SequelSubject = { id: "bell", kind: "location", name: "The Drowned Bell", text: "A tavern.", keywords: ["bell"] };

function draft() {
  return sequelChatDraft({
    originalId: "s1",
    originalTitle: "The Drowned Bell",
    title: "The Drowned Bell II",
    carried: [carriedCard(wren), carriedCard(ash), carriedCard(hobb, { keywords: ["Hobb", "ferryman"] }), carriedCard(guild), carriedCard(bell)],
  });
}
const isCharacter = (id: string) => ["wren", "ash", "hobb", "new-lib"].includes(id);

describe("sequel chat draft", () => {
  it("starts with the three sequel cards, the carried cast and cards, and Lacy reading", () => {
    const d = draft();
    expect(d.cards.map((c) => c.sequelPart ?? c.title)).toEqual(["recap", "relationships", "threads", "Wren", "Ash", "Hobb", "The Guild", "The Drowned Bell"]);
    expect(d.cards.find((c) => c.title === "Ash")).toMatchObject({ kind: "character", role: "player", libraryId: "ash" });
    expect(d.cards.find((c) => c.title === "The Guild")).toMatchObject({ kind: "lore", libraryId: "guild", keywords: ["guild"] });
    expect(d.sequel).toEqual({ originalId: "s1", originalTitle: "The Drowned Bell", title: "The Drowned Bell II", carried: ["wren", "ash", "hobb", "guild", "bell"] });
    expect(d.messages).toHaveLength(1);
    expect(d.messages[0]!.content).toContain('"The Drowned Bell II", the sequel to "The Drowned Bell"');
  });

  it("presents each part, what changed, and asks what to change", () => {
    expect(partMessage("recap", "Ash raised the bell.", "The Drowned Bell")).toContain("**Previously on The Drowned Bell.**");
    expect(partMessage("recap", "", "X")).toContain("Tell me the main beats");
    expect(partMessage("relationships", "", "X")).toBeNull();
    expect(partMessage("threads", "- The curse.", "X")).toContain("- The curse.");
    const cards = draft().cards.map((c) => (c.title === "Wren" ? { ...c, details: "Wren lost an eye." } : c));
    const m = detailsMessage(cards, "The Drowned Bell");
    expect(m).toContain("**Wren** (main character): Wren lost an eye.");
    expect(m).toContain("Carried over as they are: Ash, Hobb, The Guild, The Drowned Bell.");
    expect(detailsMessage(cards.filter((c) => !c.libraryId), "X")).toContain("clean slate");
    expect(askMessage()).toContain("Create sequel");
    const all = presentationMessages(cards.map((c) => (c.sequelPart === "recap" ? { ...c, content: "Ash raised the bell." } : c)), "The Drowned Bell", "II");
    // Reading, recap, details, ask: no relationships or threads to show.
    expect(all.map((x) => x.role)).toEqual(["assistant", "assistant", "assistant", "assistant"]);
  });
});

describe("Lacy's changes in a sequel chat", () => {
  it("reads the sequel's own cards and replaces them in place", () => {
    const reply = "Done!\n<laisee-card>\ntype: open_threads\ncontent:\n- The sailors still walk.\n</laisee-card>\n<laisee-card>\ntype: Previously on…\ncontent:\nAsh raised the bell.\n</laisee-card>";
    const { text, cards } = splitCampaignReply(reply);
    expect(text).toBe("Done!");
    expect(cards.map((c) => [c.kind, c.sequelPart, c.title])).toEqual([
      ["custom", "threads", "Open threads"],
      ["custom", "recap", "Previously on…"],
    ]);
    const d = draft();
    const merged = mergeCards(d.cards, cards, () => "new");
    expect(merged).toHaveLength(d.cards.length);
    expect(merged.find((c) => c.sequelPart === "threads")).toMatchObject({ id: "sequel-part-threads", content: "- The sailors still walk." });
  });

  it("puts sequel details on carried cards as well as characters, and never rewrites their text", () => {
    const d = draft();
    const { details, cards } = splitCampaignReply("<laisee-card>\ntype: campaign_details\ntitle: The Guild\ncontent:\nThe Guild fell.\n</laisee-card><laisee-card>\ntype: lore\ntitle: The Guild\ncontent:\nRewritten.\n</laisee-card>");
    const next = mergeDetails(mergeCards(d.cards, cards, () => "x"), details, () => []);
    expect(next.find((c) => c.title === "The Guild")).toMatchObject({ content: "Thieves.", details: "The Guild fell." });
  });

  it("tells Lacy it's a sequel and lists carried cards with their sequel details", () => {
    const cards = draft().cards.map((c) => (c.title === "The Guild" ? { ...c, details: "The Guild fell." } : c));
    const p = builderSystemPrompt(cards, { sequel: { originalTitle: "The Drowned Bell", title: "The Drowned Bell II" } });
    expect(p).toContain('"The Drowned Bell II" continues "The Drowned Bell"');
    expect(p).toContain('[lore, carried from "The Drowned Bell"] The Guild');
    expect(p).toContain("Sequel details (campaign-specific details for the sequel): The Guild fell.");
    expect(p).toContain("[open_threads] Open threads");
    expect(p).toContain("No sequel details: carried over as it is.");
    expect(builderSystemPrompt([], {})).not.toContain("Sequel rules");
  });
});

describe("sequelChatPlan", () => {
  it("follows the draft's roles, details, drops and new cards", () => {
    const d = draft();
    const card = (patch: Partial<CampaignCard> & { id: string }): CampaignCard => ({ kind: "location", title: "", content: "", personality: "", keywords: [], ...patch });
    d.cards = d.cards
      .filter((c) => c.title !== "The Guild")
      .map((c) => (c.title === "Hobb" ? { ...c, role: "main" as const, details: "Hobb rules the docks." } : c.sequelPart === "recap" ? { ...c, content: "So far." } : c))
      .concat([
        card({ id: "n1", kind: "character", title: "Mira", content: "A smuggler.", role: "side", keywords: ["Mira", "smuggler"] }),
        card({ id: "n2", title: "The Capital", content: "Big." }),
        card({ id: "n3", kind: "opening", title: "Opening scene", content: "Years later." }),
      ]);
    const plan = sequelChatPlan(d, isCharacter);
    expect(plan.parts).toEqual([{ part: "recap", text: "So far." }]);
    expect(plan.details).toEqual([{ id: "hobb", character: true, text: "Hobb rules the docks.", reuse: [] }]);
    expect(plan.mains).toEqual([{ id: "wren" }, { id: "hobb" }]);
    expect(plan.player).toEqual({ id: "ash" });
    expect(plan.sides).toHaveLength(1);
    expect(plan.sides[0]).toMatchObject({ keywords: ["smuggler"] });
    expect("planned" in plan.sides[0]! && plan.sides[0].planned.name).toBe("Mira");
    expect(plan.cards.map((c) => c.title)).toEqual(["The Capital"]);
    expect(plan.startIndex).toBe(0);
    expect(plan.opening).toBe("Years later.");
    expect(plan.droppedCards).toEqual(["guild"]);
  });

  it("keeps a side character's extra keywords and gives cards' details as card entries", () => {
    const d = draft();
    d.cards = d.cards.map((c) => (c.title === "The Drowned Bell" ? { ...c, details: "Burnt down." } : c));
    const plan = sequelChatPlan(d, isCharacter);
    expect(plan.sides).toEqual([{ id: "hobb", keywords: ["ferryman"] }]);
    expect(plan.details).toEqual([{ id: "bell", character: false, text: "Burnt down.", reuse: [] }]);
    expect(plan.droppedCards).toEqual([]);
    expect(plan.player).toEqual({ id: "ash" });
  });
});
