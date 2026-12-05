# Future features

Features deliberately left out of LAISEE v1, to revisit in later builds. The v1 data model is designed so these can be added without breaking existing stories.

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
- **Optional cap on recent messages.** A "keep at most N recent messages" setting for players who want a shorter history than the context would allow.
- **Create sequel.** Start a new story that continues a current one, so a long story doesn't run into an overflowing chronicle. The sequel starts fresh but keeps access to the prequel's essential plot points and, more importantly, what changed along the way: character development (aging, new scars or skills, shifted goals), altered relationships, and world changes such as destroyed or transformed locations and lore that moved on.
  - **Design the translation layer first.** Before building this, discuss and agree how the prequel is carried into the sequel. Open questions: what gets carried over and how it's condensed (plot summary, character and relationship changes, world changes), whether changes become new versions of the cards or sequel-only overrides so the prequel's cards stay intact (linked versus separate-copy cards already exist for NPCs), how much the player reviews and edits before the sequel starts, and how it all fits the sequel's context budget.

- **Genre cards.** Built: a Genre card type (tropes, prose style and pacing, up to 800 characters since it's sent every turn), with its own Genres entry in the Library and in the New card popup. A story can have several attached; the Scene pane's Genre dropdown (None, the story's genres, then the rest of the library's, which join the story when picked) sets the current one, and a swap takes effect on the next turn. It's sent after the Rules and before the Premise, as its own "Genre" line in Inspect prompt and the Always sent meter, and the Tone line still refines it later. Seven starters (Fantasy, Science fiction, Noir, Horror, Mystery, Romance, Slice of life) come from "Add starter genres"; the Quick Campaign Creator writes one genre card per campaign, and the Premise no longer covers genre. Still to come:
  - **Blended genres.** Two genres at once ("Romance + Horror") instead of writing a blend by hand.
  - **Genre in shared cards.** Exported character cards carry a genre as an always-on lorebook entry; mark it so LAISEE reads it back as a genre on import.

## Character cards

v1 already imports Character Card V1, V2 and V3 files (PNG with embedded data, or plain JSON) from SillyTavern, Chub and similar sites, and exports cards back out as V2 PNG or JSON. The name, description, personality, scenario, first message, alternate greetings, example dialogue, system prompt and tags map onto LAISEE's character card, the PNG becomes the portrait, an embedded lorebook becomes lore cards, and `{{char}}` and `{{user}}` work as-is. These are the gaps left:

- **"Shorten to fit" on import.** Today a field over its limit only turns red in the editor. On import, flag oversized fields and offer a "Shorten to fit" button that asks the model for a summary within the limit. Nothing is cut silently. The summarizer exists already for personas (`src/core/persona.ts`, used by "Create persona from character card" and Quick start's Play as); generalize it to any field and limit.
- **Export as CharX.** Write the zip format too, for apps that prefer it over PNG.
- **Standalone lorebooks.** Import SillyTavern World Info and Chub lorebook JSON files that aren't attached to a character, as a set of lore cards, and export lore cards the same way.
- **One Characters type.** Characters, personas and NPC cards become one Characters type, and each story says who plays which role: any number of Main characters (full description, sent every reply, none of them in charge), the character the player plays (or none, with the Narrator as the centre), and Side characters (their Side Character Mode text, sent when their name comes up, always, or off). Built: the Side Character Mode field on characters and Forms (Write side version, a stale note, export under `extensions.laisee.side`); personas and NPC cards moved into Characters by a migration (personas keep their ids; linked NPC text became the source's side version; plain NPCs and separate copies became characters, with moods and Forms re-keyed); "Playing as" any character in the Scene pane, sending its side version; and a Side characters list per story (when their name comes up, every reply, or off). Several Main characters in one story, with no lead: the built-in storyteller prompt voices them all with each card's own prompt in its section, `{{char}}` is each card's own name in its own text and all their names in shared text, a new Main's greetings join the opening message as more versions, the hidden face tag names each Main ("Ana: smug; Ben: calm"), the other Mains stand on the Visual Novel stage beside the first, and the chat portrait is the first Main's. A Main/Side role switch on each row of the Scene pane. Quick start has one Character card, like the Library: a full description, personality and optional Side Character Mode text (with Write side version), plus a Role switch (Main character, Side character, Played by you). Lacy writes main_character, side_character or player_character with a side line; "Start talking to Ana and Ben" opens a story with every main character, the side characters in its side list and you playing the one set to Played by you. Drafts with old NPC and persona cards are read as side characters and the one you play.
- **Forms follow-ups.** Forms (a character's other looks or selves, `src/core/forms.ts`) work on character cards and on NPC cards linked to one. Not yet: Forms on personas and on plain NPC cards; carrying Forms in exported cards (a `laisee_forms` extension on V3, like `laisee_also`); and a "who knows" list that updates itself when a character learns the secret in the story.

## Expressions

- **Foreign language support.** Expressions are built around English today. What already works in any language: keywords and "Also matches" words keep accented and non-Latin letters (`Être`, `怒り`), an exact keyword in a mood or \*action\* matches, and the model can name any keyword in its hidden tag. The gaps:
  - **Mood families beyond English.** The near-synonym fallback (`src/core/moodFamilies.ts`, "amused" → `happy`) only knows English words. Add tables for other languages, chosen by a language setting (per story or app-wide), or let players add their own families.
  - **Languages without spaces.** Moods are split into words at spaces and punctuation, so a Japanese, Chinese or Thai mood reads as one long word and only matches a keyword that is the whole phrase. Split with `Intl.Segmenter` instead.
  - **Word forms.** Matching is exact, so inflected forms (French `fâchée` vs `fâché`, German `wütend`/`wütender`) miss unless listed under "Also matches". Consider light per-language stemming, and optionally ignoring accents (`fache` = `fâché`).
  - **Phrase breaks.** Phrases end at Latin punctuation; add full-width and other scripts' marks (`、。！？`, `؟`, `।`).

## Visual Novel view

Built: sprites (full-body pictures, a main one plus keyword variants picked by the same moods as expressions) on their own page per character and persona, and a Chat / Visual novel switch in the Scene pane. The Visual Novel view shows the location picture, the sprites of the story's character, NPCs named in the latest reply (up to two) and, optionally, the player, behind one large see-through text box with the latest message, paged and without a name label so it reads like a novel (names stay in the Log). A reply opens with the player's own line that it answers, so the two read as one passage; half-open *actions in the player's lines show in italics. A Log button shows earlier messages, and a "Box" button beside Hide text sets how dark the text box is. Each location picture (main image and every variant) has its own sprite lighting, Brightness and Warmth, with a live preview of Lacy, the test sprite, on the Pictures page. Sprites fade into a new mood or Form and onto and off the stage, at a speed set in Settings > Appearance (Off swaps at once, and the system's Reduce motion always does). Each sprite picture has a framing preview (Frame on the Sprites page): a black stage with white composition lines (thirds, centre, horizon, floor and height marks) where the sprite is dragged into place, zoomed and cropped, and set to how far back from the camera it stands, so the cast stays in proportion; another character, persona or Lacy can stand beside it to compare heights. An Auto button (and "Auto-frame all sprites" on the Sprites page) finds the figure by its see-through background and centres it with its head at a standard height and its feet on the floor, so auto-framed characters come out in proportion with no fiddling; the stage can show the test forest behind instead of black. Each scale (Size, Distance and the four crops) snaps to ticks every 10% and takes a typed value (Size as a percent of the stage height, 20–400; the others 0–100% along their scale), so comparable sprites can be given exactly the same value; "Save for all" gives one framing to every sprite of a character. Variants follow the main sprite's framing until they're given their own. NPC cards have sprites too: a Sprites row in the NPC card opens its own Sprites page (main sprite, mood variants, Frame, Auto and Save for all, with NPCs among the sprites to stand beside), and a linked NPC's row shows its source card's sprites with a button to that card's page. NPCs stand on the Visual Novel and RPG stage when a reply names them, with the location's lighting and the same fades as everyone else, and the mood set for them in the chat header picks a variant. When a sprite changes to another mood or Form, or someone new steps onto the stage, the text box steps aside for a moment and the prompt box waits until it's back; the pause follows the same fade setting (about half a second at Fast, a second at Normal, 1.6 seconds at Slow, none at Off). Still to come:

- **Who's on stage from the model.** NPCs step on stage when the latest reply names them. Let the model name who is present (like the expression tag), so someone who stays silent still stands there, and so a name mentioned in passing doesn't bring them on.
- **NPC expressions on stage.** NPC sprites follow the mood the player set for them in the chat header, but the model's hidden tag only describes the story's own character. A per-NPC tag would let their sprites change too.
- **Sprites in character cards.** Import and export sprites with V3 cards and CharX (SillyTavern keeps full-body art as expressions, so a "these are sprites" choice on import), and zipped sprite packs on the Sprites page (single images and zips already work).
- **Sprite placement.** Per-sprite height and offset are covered by the framing preview; still to come are left/centre/right slots the player can set.
- **Typewriter text and auto-advance.** Reveal text at a set speed, and turn pages by themselves after a pause.
- **Per-story view.** The view is one app-wide setting today; remember it per story.
- **Sliding on stage.** When someone steps on or off, the others jump to their new places; let them slide there.
- **More sprite lighting.** A soft fade when the lighting changes (a relit sprite switches at once today), lighting from a side (a gradient across the sprite for a fire on the left), and letting the model or a time-of-day setting nudge it ("dusk" warms and darkens every location).
- **Background removal.** Draw Things draws sprites on a plain background; cut it out automatically so sprites stand in the scene without a box behind them.

## RPG mode

Built: a third view beside Chat and Visual novel (Scene pane > View > RPG), where the player picks what to do next from choices the model offers.

- **Look.** A lighter take on the Visual Novel view: no box. The text sits on a soft black shade along the bottom of the stage, clear at its top and darkening to near-black at the bottom edge, in white and centred. It pages the same way as the Visual Novel box (click, Space or the arrows), and the top row's Box button sets how dark the shade gets.
- **Choices.** In RPG mode the prompt asks the model to end each reply with up to 3 options for the player's next move, in a `<laisee-choices>` block that never shows in the text: short lines in the player's own voice, an action ("I ask about the map.") or something they say, in quotes, which never say how anyone reacts. They show as a stack of rounded, dark see-through buttons with a small diamond marker, on the right above the text; the stage is laid out as a column, so they can never cover it. Picking one (or pressing 1, 2 or 3) sends it as the player's own message, so it's their turn like anything typed (the "follow the player's lead" rule applies). A fourth option, always there, is a write-in that takes the place of the prompt box, with Stop in it while a reply is written. A reply that comes back without options gets them from a short second call. Every version (Reroll) keeps its own options; Continue takes the new ones; old options are never sent back to the model. With Character's Thoughts on, the options come after the thoughts block.
- **Controls.** Log, versions, Reroll, Continue, Edit, Delete, Location, Box and Hide text sit in the same row as the Visual Novel view, the Tone and Mood switchers and Thoughts stay where they are, and Show me on stage works the same. Sprites, lighting, framing, the sprite fade, the stage-change pause (choices and the write-in wait with the text) and Dynamic Shots all work as in the Visual Novel view.

Still to come:

- **Choices after the last page.** Hold the options back until the player has read to the last page of a long reply.
- **Choices with effects.** Tie options to the RPG systems below (a skill check, an item used).

## Dynamic Shots

Built: a Dynamic Shot is a card picture of its own, separate from Expressions and Sprites: a special pose, a close-up or another "point of interest" shot that cuts in over the background and sprites for a moment in the Visual Novel and RPG views, to make scenes more cinematic. Any card can hold them: characters, personas and every narrative card type (locations, items, NPCs, lore and the rest), each with a "Dynamic Shots" row in its editor that opens the card's own Dynamic Shots page. A shot cuts in as a slanted triangle by default, with a fixed shape and angle, or as a circle or square (Settings > Appearance > Dynamic Shot shape), with a thin light outline, while the scene behind is darkened with a see-through overlay. The picture always covers the whole slice, so the slice never shows anything past the picture's edges; dragging a shot's preview on its page chooses which part of the picture the slice shows. Each shot has a whitelist of keywords (whole words or phrases, any case) and fires when one comes up in a reply or in the player's line it answers; if two shots could fire in one reply, the keyword mentioned first wins. After firing, a shot rests for 5 turns by default, which can be changed per shot (0–99). A shot firing uses the same text box pause as a sprite change. It stays only while the reply that fired it is the latest message, and fades out when the player sends their next prompt, rerolls or uses Continue. The shots of the story's character, the player's persona and the cards attached to the story (not switched off) can fire, and a linked NPC brings its source card's shots too. Dynamic Shots are off in Chat mode. Still to come:

- **Shots from the model.** Let the model name a shot (like the expression tag) instead of relying on keywords alone.
- **More placement.** A per-shot side (left or right) and mirrored triangle, so two shots in a row can alternate, and a zoom alongside the focus point.
- **Shots in character cards.** Carry Dynamic Shots in exported V3 cards and CharX.

## Platform

- **Signed installers.** Apple Developer ID signing and notarization for macOS ($99/year), and a code-signing certificate for Windows, so players don't see "unidentified developer" warnings.
- **Extensions or plugins.** A safe way for others to add features.
- **Cloud model APIs.** Optional connectors for hosted models, such as Claude or OpenRouter.
- **iOS port.** See below.

## Media

- **Image generation.** Portraits and expressions can already be drawn with Draw Things on the Mac (Settings > Pictures, then Make pictures on a character's Expressions screen), with one look, style and seed per character and expressions started from the main portrait. Still to come:
  - **Other picture apps.** ComfyUI (its own workflow API, on port 8188), and Automatic1111 and Forge (the same `/sdapi/v1` API Draw Things speaks, so mostly a matter of a server-type choice, auto-detect on port 7860 and an optional login). These matter most for Windows and Linux, where Draw Things doesn't run.
  - **A built-in engine.** Bundle stable-diffusion.cpp so pictures work with nothing else installed: download a model from inside LAISEE, run it on the GPU (Metal, CUDA or Vulkan), and pick a size that fits the computer's memory.
  - **Picture settings per request.** Choose the model, size and steps in LAISEE instead of in Draw Things, and a portrait size preset.
  - **Draw Things over gRPC.** Its faster gRPC server, with the optional shared secret, and servers on another computer on the network (LAISEE only reaches this computer today).
  - **Scene art.** Location cards already have a main image and landmark variants (drawn on their Pictures screen, shown in the Scene pane). Still to come: a picture of the current moment in a story, and NPC portraits.
  - **Location pictures in the chat.** Done: the current location's picture sits behind the chat, with see-through bubbles and Settings > Appearance sliders. Still to come: let the model name the view it describes (like the expression tag) instead of relying on keywords alone, per-story backdrop settings, and a slow pan ("Ken Burns") option for still pictures.
  - **Character consistency.** IP-Adapter or a LoRA trained on the main portrait, for faces that stay the same across very different expressions.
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

## Pacing switch

A per-story pacing setting beside Tone (slow burn, steady, brisk) that adjusts how hard the always-on pacing line pushes the scene forward. Today every story gets the same "keep the story moving" line (`src/core/pacing.ts`).
