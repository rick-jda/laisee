# Current features

Everything LAISEE does today, as of PR #133 (10 December 2026). What's planned next is in `future_features.md`.

## Models and connections

- **Local model servers.** Ollama, LM Studio, KoboldCpp and llama.cpp server, found automatically on first launch by checking their default ports. Any address that isn't on this computer is refused.
- **Streaming replies** that can be stopped, with errors shown in plain words.
- **Ollama's native API** (`/api/chat` with `num_ctx`), so long stories aren't quietly cut to Ollama's default window.
- **Real context size** read from the server (llama.cpp, KoboldCpp, LM Studio and Ollama), with a warning when it doesn't match the setting.
- **Optional API key** per connection, sent as a Bearer token and kept in the system keychain, never in the database, exports or logs. Clear 401/403 messages, and auto-detect lists servers that need a key.
- **Sampler settings and presets.** Each connection has temperature, reply length and, under Samplers, min-p, top-p, top-k, repetition penalty with its range, DRY (strength, base, allowed length), XTC (chance, threshold) and stop words. An empty box is never sent, so the server's own value applies, and each server gets only what it reads, under its own names: Ollama's native options take min-p, top-p, top-k, repetition penalty, range and stop words; LM Studio takes top-p, top-k, repetition penalty and stop words; KoboldCpp and llama.cpp take everything; other OpenAI-style servers take everything but the range. New connections start on **Balanced** (temperature 0.8, min-p 0.05, DRY 0.8 / 1.75 / 2), and so do connections saved before samplers existed. Built-in presets **Balanced**, **Creative** (temperature 1.0 plus XTC 0.5 / 0.1), **Focused** (temperature 0.6, min-p 0.1, repetition penalty 1.05 over 1,024 tokens) and **Server defaults**; the player can save their own, and each connection remembers its pick, shown as "(changed)" after an edit. Background passes (chronicle, recap, mood) run without the samplers so their short answers stay intact.
- **Image input for vision models.** Attach up to 4 pictures to a message, with the picture button in the corner of the prompt box (Chat and Visual Novel) or beside the send arrow in the write-in (RPG mode), or by pasting or dropping them in. They show as thumbnails to remove before sending, then above your message in the chat (click for full size), in the Visual Novel and RPG log, and as a small thumbnail in their top bar while the reply to them is on. A picture can go on its own, with no text. Pictures are scaled to 1024 px JPEG and kept with the message. They go to Ollama's `/api/chat` as its `images` list, and to the OpenAI-style servers as `image_url` parts. Only the newest 4 pictures in the chat are sent (each counted as about 800 tokens of context); older ones become a "[Ash showed a picture here.]" note in the text, with your character's name. LAISEE asks the server whether the model can see pictures (Ollama's capabilities, LM Studio's model list, llama.cpp's `/props` with `--mmproj`, KoboldCpp's version info). When it says no, the button is greyed out, naming vision models to switch to, and pictures already in the story reach the model as a note. When the server doesn't say, the button works with a word of warning. Exports note pictures in the Markdown transcript and keep them in the JSON backup.
- **First-run guide.** A welcome page that suggests installing Ollama, gives `ollama pull` commands to copy, and checks again every 5 seconds until a server appears.

## Stories and chat

