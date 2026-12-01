import { expect, it } from "vitest";
import { fillMacros } from "./macros";

it("fills {{char}}, {{user}} and the old <BOT>/<USER> spellings", () => {
  expect(fillMacros("{{char}} greets {{ User }}. <BOT> smiles at <user>.", { char: "Mira", user: "Ash" })).toBe(
    "Mira greets Ash. Mira smiles at Ash.",
  );
});
