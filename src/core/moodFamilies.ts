/**
 * Families of mood words that mean nearly the same thing. When a mood has no
 * keyword of its own, the expression matcher tries the other words in its
 * family, so "amused" shows a "happy" picture when there is no "amused" one.
 * A word never maps outside its family, so "angry" never shows "happy".
 *
 * Words are keywords already: lower case, letters only. Each word is in one
 * family at most. The first words of a family are tried first, so they are the
 * names people most often give their pictures. Words that also have an
 * everyday non-mood meaning ("down", "cross", "hurt") are left out, because
 * actions like *sits down* would trigger them.
 */
export const MOOD_FAMILIES: readonly (readonly string[])[] = [
  ["happy", "smile", "smiling", "smiles", "glad", "cheerful", "joyful", "joy", "delighted", "pleased", "amused", "grin", "grins", "grinning", "laugh", "laughs", "laughing", "giggle", "giggles", "giggling", "excited", "thrilled", "elated", "playful", "content", "beaming"],
  ["sad", "unhappy", "sorrowful", "sorrow", "miserable", "gloomy", "depressed", "melancholy", "crying", "cry", "cries", "tearful", "tears", "sobbing", "sobs", "upset", "heartbroken", "grief", "grieving", "lonely", "disappointed"],
  ["angry", "mad", "furious", "irritated", "annoyed", "irate", "enraged", "rage", "livid", "frustrated", "glare", "glares", "glaring", "scowl", "scowls", "scowling", "fuming", "seething", "hostile"],
  ["scared", "afraid", "frightened", "fearful", "terrified", "fear", "nervous", "anxious", "worried", "panicked", "panic", "trembling", "uneasy"],
  ["surprised", "shocked", "astonished", "amazed", "startled", "stunned", "gasp", "gasps", "gasping"],
  ["embarrassed", "flustered", "blushing", "blush", "blushes", "shy", "bashful", "sheepish", "awkward"],
  ["smug", "smirk", "smirks", "smirking", "cocky", "proud", "confident", "satisfied"],
  ["tired", "sleepy", "exhausted", "weary", "drowsy", "yawn", "yawns", "yawning", "fatigued"],
  ["disgusted", "disgust", "repulsed", "revolted", "grossed", "nauseated"],
  ["confused", "puzzled", "perplexed", "baffled", "bewildered", "unsure", "uncertain"],
  ["thinking", "thoughtful", "pensive", "pondering", "contemplative"],
  ["neutral", "calm", "relaxed", "serene", "composed", "indifferent", "blank"],
  ["love", "loving", "affectionate", "adoring", "smitten", "infatuated"],
  ["flirty", "flirtatious", "seductive", "sultry", "coy", "teasing"],
  ["bored", "uninterested", "disinterested", "unimpressed"],
  ["determined", "serious", "focused", "resolute", "stern"],
  ["pain", "wince", "winces", "wincing", "injured", "aching"],
];

const familyOf = new Map<string, readonly string[]>();
for (const family of MOOD_FAMILIES) for (const word of family) familyOf.set(word, family);

/** The other words in a word's family, most common first; empty when it has none. */
export function moodRelatives(word: string): readonly string[] {
  return (familyOf.get(word) ?? []).filter((w) => w !== word);
}