- **Saved stories** in one SQLite file (`laisee.db`), kept between launches.
- **New story** with the built-in **Narrator**, who narrates in second person, describes the world and voices everyone the player meets. Editable, not deletable, with Reset to original. A story with no character is told by the Narrator.
- **Starter story.** Wren the lighthouse keeper, with a premise, a rule, three locations, an NPC, an item and a lore card.
- **Reply versions.** Rerolls are kept as versions with ‹ › arrows. Edit and Delete on messages.
- **Branching chats.** **Branch** on any earlier message starts a new branch from it: from a reply, the player's next message starts the branch; from the player's own message, a new reply is written at once. "Back to where I was" returns before anything is written. Where the story forks, a "‹ 1 / 2 branches ›" switcher on the message (and in the Visual Novel and RPG bar) moves between branches, and each opens at its newest message. The story reopens on the branch last shown. Everything read from the chat follows the branch on show: the prompt's history, stage speakers, Forms, saved moods and portraits, and Dynamic Shots with their cooldowns. The location and the chronicle are kept per branch too. Deleting a message joins what followed it, on every branch, to the message before it. Exports hold the branch on show.
- **Create sequel** (⋮ menu). Starts a new story that continues the open one, with its own campaign ID ("The Drowned Bell II", `drowned-bell-ii`), the same main and side characters, the same character you play, the attached cards, location, genre and system prompt. Nothing is copied and the original story and cards are never changed: a review screen lists each character and card, and the model writes for each one what the original (along the branch on show) changed about it, from the chronicle entries about it, the recap and the closing messages. Main characters, the character you play and the premise always get one; anything else only when the original mentions it, and "nothing changed" leaves it out. Each entry can be edited, rewritten or unticked, and Stop keeps what's written. The title, campaign ID and an optional opening message (empty starts with your own first message) are set there too. **Create sequel** saves each kept entry as a Campaign-Specific Details entry naming only the sequel's ID, and opens the sequel. The Scene pane shows "Sequel to …" and "Continued in …" under the campaign ID, each opening that story. The review isn't kept if the app is closed.
  - **Previously on…, Relationships and Open threads.** The review also writes three cards of the sequel's own, first, from the original's chronicle (out-of-date entries left out), recap and ending: a "Previously on …" recap of the story so far, a relationship ledger with one line per pair of characters ("- Wren and Ash: Wren trusts Ash and owes Ash a debt…"), and a list of open threads (unresolved hooks, promises, debts, mysteries). They sit under "Carried into the sequel" above the per-card entries and can be edited, rewritten or unticked the same way; when the model finds no relationships or threads, no card is made unless you write one. Create sequel saves each kept one as a new always-sent Custom card ("Previously on The Drowned Bell", "Relationships after …", "Open threads from …") attached to the sequel only, so the original never sees them; they go into the prompt ahead of other always-on cards, in that order, and can be edited like any card. The recap is the sequel's opening: in Chat it sits above the first message (open while the story is new, folded later), and in Visual Novel or RPG it covers the stage until you press Begin. A sequel of a sequel doesn't inherit the earlier sequel's three cards; they're passed to the model so the new ones keep the saga's history.
