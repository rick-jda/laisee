# Future features

Features still to build, to revisit in later builds. Everything already built is listed in `current_features.md`; where an area is partly built, its section here says only what's left.

## Chat and story

- **Branching chats follow-ups.** Branching chats are built. Still to come:
  - **Branch overview.** A map of the story's branches to jump to any of them, with names for branches.
  - **Edit as a new branch.** Editing an earlier player message could keep the original and start a branch from the edited one.
  - **Export every branch.** The JSON backup holds only the branch on show.
- **Group chat follow-ups.** A story can already hold several Main characters with no lead, plus side characters. Still to come:
  - **Turn order.** Let the player choose who answers next, or have the Mains take turns in separate replies instead of one shared reply.
  - **Narrator alongside characters.** Let the built-in Narrator join a story that has Main characters, to describe the world and voice passing people, while the character cards speak for themselves. Today adding a Main to a Narrator story replaces the Narrator.
- **Always-sent check.** Keyword-first sending is built for new cards. Still to come: a line in the Scene pane or Inspect prompt saying how many tokens the always-sent cards of the open story take, with a one-click "Send by keyword" for Lore, NPC, Item and Custom cards still set to Always (older cards and imported lorebooks keep their setting today).
- **Recursive lore triggers.** Let a fired card's text trigger further cards.
- **Chronicle follow-ups.** A full rewrite of the recap from every entry (today it's extended from the previous one), a catch-up pass when swiping to an older reply version the chronicle never read, and re-reading the reply after an edited player message.
- **Semantic chronicle search.** Embeddings alongside keyword search, so the chronicle can recall events described in different words.
- **Story import and restore.** Stories export as Markdown or a full JSON backup, but nothing reads the backup back in. Add "Import story" to restore a backup, with its reply versions, chronicle and attached cards.
- **Lorebook depth.** Per-card settings SillyTavern players expect: insertion depth (how far back in the chat the card's text goes), a chance to fire, scan depth (how many recent messages are searched for its keywords), and groups where only one card of the group is used when several match.
- **Random Event cards.** A new card type holding a short description of a setpiece, scene or other event that can happen during the campaign. Attaching one lets the player seed a campaign with special interactions or events they want to happen at a random chance, instead of steering the model toward them deterministically. Settings on the card:
  - **Probability of occurrence.** Default 30%.
  - **Location limits.** Only fire in the chosen locations (for example only in Moongrim Forest and Goblin Cave). Default: anywhere.
  - **Characters involved.** Chosen from the card list.
  - **Repeatable.** Yes or no. Default: no.
  - Because the card is only a short prompt fed to the model, the player can describe a repeatable event loosely so repeats are unlikely to play out exactly the same (a bandit attack could vary in the number of enemies, how prepared they are, or what they're after).
  - Internally, a short instruction could be sent with the event telling the model to adapt it to whatever context it triggers in, so the interruption still makes sense in the scene.
  - Open question: what the probability is measured per (each reply, each scene, or each arrival at a location), and whether a cooldown keeps two events from landing back to back.
- **Edit the system prompt from "Inspect prompt".** Let the player edit the system prompt directly in the "Inspect prompt" view, not only read it.
- **Optional cap on recent messages.** A "keep at most N recent messages" setting for players who want a shorter history than the context would allow.
- **Create sequel follow-ups.** Create sequel is built: a new story with its own campaign ID, sequel-only Campaign-Specific Details written from the original and reviewed by the player, its own "Previously on…", Relationships and Open threads cards, and Sequel to / Continued in links, and the sequel can be planned in Lacy's chat. Still to come:
  - **Time skip.** A choice of "right after", "weeks later" or "years later" that the details and opening follow.
  - **Linked saga.** Chains of three or more stories kept in order, with the whole chain reachable from any part.
  - **Bridging opening on the review screen.** Planning a sequel with Lacy can write a bridging opening; the review screen still has it typed or left empty.
  - **Keep an unfinished review.** The review screen is lost if the app closes; save it with the story.
  - **Carry the original's details.** Decide whether the original campaign's own Campaign-Specific Details should carry into the sequel by having its ID added to them.
- **Genre card follow-ups.** Genre cards are built. Still to come:
  - **Blended genres.** Two genres at once ("Romance + Horror") instead of writing a blend by hand.
  - **Genre in shared cards.** Exported character cards carry a genre as an always-on lorebook entry; mark it so LAISEE reads it back as a genre on import.

## Narrative Arc and Trope cards

Built: arcs with beats, Beat reached / Hold on current beat and the beat strip, tropes with Target card (none, or several that must all match), pins and tracked progress (see `current_features.md`). Still to come:

- **Arc place per branch.** Where an arc stands is kept per story; a branch could keep its own beat, as it keeps its own location.
- **Arcs and tropes from Lacy.** Quick start and the sequel planner could write Narrative Arc and Trope cards along with the rest.
- **Beat labels.** An optional short name per beat ("Midpoint") for the strip and the prompt.

## Character cards

Import of V1, V2, V3 and CharX cards and export as PNG or JSON are built. These are the gaps left:

- **"Shorten to fit" on import.** Today a field over its limit only turns red in the editor. On import, flag oversized fields and offer a "Shorten to fit" button that asks the model for a summary within the limit. Nothing is cut silently. The summarizers exist already (`src/core/persona.ts` for the character you play, `src/core/side.ts` for side versions); generalize them to any field and limit.
- **Export as CharX.** Write the zip format too, for apps that prefer it over PNG.
- **Standalone lorebooks.** Import SillyTavern World Info and Chub lorebook JSON files that aren't attached to a character, as a set of lore cards, and export lore cards the same way.
- **Campaign-Specific Details in exported cards.** Details stay in the library today; exporting them (as a `laisee` extension) would only help between libraries that share campaign IDs.
- **Save button on every editing page.** A visible Save for the character at every level of editing, including the Expressions, Sprites, Dynamic Shots and Forms pages and each Form's own pages, not only in the main character editor.
- **Forms follow-ups.** Forms (`src/core/forms.ts`) work on every character, including the one you play and side characters. Your own messages, and the Author's note sent with them, can switch Forms with `[Form]` brackets. Not yet: extra per-Form bracket words (only the Form's name and display name match now), an opt-in Auto for your character so the story can transform you, carrying Forms in exported cards (a `laisee_forms` extension on V3, like `laisee_also`), and a "who knows" list that updates itself when a character learns the secret in the story.

## Expressions

- **Foreign language support.** Expressions are built around English today. What already works in any language: keywords and "Also matches" words keep accented and non-Latin letters (`Être`, `怒り`), an exact keyword in a mood or \*action\* matches, and the model can name any keyword in its hidden tag. The gaps:
  - **Mood families beyond English.** The near-synonym fallback (`src/core/moodFamilies.ts`, "amused" → `happy`) only knows English words. Add tables for other languages, chosen by a language setting (per story or app-wide), or let players add their own families.
  - **Languages without spaces.** Moods are split into words at spaces and punctuation, so a Japanese, Chinese or Thai mood reads as one long word and only matches a keyword that is the whole phrase. Split with `Intl.Segmenter` instead.
  - **Word forms.** Matching is exact, so inflected forms (French `fâchée` vs `fâché`, German `wütend`/`wütender`) miss unless listed under "Also matches". Consider light per-language stemming, and optionally ignoring accents (`fache` = `fâché`).
  - **Phrase breaks.** Phrases end at Latin punctuation; add full-width and other scripts' marks (`、。！？`, `؟`, `।`).

## Visual Novel view

The view itself, sprites, lighting, fades, framing, the stage-change pause, the last-three-speakers stage with its present list, typewriter text and auto-advance are built. Still to come:

- **Stage size.** Three places is fixed; a setting for two to four.
- **Sprites in character cards.** Import and export sprites with V3 cards and CharX (SillyTavern keeps full-body art as expressions, so a "these are sprites" choice on import), and zipped sprite packs on the Sprites page (single images and zips already work).
- **Sprite placement.** Per-sprite height and offset are covered by the framing preview; still to come are left/centre/right slots the player can set.
- **Per-story view.** The view is one app-wide setting today; remember it per story.
- **Sliding on stage.** When someone steps on or off, the others jump to their new places; let them slide there.
- **More sprite lighting.** A soft fade when the lighting changes (a relit sprite switches at once today), lighting from a side (a gradient across the sprite for a fire on the left), and letting the model or a time-of-day setting nudge it ("dusk" warms and darkens every location).
- **Background removal.** Draw Things draws sprites on a plain background; cut it out automatically so sprites stand in the scene without a box behind them.
- **Depth-map parallax.** Run a local monocular depth model (such as Depth Anything V2) once on each location picture, main and landmark variants, and keep the small grayscale depth map beside it. Use it for a subtle 2.5D parallax of the background on the VN and RPG stage, a soft depth-of-field blur behind the sprites, and optional occlusion so a sprite can stand behind a foreground tree or table. It should work with the travel transition's Ken Burns move and the per-location sprite lighting. Cheap to store and fine on a Mac; for the iOS port, pick a small model or skip the depth pass on weaker devices.
- **Speaker head icon.** A small portrait of whoever is speaking at the right edge of the VN and RPG text box, cut from their current sprite. It's the fallback when the stage has no room for the speaker as a full figure: in Vertical mode (see the iOS port), and in landscape with "Show me on stage" off for first-person play.
  - **Crop.** Set once per character (and per Form) in the existing sprite framing preview, with the top third of the sprite as the default. A fixed top third can miss the face on sitting, crouching or zoomed-out art.
  - **Mood.** The icon uses the same sprite variant as the full figure and crossfades with it, so expressions still show.
  - **One at a time.** It shows the current speaker only. In first-person play it shows whoever is talking to you and never your own character.
  - **Lighting.** The location's Brightness and Warmth apply to the icon as they do to the sprite.
- **Core Sprites in play.** The Core Sprites (Neutral, Ready, Action, Attack, Defend, Injured, Defeated, Dying) are built on the Sprites page, and a pose with keywords already shows in normal play like a mood sprite. Still to come:
  - **Engine triggers in RPG mode.** Deterministic actions call poses by name: a character who attacks shows Attack; the one attacked flashes Injured unless they were Defending (then Defend); Ready before a fight, Action mid-move, Defeated and Dying as a fight ends. Tied to the RPG systems below.
  - **Genre reinterpretation.** The same fixed slots read differently per mode, such as a dating-sim mode where Attack is a flirty move (flaunting, showing off an outfit), Defend hides their face or modesty, and Injured is a blush or flustered pose. The poses keep their names; each mode says what they mean.

### Location travel and title cards

The travel transition, title cards and their styles are built for moves made with "Move to X?". Still to come:

- **Story-driven moves.** When the story itself moves the scene (the chronicle notices everyone went to the harbour), play the same transition; today the picture crossfades and the sprites stay.
- **Title cards in the chat view.** A slim banner announcing the new place above the travel reply.
- **More title card choices.** A subtitle line per location ("Three days' ride north"), a custom font per style, and a hand-drawn map style.

## RPG mode

The RPG view, model-offered choices, the write-in and the shared stage controls are built. Still to come:

- **Choices after the last page.** Hold the options back until the player has read to the last page of a long reply.
- **Choices with effects.** Tie options to the RPG systems below (a skill check, an item used).

## Dynamic Shots

Dynamic Shots are built: keyword cut-ins on any card in the Visual Novel and RPG views. Still to come:

- **Shots from the model.** Let the model name a shot (like the expression tag) instead of relying on keywords alone.
- **More placement.** A per-shot side (left or right) and mirrored triangle, so two shots in a row can alternate.
- **Crop, resize and rotate.** Edit each shot's picture on its Dynamic Shots page: crop it, resize (zoom) it inside the slice, and rotate it, beyond today's drag-to-choose focus point.
- **Cut-out shape per shot, or none.** Choose each shot's cut-out shape (triangle, square or circle) instead of one app-wide setting in Settings > Appearance, or turn the cut-out off so the shot shows the whole picture.
- **Shots in character cards.** Carry Dynamic Shots (and each Form's own shots) in exported V3 cards and CharX.

## Platform

- **Signed installers.** Apple Developer ID signing and notarization for macOS ($99/year), and a code-signing certificate for Windows, so players don't see "unidentified developer" warnings.
- **Extensions or plugins.** A safe way for others to add features.
- **Sampler follow-ups.** Sampler settings and presets are built. Still to come: presets that follow a model name across connections, more samplers (typical-p, top-n-sigma, mirostat, presence and frequency penalties, DRY sequence breakers and range, sampler order), and importing SillyTavern preset files.
- **Text-completion mode.** Send a single prompt to `/completions` with instruct templates (ChatML, Llama 3, Mistral, Alpaca and others) instead of the chat API, for models whose built-in chat template is missing or poor, and for full control over formatting.
- **Image input follow-ups.** Attaching pictures for vision models is built. Still to come: letting the model see the current location's picture (or a character's portrait) when asked, so it can describe the scene from it.
- **Cloud model APIs.** Optional connectors for hosted models, such as Claude or OpenRouter.
- **iOS port.** See below.

## Media

- **Image generation.** Drawing with Draw Things on the Mac is built. Still to come:
  - **Other picture apps.** ComfyUI (its own workflow API, on port 8188), and Automatic1111 and Forge (the same `/sdapi/v1` API Draw Things speaks, so mostly a matter of a server-type choice, auto-detect on port 7860 and an optional login). These matter most for Windows and Linux, where Draw Things doesn't run.
  - **A built-in engine.** Bundle stable-diffusion.cpp so pictures work with nothing else installed: download a model from inside LAISEE, run it on the GPU (Metal, CUDA or Vulkan), and pick a size that fits the computer's memory.
  - **Picture settings per request.** Choose the model, size and steps in LAISEE instead of in Draw Things, and a portrait size preset.
  - **Draw Things over gRPC.** Its faster gRPC server, with the optional shared secret, and servers on another computer on the network (LAISEE only reaches this computer today).
  - **Scene art.** Location cards already have a main image and landmark variants (drawn on their Pictures screen, shown in the Scene pane). Still to come: a picture of the current moment in a story.
  - **Location pictures in the chat.** Let the model name the view it describes (like the expression tag) instead of relying on keywords alone, per-story backdrop settings, and a slow pan ("Ken Burns") option for still pictures.
  - **Character consistency.** IP-Adapter or a LoRA trained on the main portrait, for faces that stay the same across very different expressions.
- **Text-to-speech and voice input.**

## RPG systems

- **Game mechanics.** Stats, dice, inventory and quests built on the existing card types (locations become map nodes, side characters and items become game objects).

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
| Side version (side characters and the one you play) | 1,500 | 500 |
| Premise card | 2,000 | 800 |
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

- **Caps per story** (mobile only): 1 premise, 3 rules, 5 locations, 6 side characters, 6 items, 10 lore cards and 8 custom cards attached at once. Cards beyond a cap stay in the library; the scene panel says which to detach. `<<term>>` cards count toward the custom cap.
- **Background passes.** Chronicle updates every 3 replies by default, keyword scanning looks at the last 2 messages instead of 4, and scene tracking rides on the same pass.
- **Importing desktop cards.** A card over the mobile limit is kept whole but flagged, with a "Shorten to fit" button that asks the model for a summary within the limit. Nothing is cut silently.
- **Vertical mode.** A portrait layout for the VN and RPG views on iPhone (and narrow windows on desktop): the location picture on top and the text box below, with room for one figure on stage. Other speakers show as the speaker head icon in the text box (see the Visual Novel view).
- **Sync.** Moving stories between Mac and iPhone via the JSON story export first; iCloud sync later.

## Pacing switch

A per-story pacing setting beside Tone (slow burn, steady, brisk) that adjusts how hard the always-on pacing line pushes the scene forward. Today every story gets the same "keep the story moving" line (`src/core/pacing.ts`).
