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
- **Mobile.**

## Media

- **Image generation.** Character portraits and scene art.
- **Text-to-speech and voice input.**

## RPG systems

- **Game mechanics.** Stats, dice, inventory and quests built on the existing card types (locations become map nodes, NPCs and items become game objects).