- **Prompt box.** In Chat and Visual Novel, three small icons sit in the prompt box's bottom-right corner: the picture button, a pen (Impersonate) and a filled arrow (Send, or Enter), which turns into a Stop square while a reply or an impersonation is being written. Each has a tooltip. The Author's note keeps the right quarter of the box. RPG mode keeps its send arrow inside the write-in.
- **Smart Continue.** Finishes a reply that was cut off; after a finished reply, adds a new one that moves time or the plot forward without writing for the player.
- **Impersonate.** An **Impersonate** button (a small pen icon in the prompt box's bottom-right corner, beside the picture button and the Send arrow, in Chat and Visual Novel), and beside "Add author's note" under the write-in in RPG mode, has the model write your next turn as your own character, in first person ("I", never "you" or your name), when the story refers to you as "you": in the Form you're in now, with the mood you set (or, on Auto, a mood shown in an `*action*`), actions in `*asterisks*` and speech in quotes, matching the length and voice of your earlier messages. For this, the model is given your character's role in place of the storyteller's prompt, with the chat's roles swapped, so it doesn't slip into narrating. The turn streams into the input box to edit, and is never sent on its own. Anything already typed is used as a direction and written out in full; if nothing comes back it's put back as it was. Stop cancels it. The Author's note stays in its field, isn't sent with the impersonation, and still goes out with the message you send. Playing as no one (the story refers to you in third person), it writes your turn in third person instead: a short direction for what happens next or what someone does, never "I" or "you".
- **Hidden reroll** (Settings > Replies, on by default). Each new turn's first reply is written unseen and thrown away, and the second one is shown.
- **Chat formatting.** `*actions*` in italics and `**emphasis**` in bold; no HTML is interpreted.
- **Story export** from the ⋮ menu: a Markdown transcript, or a full JSON backup with every reply version, the chronicle and the attached cards.
- **Story header.** Context meter, ⋮ menu (Inspect prompt, Create sequel, exports), Thoughts toggle, a sliders button that shows or hides the Tone/Mood switchers (a green dot while one is still set), and an arrow that hides or shows the Scene pane.
- **Location picture behind the chat**, fixed while the chat scrolls, with see-through blurred bubbles, a crossfade on changes, and Picture strength and bubble opacity sliders in Settings > Appearance.

## The model's memory

- **Chronicle.** After each reply (every reply, every 2, every 5, or off) a short background call records what changed as one-line entries. Each pass reads every reply on the branch it hasn't read yet (up to six at once), so replies skipped by an every-N setting, a failed pass, or the rest of a cut-off reply finished with Continue are caught up. The pass sees the newest entries, so it doesn't repeat them (near-duplicates are also dropped in code), and a new entry can mark an older one out of date ("Mira healed" over "Mira was wounded"); out-of-date entries show struck through in the Scene pane and are no longer recalled. Entries are tied to the reply version they came from: rerolling keeps the old version's entries, and swiping back brings them back. Editing a reply drops its unpinned entries and reads it again; deleting a reply drops its entries.
- **Chronicle recall.** Entries come back into the prompt when they're out of view, best first within 15% of the context: pinned ones, those whose keywords or cards come up now or tied to the current location, the three just above the memory line (so the model knows what led up to the visible chat), then important ones the recap doesn't already cover.
- **Story recap.** Once ten entries have scrolled out of the model's view, a background call folds them into a short running recap (at most 1,500 characters) sent every turn under "Story so far", with relevant single entries under it. Each branch keeps its own recap. In the Scene pane the player can edit it, or update it now with ↻. Exports include it.
- **Memory line.** A dashed red divider above the oldest message the model still sees.
- **Tick navigator** beside the chat: one tick per message, faint once out of memory, a red tick at the oldest one in memory, with hover previews and click to jump.
- **Context meter** in the header (setup and cards, history, free room, space kept for the reply). Click opens Inspect prompt.
- **Inspect prompt.** Shows every section sent, including tone, mood, genre, pacing and context size rows.

## Scene pane and scene tracking

- **Collapsible categories.** The Scene pane is grouped into View, Characters (Main characters, Playing as, Side characters), Setting (Genre, Current location), Cards (cards in this story with Attach and Create new, plus Fired last turn), Always sent and Chronicle. Clicking a category's name folds it shut; folded, it shows a one-line summary instead (the view, who's in the scene, the genre and location, how many cards, the share of context, how many chronicle entries). Which categories are folded is remembered between launches (setting `sceneFolded`); all start open. The Author's note stays as it is.
- **Campaign ID.** Every story has a short, readable ID unique across your stories, made from its title ("The Drowned Bell" is `drowned-bell`, a second one `drowned-bell-2`; an untitled story's follows the title it gets from your first line). Shown at the top of Setting with Copy and Edit; an edit is saved only while no other story has the ID, and characters' and cards' Campaign-Specific Details that named the old ID follow the change. Branches share their story's ID.
- **Current location** dropdown. Only the current location's card is sent. Stories start in the character's highest-priority location.
- **Confirm location changes.** Mid-story, picking a place in the Current location dropdown asks "Move to Saltmarrow Village?". Yes has the model write a short reply that carries everyone there (with the destination card's description as a hint), and the scene switches once it's written; No puts the dropdown back. Before the first message, or for "Nowhere in particular", the dropdown switches at once.
- **Scene tracking.** The background call reports scene moves. If the story moves the player, the scene follows with Undo; if the player heads somewhere, the move is offered instead. A new place can become a draft location card in one click.
- **Location pictures** in the Scene pane, with a menu to pick one by hand and a line saying why it was chosen.
- **Genre** dropdown (see Genre cards).
- **Cast lists:** Main characters, Playing as, and Side characters, each row with a role switch (see Characters).
- **Cards in this story**, with Attach and **Create new**, which makes a card in the Library and attaches it.
- **Author's note** in the input area: the right quarter of the prompt box in Chat and Visual Novel, and an "Add author's note" button under the write-in in RPG mode that opens the note for whichever option or write-in is picked next. "Remove note after next message" (ticked by default) clears the note once the next reply is written with it; a reroll or Continue of that reply still uses it. Untick it to keep the note for every reply. `*Moods*` and `[Form]` brackets in the note work as if typed in your next message (Send, an RPG option or write-in): they set your mood and switch Forms just like in the message, the brackets come out of the note the model reads (asterisks stay, as in messages), and where the message and the note disagree the message wins. A note with such cues is saved with the message it went out with, so that message keeps its portrait and Form after the note is cleared, and editing the message reads them again. Continue and Impersonate don't read them. The note's tooltip says so.
- **View switch:** Chat, Visual novel or RPG.

## Characters

- **One Characters type.** Main characters, the character you play and side characters are all ordinary character cards; each story says who plays which role. Old personas and NPC cards were moved into Characters automatically (NPC cards are kept in a backup table).
- **Several main characters** in one story, with no lead among them. Each gets a full section in the prompt, with its own system prompt under "How to play …", and `{{char}}` means each card's own name in its own text. A new Main's greetings join the opening message as more versions. The chat portrait is the first Main's; on the stage they count toward the three places like everyone else.
- **Playing as** any character, or no one (with the Narrator as the centre). The played character sends its side version, or its description cut to about 600 characters.
- **Point of view**, under Playing as, saved per story. "Refers to Main character as" picks first person ("I") or third person (the default) for the Main; it's locked to third person, shown read-only, with several Main characters or while the Narrator tells the story. "Refers to you as" is read-only and follows Playing as: second person ("you") when you play someone, third person when you play no one. Both go into the system prompt as a short Point of view section after the Lead line, which wins over any card rule that names a different point of view, and a sequel keeps the story's choice.
- **Side characters** per story, sent when named, every reply, or off.
- **Side Character Mode.** An optional shorter version of a character (about 1,000 characters, up to 1,500), written by the model with **Write side version** and then edited. Forms can have their own. A note says when the card has changed since it was written. Exported as `extensions.laisee.side`.
- **Campaign-Specific Details.** Any number of entries on a character card, each a text box plus a required, comma-separated list of campaign IDs, so one character can have a different history, secret or incarnation in each campaign. An entry is sent only in stories whose campaign ID it names, right after the character's own text, whatever their role (main, side, or the one you play); where the two differ, it wins. Saving refuses an entry with no campaign ID. Suggestions list your stories' IDs, and an ID no story has yet is pointed out. Not exported with the card for now.
- **Character Forms.** Disguises and transformations, each with its own display name, pronouns, appearance, personality, expressions, sprites, Dynamic Shots and side version. A Form can be a **secret**, with a "Who knows" list; everyone else treats it as who it appears to be. The **Form switcher** in the Tone/Mood bar picks Auto, Default or a Form, and on Auto the model can switch Forms with a hidden tag. A Form with a main portrait or main sprite of its own shows it for any mood it has no picture for or has set to No image (a Nun's angry falls back to the Nun, not the default form's angry); a Form without one borrows the default form's mood pictures. **Import from another form** on the Expressions, Sprites and Dynamic Shots pages of a character with Forms copies picked pictures or shots (and optionally the main picture, with its framing) from the default form or another Form; a picture with the same keyword is replaced, and copies are independent afterwards. On a Form's page, the borrowed list's **No image for the main sprite/portrait** button changes only the Form's main picture. In the character editor, one click on a Form opens it and closes the one that was open, and the clicked Form stays where it was on screen.
- **Forms for the character you play.** The character you're playing as has its Forms in the switcher too, as "Name (you)", with Default and its Forms but no Auto: only you change your own Form, and the model is never offered the tag for it. Your Form's side version is sent in place of your usual one, with its "Current form" lines (a secret's "who knows" leaves you out, since you always know). Your portraits, name on your messages and sprite follow the Form, and each message you send keeps the Form you were in.
- **[Bracket] Form switching.** Write a Form's name in square brackets in your own message to switch it: "I turn into a [werewolf]", "I put on the Phantom [Magician] outfit". The word is compared like mood keywords (no case, spaces or punctuation), against the Form's name or its display name. The character's own name in brackets puts that one character back in their default form: "[John] takes off his outfit" (the whole name or one word of it). There are no shared return words, so nobody else changes back. A bracket switches whoever has that Form (you first when more than one does); `[Elinor: Disguise]` names who. It works for your own character and for characters the model plays, and takes over from the Form switcher (a picked Form goes back to Auto, so the Form saved with your message is the one in effect). Brackets that name no Form stay as typed. The model reads the word without its brackets, and the reply that answers your message can't switch that character straight back. Editing your latest message reads its brackets again. Brackets in the Author's note count too (see Author's note). Mood pictures then follow the new Form as usual.
- **Character card import** of V1, V2 and V3 (PNG or JSON) and **CharX**, by button or drag and drop. Embedded lorebooks become lore cards; V3 emotion assets and RisuAI-style asset chunks become expressions; fields LAISEE doesn't edit are kept and written back.
- **Character card export** as PNG (V2, plus V3 with expressions when there are any) or JSON.
- **Length limits** on every field and card type, with live counters (amber at 90%, red when over). Imported text over a limit is kept and flagged, never cut.
- **Shorten to fit** for making a character into the one you play: the model summarizes the card to about 600 characters, falling back to a cut at a sentence that says so.

## Narrative cards and the Library

- **Card types:** Genre, Premise, Location, Lore, Item, Rule and Custom, each with keywords, priority and when it's sent (always, on a keyword, while it's the current location or genre, or off).
- **Campaign-Specific Details on every card.** Genre, Premise, Location, Lore, Item, Rule and Custom cards have the same Campaign-Specific Details entries as characters (text plus required campaign IDs). Whenever the card is sent in a story whose ID an entry names, the entry follows the card's own text (on a Rule, under its bullet), and a card with no text of its own is still sent there. So a place can be ruined, an item lost or a faction fallen in one campaign while the card stays as it was everywhere else. The Scene pane's Campaign ID note lists the cards with details for the open story too, and renaming the ID updates them.
- **Keyword cards** fire on whole-word matches in the last 4 messages, capped at 25% of the context, highest priority first.
- **`<<term>>` shortcut.** Wrap a term in double angle brackets and the model writes a custom card for it after the reply, attaches it and saves it to the Library, or offers to update an existing one.
- **Library** in the sidebar: Narrative cards with an entry per type (Characters, Genres, Premises, Locations and the rest), each with a count. A character summary pane with Start story and Edit character.
- **List or Cards view**, with picture tiles, remembered between launches.
- **New card popup** with every type and a one-line hint for each.

## Genre cards

- A **Genre** card holds a story's tropes, prose style and pacing (up to 800 characters, since it's sent every turn).
- A story can have several; the Scene pane's Genre dropdown sets the current one, and a swap takes effect on the next turn. It's sent after the Rules and before the Premise, as its own line in Inspect prompt.
- **Starter genres:** Fantasy, Science fiction, Noir, Horror, Mystery, Romance and Slice of life, from "Add starter genres".
- **Create with Lacy:** a genre chat under Genres. Lacy asks about the genre's tropes, conventions, tone and themes, style, pacing, stakes and things to avoid, then writes the card as short labelled lines in the side pane. Edit it there, Save to library, and ask for changes; Update in library saves over the same card. The chat is kept until Start over.
- **Refine with Lacy** on a saved genre card opens it in that chat to rework it.

