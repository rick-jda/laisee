import type { NarrativeCard } from "./cards/types";

/**
 * Genre cards: the story's frame, its tropes, prose style and pacing. A story
 * can have several attached; one is current and is sent with every reply,
 * after the Rules and before the Premise, and the Tone line refines it for the
 * scene. These starters are written short, since they cost tokens every turn.
 */
export const STARTER_GENRES: { title: string; content: string }[] = [
  {
    title: "Fantasy",
    content:
      "Fantasy. A world where magic, old powers and strange creatures are real and have rules and costs. Tropes: quests, prophecies that don't mean what they seem, ruins of older ages, loyal companions, rivals with their own reasons. Style: vivid, grounded detail of travel, weather, food and craft; wonder without purple prose. Pacing: journeys move between quiet camps and sudden danger; let discoveries and choices drive the plot.",
  },
  {
    title: "Science fiction",
    content:
      "Science fiction. The future, or another world, shaped by technology and its consequences. Tropes: ships and stations, AIs, first contact, corporations and frontiers, the human cost of progress. Style: clear and precise; show technology through what people do with it, not lectures. Invented terms stay consistent. Pacing: problems that can be reasoned through, with tension from limited air, fuel, time or trust.",
  },
  {
    title: "Noir",
    content:
      "Noir. A rain-slick city where everyone wants something and nobody is clean. Tropes: a case that goes deeper than it should, femmes and hommes fatales, crooked cops, debts, betrayal, moral compromise. Style: terse, wry, hard-boiled lines; atmosphere of smoke, neon and shadow; sharp similes used sparingly. Pacing: slow-burning dread broken by sudden violence; every answer raises a worse question.",
  },
  {
    title: "Horror",
    content:
      "Horror. Something is wrong, and it gets worse. Tropes: isolation, things glimpsed but not seen, rules that must not be broken, the familiar turned strange, help that never comes. Style: restrained and specific; dread through small sensory details, sound and silence. Never explain the threat fully. Pacing: build slowly, release a little, then escalate; quiet moments are never fully safe.",
  },
  {
    title: "Mystery",
    content:
      "Mystery. A puzzle to solve: a crime, a disappearance, a secret. Tropes: clues, red herrings, suspects with motives and alibis, a detective's sharp eye, a reveal that recasts what came before. Style: observant and precise; plant clues fairly in plain sight. Keep track of what each character knows and hides. Pacing: steady questioning and discovery; let the player's own deductions matter, and don't hand over the answer.",
  },
  {
    title: "Romance",
    content:
      "Romance. The heart of the story is a relationship growing between people. Tropes: meet-cutes, rivals to lovers, slow burn, misunderstandings, grand gestures, vulnerability. Style: warm and emotionally attentive; inner feelings, glances, small touches and charged silences matter. Pacing: slow burn; let closeness be earned through shared moments and setbacks rather than rushed.",
  },
  {
    title: "Slice of life",
    content:
      "Slice of life. Everyday life, its small joys and troubles. Tropes: routines, friends and neighbours, work and hobbies, seasons and festivals, little goals and gentle conflicts. Style: cosy and observant; small concrete details of food, places and habits; light humour. Pacing: relaxed and episodic; low stakes, with meaning in ordinary moments and growing connections.",
  },
];

/** The starter genres missing from the library (by title, in any case), as new genre cards. */
export function missingStarterGenres(cards: Pick<NarrativeCard, "type" | "title">[]): Omit<NarrativeCard, "id">[] {
  const have = new Set(cards.filter((c) => c.type === "genre").map((c) => c.title.trim().toLowerCase()));
  return STARTER_GENRES.filter((g) => !have.has(g.title.toLowerCase())).map((g) => ({
    type: "genre",
    title: g.title,
    content: g.content,
    activation: "current",
    keywords: [],
    priority: 0,
  }));
}
