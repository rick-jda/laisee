# Future features

Features deliberately left out of LMRP v1, to revisit in later builds. The v1 data model is designed so these can be added without breaking existing stories.

## Chat and story

- **Branching chats.** Fork a story from any message and switch between branches. Messages already store a parent, so no migration is needed.
- **Group chats.** Several characters in one story, with turn order and per-character cards.
- **Recursive lore triggers.** Let a fired card's text trigger further cards.
- **Semantic chronicle search.** Embeddings alongside keyword search, so the chronicle can recall events described in different words.

## Platform

- **Signed installers.** Apple Developer ID signing and notarization for macOS ($99/year), and a code-signing certificate for Windows, so players don't see "unidentified developer" warnings.
- **Extensions or plugins.** A safe way for others to add features.
- **Cloud model APIs.** Optional connectors for hosted models, such as Claude or OpenRouter.
- **iOS port.** See below.

## Media

- **Image generation.** Character portraits and scene art.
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