## Steering the model

- **Tone switcher.** Auto, nine presets, or Write in…
- **Mood switcher** with separate slots for a character and for your own character, each with presets, Auto or Write in…, and a readout of the mood in effect. Your mood can also be set in the chat by an asterisk before, after or around a word (`*very angry`), in your message or in the Author's note (the message wins).
- **Switcher help behind "?".** The texts that explain how a switcher is used sit behind a small **?** beside its readout and show on their own row when clicked: the asterisk mood hint beside your own mood, and beside the Form switcher a short note on `[Form]` brackets and `[Name]` to go back, worded with that character's name and first Form.
- **"In effect" borders.** Tone, Mood and the Author's note turn green while they shape the prompt.
- **Always-on prompt lines**, sent even when a card brings its own system prompt:
  - **Pacing:** characters act on their own wants and every reply adds something new.
  - **Style:** no repeated sentences or openings, no stock AI phrases, show rather than tell, never write the player's part. A no-repeat reminder rides on the newest message.
  - **Cast:** the list of named characters; no invented named characters or crowded scenes.
  - **Follow the player's lead:** the player's newest turn, labelled `[Name's turn]`, sets the direction and its consequences come first.
- **Strict-template friendly.** Turns always alternate and start with the player.

## Character's Thoughts

- An optional strip with what a character is thinking after each reply, from a hidden `<laisee-inner>` block (who, mood, thoughts), with a short fallback call when the model leaves it out or cuts it off.
- Only the latest thought goes back to the model. Reasoning blocks (`<think>` and the like) are always stripped.
- **Blur** spoiler mode, **Change character** to follow someone else's thoughts (saved per story and steering the model), and a Narrator's aside when no one else is in the scene.
- Placed above the prompt box (default) or under the story header, with a small mood-matched portrait.

