# Future features

Features deliberately left out of LMRP v1, to revisit in later builds. The v1 data model is designed so these can be added without breaking existing stories.

## Chat and story

- **Branching chats.** Fork a story from any message and switch between branches. Messages already store a parent, so no migration is needed.
- **Group chats.** Several characters in one story, with turn order and per-character cards.
  - **Narrator alongside characters.** Once a story can hold several characters, the built-in Narrator could join a character story to describe the world and voice passing NPCs, while the character cards speak for themselves. Today a story has one voice: its own character, or the Narrator when it has none.
- **Recursive lore triggers.** Let a fired card's text trigger further cards.
- **Semantic chronicle search.** Embeddings alongside keyword search, so the chronicle can recall events described in different words.
- **Edit the system prompt from "Inspect prompt".** Let the player edit the system prompt directly in the "Inspect prompt" view, not only read it.
- **Confirm location changes from the dropdown.** When the player picks a new location in the location dropdown, ask first: "Do you want to move to Saltmarrow Village?" with Yes and No.
  - **Yes:** the model immediately sends a message of its own that carries the story from the current location to the new one (for example, describing how the player's character runs off to the target location), and the scene then switches.
  - **No:** the dropdown switches back to the previous location, so the current location in the story and the location shown in the UI never disagree.
- **Show when the tone and mood switchers are in effect.** The switchers (in the chat header) work, but it's hard to tell from the chat whether a tone or mood setting is actually shaping the replies. Solution pending.
- **Show where the model's memory starts.** The chat history already works as a rolling window: the system prompt, character, location, tone, keyword cards and chronicle notes go in first, and the history fills what's left, newest first, so the oldest messages drop off. Draw a faint line in the chat above the oldest message that still fits, so the player can see what the model remembers. Messages above it reach the model only through the chronicle.
- **Read the real context size from the server.** Each connection's context size is a number the player sets by hand (default 8,192), and for servers other than Ollama it has to match what the model was loaded with. Ask the server for the model's actual context size where its API reports it, and fall back to the hand-set number where it doesn't.
  - **Optional cap on recent messages.** A "keep at most N recent messages" setting for players who want a shorter history than the context would allow.
- **Character's Thoughts.** An optional strip under the chat title and export buttons that shows the character's current thoughts in their own words: what they notice ("{{user}}'s eyes are so blue..."), a secret agenda when they're lying to the player ("It seems {{user}} remains unsuspecting of my army's ambush. Excellent."), or how they feel about the player's last action. Aimed especially at romantic and dramatic roleplay, where the partner's inner life matters.
  - **Off by default.** Turning it on adds a short instruction to the system prompt.
  - **Its own tag.** The model ends each reply with a dedicated block such as `<lmrp-inner>…</lmrp-inner>`, which the app strips from the chat and shows in the strip. It must not be `<thoughts>`, `<think>`, `<thinking>`, `<reasoning>` or any other tag models commonly use for reasoning, so the two never get mixed up. The app also strips real reasoning blocks from replies, so they never show up as thoughts or in the chat.
  - **Only the latest thought goes back into the prompt.** Older thoughts stay out, so the model doesn't keep restating secrets and they don't leak into what the character says out loud.
  - **Fallback for small models.** If a reply comes back without the tag, a short second request asks for the character's thoughts on that reply.
  - **Carries the mood too.** The same block holds the mood tag that drives *Mood-driven expressions*, so one block does both jobs.
  - **Mood in the header.** The chat header already has a readout such as "Mood: Happy" next to the mood switcher. When the switcher is set to Auto, the readout should show the mood the model picked, not "Auto".
  - **Spoiler mode.** A toggle that blurs the whole thoughts strip until the player taps it. It covers everything in the strip; no model decides what counts as a spoiler.
- **Quick Campaign Creator.** A dedicated chat that helps the player build character, location and lore cards in plain language.
  - **System prompt** tuned for card building: it offers helpful suggestions, rewrites the player's ideas into prompt-ready cards, always checks that it understands what the player wants, and asks for final confirmation before writing every card.
  - **Side pane** listing every card written in the chat, each one inspectable and editable directly for quick touch-ups.
  - **"Create Campaign" button** that immediately creates a campaign (a story) with all the cards made in the chat.

## Character cards

v1 already imports Character Card V1, V2 and V3 files (PNG with embedded data, or plain JSON) from SillyTavern, Chub and similar sites, and exports cards back out as V2 PNG or JSON. The name, description, personality, scenario, first message, alternate greetings, example dialogue, system prompt and tags map onto LMRP's character card, the PNG becomes the portrait, an embedded lorebook becomes lore cards, and `{{char}}` and `{{user}}` work as-is. These are the gaps left:

- **"Shorten to fit" on import.** Today a field over its limit only turns red in the editor. On import, flag oversized fields and offer the same "Shorten to fit" button planned for mobile, which asks the model for a summary within the limit. Nothing is cut silently.
- **Expression images from V3 assets.** V3 cards can carry extra images in their `assets` list, often one per expression. Import these as the character's expression icons, feeding *Expression icons in chat* and *Mood-driven expressions* under Media. Today they are kept untouched in the card's original data but not used.
- **CharX files.** Read `.charx`, the V3 zip format that bundles the card JSON with its images.
- **Export as V3.** Exports are V2 today. Offer V3 too, so lorebooks and expression images survive a round trip, with V2 kept as the most compatible choice.
- **Standalone lorebooks.** Import SillyTavern World Info and Chub lorebook JSON files that aren't attached to a character, as a set of lore cards, and export lore cards the same way.

## Platform

- **Signed installers.** Apple Developer ID signing and notarization for macOS ($99/year), and a code-signing certificate for Windows, so players don't see "unidentified developer" warnings.
- **Extensions or plugins.** A safe way for others to add features.
- **Cloud model APIs.** Optional connectors for hosted models, such as Claude or OpenRouter.
- **iOS port.** See below.

## Media

- **Image generation.** Character portraits and scene art.
- **Expression icons in chat.** The character's portrait already shows beside their messages. Add several expressions per character (for example happy, sad and angry).
- **Mood-driven expressions.** The model switches the character's expression icon to match their current mood. Shares its mood list with the mood switcher in the chat header (`moodsFor` in `src/core/mood.ts`). A mood the player sets with the switcher should also pick the icon, and should win over any mood the model tags until the player sets it back to Auto. To be discussed before building. Options so far:
  - *Mood field on the character card.* The card lists the moods the character can show, each mapped to an expression icon. The prompt asks the model to start or end every reply with a short tag such as `[mood: angry]`, which the app strips from the text and uses to pick the icon. Cheap and immediate, but small models sometimes forget or invent tags, so unknown moods fall back to a neutral icon.
  - *Background mood pass.* After each reply, a short separate request (or the existing chronicle and scene-tracking pass) asks the model which of the listed moods fits. More reliable output, at the cost of a little delay and an extra call.
  - *Explicit mood mechanic.* A persistent mood value stored with the story, which the model reads every turn and updates only when something shifts it. Steadier expressions and a stepping stone toward the RPG systems below, but more design work.
- **Text-to-speech and voice input.**

## RPG systems

- **Game mechanics.** Stats, dice, inventory and quests built on the existing card types (locations become map nodes, NPCs and items become game objects).

## iOS port

An iPhone and iPad build, still fully on-device.

- **Shell.** Tauri 2's iOS target, so the TypeScript core, prompt builder, chronicle and cards are shared with desktop.
- **Models.** A small Swift bridge to Apple's Foundation Models framework (the on-device Apple Intelligence model). Its context is about 4,000 tokens, prompt and reply included, and its safety guardrails can't be turned off, so some roleplay will be refused. As a second backend, offer a bundled open model run through llama.cpp or MLX for players who want fewer limits and have the storage and memory for it.
- **Mobile profile.** A compact limits profile, picked automatically on iOS (and selectable on desktop for small local models). The core already sizes stories through a `LimitsProfile` in `src/core/limits.ts`, so this is a second profile plus the caps below. Starting figures, to tune against real play:

| Setting | Desktop | Mobile |
|---|---|---|
| Character description | 4,000 | 1,200 |
| Personality | 1,000 | 400 |
| Scenario | 1,500 | 600 |
| First message, each greeting | 3,000 | 1,200 |
| Example dialogue | 3,000 | 800, off by default |
| Persona | 1,500 | 500 |
| Premise card | 2,000 | 800 |
| NPC card | 1,500 | 500 |
| Location card | 1,200 | 500 |
| Lore and custom cards | 1,000 | 400 |
| Item card | 600 | 250 |
| Rule card | 500 | 250 |
| Chronicle entry | 300 | 160 |
| Author's note | 800 | 300 |
| Keyword cards share of context | 25% | 20% |
| Chronicle share of context | 15% | 10% |
| Reply length | 400 tokens | 250 tokens |

  Limits are in characters unless noted.

- **Caps per story** (mobile only): 1 premise, 3 rules, 5 locations, 6 NPCs, 6 items, 10 lore cards and 8 custom cards attached at once. Cards beyond a cap stay in the library; the scene panel says which to detach. `<<term>>` cards count toward the custom cap.
- **Background passes.** Chronicle updates every 3 replies by default, keyword scanning looks at the last 2 messages instead of 4, and scene tracking rides on the same pass.
- **Importing desktop cards.** A card over the mobile limit is kept whole but flagged, with a "Shorten to fit" button that asks the model for a summary within the limit. Nothing is cut silently.
- **Sync.** Moving stories between Mac and iPhone via the JSON story export first; iCloud sync later.