## Expressions

- **Extra portraits** per character, picked by the model with a hidden tag on each reply, falling back to the main portrait. With several Mains the tag names each one ("Ana: smug; Ben: calm").
- **Expressions screen:** drop images or a zip (file names become keywords), set the main portrait, keywords and **Also matches** words, and a **Try a mood** box.
- **Matching** word by word within one phrase, with an English mood-family fallback ("amused" → happy) and a "none" answer for the model.
- **Your own portrait** follows your mood, then `*actions*` in your message.
- **Each message keeps its look**: the mood in effect is saved with it, per version.
- **Big portraits** (72 px) beside messages, yours on the right.

## Pictures with Draw Things

- **Settings > Pictures:** the Draw Things address with Test, and a style line for every picture.
- **Make pictures** on the Expressions, Sprites and location Pictures pages: a per-card look (filled in from the card by the model), a fixed seed, a main picture and variants started from it, each previewed with Keep, Try again or Discard.

## Locations

- **Main image and landmark variants** per location card, picked by keywords in the dialogue, with Also matches words and a Try a line box. Kept up to 1024 px.
- **Sprite lighting** per picture: Brightness and Warmth for sprites standing there, with a live preview of Lacy, the test sprite. Variants follow the main image's lighting until given their own.

## Visual Novel view

- The location picture fills the stage, with **sprites** in front: up to three characters, the **latest speakers first**. Main and side characters count the same, and so do you when "Show me on stage" is on (your own messages make you a speaker). A newcomer takes the place of whoever spoke longest ago, so the others keep their places.
- **Who's present.** The model's hidden tag also lists everyone still in the scene. A character who is present but silent keeps their place (or takes a free one, the most recent speaker first, with the mood they last had), and anyone who leaves steps off right away. Speakers always win a place over silent characters. You are never taken off by the list. Older replies without the list work as before.
- **Who spoke comes from the hidden tag.** With side characters who have sprites (or several Mains), the tag names everyone who speaks or acts in the reply with their mood ("Ana: smug; Tamsin Hale: wary"), so side characters' sprites change mood on their own; a mood set in the chat header still wins. A reply without names falls back to the first Main plus up to two characters the text names.
- **Sprites** per character and Form: Core Sprites plus mood sprites, picked by the same moods as expressions, on their own Sprites page.
- **Core Sprites.** A fixed set of essential poses in their own gold box at the top of the Sprites page: **Neutral** (the everyday sprite, formerly the main sprite), **Ready**, **Action**, **Attack**, **Defend**, **Injured**, **Defeated** and **Dying**. Later game modes can call on a pose by name. Each pose can also have **Keywords**: with them it shows in normal play when the mood matches, exactly like a mood sprite (a mood sprite with the same keyword wins, and the model is offered the keyword in its hidden tag); without them the pose is kept for game mechanics only. A pose with no picture shows Neutral. Each Form has its own set: a Form with its own Neutral shows that for any pose it lacks, and a Form without one borrows the default form's poses. Each pose can be framed (following Neutral's framing until given its own), will be lit by the location like any sprite once shown, is included in Auto-frame all and Save for all, and can be copied with Import from another form. Dropping a file named after a pose (`attack.png`) fills that pose.
- **One large see-through text box** with the latest message, paged, without a name label; your line opens the reply it answers. Soft fading edges show when there's more to read. A **Log** shows earlier messages.
- **Top row:** Log, versions, Reroll, Continue, Edit, Delete, **Location** (opens its Pictures page), **Auto**, **Box** darkness and Hide text.
- **Sprite fades** for mood and Form changes, entrances and exits (Off, Fast, Normal, Slow; Reduce motion swaps at once).
- **Stage-change pause.** The text box steps aside for a moment when someone changes or arrives, and the prompt box waits.
- **Typewriter text.** A new reply appears a letter at a time (Settings > Appearance: Off, Slow, Normal, Fast; Normal by default) and stops at the bottom of each page. Click the text or press Space to show the rest of the page at once, then again to turn it. Your own line shows at once, earlier messages and versions already written show whole, and typing waits during the stage-change pause. Reduce motion shows the words at once.
- **Auto-advance.** The **Auto** button in the top row (off by default, remembered) turns each finished page by itself after a pause (Settings > Appearance: Short, Normal, Long wait; longer when the words weren't typed out). It stops on the last page and waits during the stage-change pause.
- **Travel transition.** Choosing Yes on "Move to X?" plays the move on the stage: every sprite fades away, the new location's picture fades in slowly and keeps drifting (a Ken Burns zoom and pan) while the travel reply types out, and once it has finished and you can write again, the sprites fade back in already lit for the new place. Reduce motion keeps the steps but drops the fades and drift.
- **Location title cards.** While the sprites are away, a card announces the new place, before the travel reply or after it (Settings > Appearance: Before, After or Off; Before by default). Click it to move on sooner. Each location card can also show **its description** in small print on its title card (off by default), and pick its own style.
- **Title card styles.** **Minimal modern** (thin spaced capitals and a fine rule), **Old fantasy** (Cinzel Decorative capitals between ornaments on a warm glow) and **Cinematic** (letterbox bars, name at the lower left), with a preview in Settings and on each location card.
- **Sprite framing.** A Frame stage with composition lines to move, zoom, crop and set distance, with others standing beside for comparison. **Auto** framing finds the figure and puts every sprite at the same height. Snap ticks, typed values, and **Save for all**.

## RPG mode

- A third view: the stage with the text on a soft shade at the bottom instead of a box.
- **Choices.** The model ends each reply with up to 3 options for your next move (spoken words in quotes), shown as buttons above the text and picked by click or keys 1–3. A **write-in** option is always there in place of the prompt box. A short second call fills in missing options; each version keeps its own.
- Everything else (sprites, lighting, fades, the pause, typewriter text, Auto, Dynamic Shots, Thoughts) works as in the Visual Novel view.

## Dynamic Shots

- A cut-in picture on any card: a special pose or close-up that slices in over the stage in the Visual Novel and RPG views, as a slanted triangle, circle or square (Settings > Appearance), while the scene darkens.
- **Keywords** fire a shot when they come up in a reply or the line it answers; the first-mentioned wins. Each shot rests for 5 turns by default (0–99).
- A shot uses the stage-change pause and fades out on the next prompt, reroll or Continue. Drag its preview to choose which part of the picture shows.
- **Shots per Form.** Each of a character's Forms can have Dynamic Shots of its own (the **Dynamic Shots** button on the Form, beside Expressions and Sprites). While the character is in a Form, only that Form's own shots fire for them, and a Form with none fires none (unlike sprites and expressions, the default form's shots aren't borrowed). The Form counted is the one saved with each reply, so older replies keep the shot they fired. It works for the main character, side characters and linked NPC cards, and the character you play.

## Quick start

- **Lacy**, the campaign assistant, builds a deck by chatting: one card at a time, written right away when asked, with four story ideas to start from.
- **Side pane** of every card, each with Edit and Delete; chips under Lacy's messages open them.
- **One Character card** with a Role: Main character, Side character or Played by you, plus an optional side version with Write side version.
- **Genre** cards from Lacy, one per campaign.
- **Campaign ID and Campaign-Specific Details.** The side pane shows the new campaign's ID (typed, or made from its title) before it starts. **From your characters…** brings a Library character in as they are (main if there's no main yet, else side); their text isn't rewritten. Lacy asks about campaign-specific details for every new character and every one brought in, lists a Library character's existing details, and either adds the new campaign's ID to one of them or writes new details for this campaign (`type: campaign_details`, with `reuse:` and/or content). The same can be done by hand in each character's card. On start, the details are saved on the characters with the campaign's ID.
- **Start the story** in one click ("Start talking to Ana and Ben"): every Main joins, side characters go in the side list, the one you play becomes Playing as, and all cards are saved to the Library.

## Appearance and settings

- Light, dark or system theme, and chat text size.
- Settings > Appearance: Thoughts placement, location backdrop, sprite fade speed, Visual Novel text speed, auto-advance wait and Dynamic Shot shape.
- A **Settings** button at the foot of the sidebar, beside the model tab.
- The LAISEE wordmark with "Local AI Story Engine and Editor" under it.

## Privacy and platform

- No accounts, no telemetry, no network calls except to servers on this computer. The app reaches only its own data folder.
- Desktop app built with Tauri 2 (React and TypeScript).
- **Installers.** Unsigned Mac and Windows installers from GitHub Actions; on Apple Silicon, `scripts/install-mac-dev.sh` installs the newest dev build, and `--local` builds on the Mac with no Actions minutes.
- **Coming from LMRP.** Stories and API keys from the old LMRP app are carried over on first launch.
- **Real model check** workflow that plays the starter story with Ollama on GitHub and attaches a report.
