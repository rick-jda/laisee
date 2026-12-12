# Tête-à-tête mode — design spec

Status: **Phases 1–2 built**; Phase 3 (staging) is next. This document is the master spec
and the build checklist (Phases 1–3 at the end).

A fourth presentation mode beside Chat, RPG and Visual Novel, built to maximize immersive
erotic roleplay through staging, pacing and visible character responsiveness. It is not a
content filter: the model and its server stay the player's choice — the mode shapes what
they see and how the scene moves. Everything stays local, like the rest of LAISEE.

## Naming

| Where | Name |
| --- | --- |
| UI label | **tête-à-tête** |
| Internal key | `relationship` — a fourth `chatMode` value beside `chat` \| `rpg` \| `vn` |

The accents live only in display strings; keys, settings and code stay ASCII. **No database
migrations in v1**: the mode and the heat setting are ordinary settings rows, and Theater
state is ephemeral.

## Distinctive features (the mode's contract)

1. **Three-voice stage.** Every model reply is split into hardened LOVER / NARRATOR / USER
   channels (see *Voice channels*). The user channel is always first person; the narrator is
   always third person. **The global Point-of-view setting is disabled in this mode** — the
   mode's unique perspective distribution is baked into the stage itself instead of being a
   per-story toggle, and is one of its signature features.
2. **Theater auto-play.** The LLM orchestrates the whole back-and-forth between protagonist
   and lover: lover and narrator in one unified pass, the protagonist in a discrete
   impersonate pass typed out inside the locked composer (see *Theater*).
3. **Heat dial.** An explicitness/intensity setting mapped to prompt directives only in v1
   (no visual changes initially).
4. **Beat layer** (Phase 3). Machine-readable staging tags riding the lover-side output,
   driving Forms, relight, shots and expressions on the existing VN stage components, with
   heuristic fallback so a missing tag never breaks the scene.
5. **Scene plans.** A planning pass at scene boundaries drafts the rough arc — escalation
   curve, key beats, a wind-down point — and steers every subsequent turn (see *Scene plans*).

## Layout — the manual view (default)

**The stage is Visual Novel's stage.** The current location's picture fills the whole view
and the sprites stand in front of it, exactly as in Visual Novel and RPG mode — same
backdrop, same figures, lighting, fades, Dynamic Shots and travel. Only the text boxes
change: instead of VN's one box, three see-through boxes sit over the scene (they follow
VN's Box darkness setting):

- **Top — LOVER box.** The character's spoken lines, with a name plate. Their inner
  thoughts render here too, styled as inner monologue (the existing thoughts system: focus
  and spoiler settings apply as they are).
- **Center — NARRATOR box.** Third-person prose, in the middle of the stage. It appears only
  when the exchange has any; a pure-dialogue turn never shows it. Lines spoken by anyone
  other than the lover or the player (a side character walking in) show here too, under
  that speaker's name, so they never land in the lover's box.
- **Bottom — USER box.** The player's side: their line the reply answers, and the prompt box
  itself (always first person). In Theater the protagonist's turn types out here.
- **The VN bar** stays on top: Log, versions, Reroll, Continue, Edit, Delete, Box, Hide
  text, plus the mode's own Theater, Blur and Heat controls.

**Segmentation and order:** a reply is played **in the order it was written**. Each segment
goes to its box as it arrives, and each box holds its newest segment, so the stage reads
LOVER → NARRATOR → LOVER the way the reply does, instead of every quote stacked on top and
the leftover prose underneath. A small ‹ n / N › stepper on the stage replays the reply a
segment at a time. Everything older is one Log click away. Example of one exchange filling
the boxes in sequence:

> LOVER: "Ah, you're so beautiful…" → NARRATOR: *His hand slides down the curve of your
> back. Your breath hitches as it flicks against the tail of your spine.* → LOVER: "You
> like this, don't you?"

The three-box split applies to **all** model output in the mode, not just Theater: in
manual view it splits the character's reply the same way (the USER channel there is what
the player types).

## Voice channels

The hardened LOVER / NARRATOR / USER distinction lives in `src/core/voices.ts`:

- **USER is user by construction.** In manual view it is the player's input; in Theater it
  is the impersonate pass's output. The model is told **never to write the player's words**:
  the player speaks only in their own turns. When a model does it anyway, the parser
  routes the line to the USER side, never to the lover.
- **Speaker labels are the primary signal (tag reinforcement).** The mode's prompt asks
  for every paragraph with speech to start with the speaker's name and a colon —
  `Wren: "A second light."` — and pure narration to carry no name. A labelled paragraph's
  quoted words belong to that speaker and the prose around them is narration. Labels are
  hidden on the stage.
- **The quote heuristic is the fallback**, for models that skip labels: quoted spans are
  dialogue, prose is narration, and each quote is attributed from its speech tag ("…,"
  Tamsin calls / You whisper, "…") or the sentence before it: the lover's name or he/she →
  lover, the player's name or "you" → user, another cast name → that speaker in the
  narrator box. Unattributed quotes default to the lover.
- **Paragraph bounded.** A quote never runs past the end of its paragraph unless the next
  paragraph opens with a quote (the multi-paragraph speech convention), so one stray or
  unclosed mark cannot flip the rest of the reply.
- **Asterisk style** (`*leans in* Tell me.`) is understood too: asterisked text is
  narration, the words outside it are speech.
- The parser follows `core/choices.ts`'s contract: robust to half-written tags mid-stream,
  fully tested, never throws on garbage. Segments come back in order.

## Theater

A toggle button switches the mode into auto-play. The composer locks (no user edits) and
the LLM orchestrates the back and forth and the erotic action between protagonist and
lover.

### The loop — discrete passes through the ordinary chat system

Theater is **not** one long unified generation. It is a sequence of ordinary chat calls, so
every existing context mechanism (`fitNewest`, recaps, the chronicle) applies per call and
no new overflow class is introduced:

1. **Pass A (lover side, unified):** one generation produces the lover's dialogue and the
   narration together — these two are one voice-operation — and the voice parser splits it
   into the LOVER and NARRATOR channels. The stage fills the two boxes (with whatever
   expression/form/beat tags the reply carries, Phase 3).
2. **Pass B (user side, discrete):** an impersonate-style call answers that reply exactly
   as the system would answer a human user — the same machinery (`theaterCue`, a sibling of
   `impersonateCue`: persona-driven first-person voice, Form- and mood-aware, the
   "others end the turn" logic, `tidyImpersonation`, abort handling). The reply is polished
   internally, then **typed out into the locked USER box** with the typewriter effect —
   the illusion that the player is only just writing it now (reuse the VN typewriter and
   `vnTextSpeed`). When the typing finishes, the message is sent as an ordinary user turn.
3. Pass A answers that turn, and the loop repeats.

### Stopping

**Infinite-until-pause is the default.** No hard turn cap: the loop is discrete chat calls,
so context is managed per call by the existing budget machinery, and a cap would only
guillotine scenes mid-momentum. The residual risks — the escalation spiral (each pass
one-upping the last) and the walked-away-for-an-hour run — are handled with soft brakes:

- the **heat dial** sets the escalation ceiling in prompt directives;
- the **scene plan** gives the arc a planned wind-down the model steers toward;
- a **non-blocking nudge** after a stretch of turns ("Theater's been running a while —
  pause?") — advisory, never interrupts;
- an optional **"auto-stop after N turns"** setting, default off, for set-and-forget runs;
- a model-emitted **scene-end cue** may exist as an optional early exit: if it fires, fine;
  if it never fires, nothing breaks.

Pause/resume is one click away the whole time.

### Take over

Explicit button only — while Theater runs, the user cannot edit their prompt box. Take over
mid-typewriter **keeps whatever has been typed so far as an editable draft**: you
interrupted a sentence, you get to finish or delete it, not lose it. Take over exits
Theater and unlocks the composer; the scene continues as an ordinary manual exchange.

## Heat dial

A setting (scale shape — discrete levels or a slider — decided at build time) mapped to
**prompt directives only in v1**: pacing language, escalation ceiling, explicitness
vocabulary, injected through the relationship-mode system section. No visual or staging
changes in v1; the beat layer (Phase 3) is where heat can later grow visual teeth.

## Beat layer (Phase 3)

Tags riding the lover-side output carry staging decisions: expression, form, lighting,
shot, pace. The stage interprets them through systems that already exist — expression tags
(the face-tag convention), **Forms for progressive states** (the natural vehicle for staged
undressing/states), relight presets for the room, dynamicShots for framing, title cards for
scene moves.

Hybrid by agreement: **tags when present, heuristics when not** (mood markers, heat level,
scene phase) — the stage degrades to neutral presentation, never breaks. Streaming
robustness follows the choices-tag pattern.

## Scene plans

The "sketch before writing" idea, placed at scene boundaries instead of per turn: per-turn
planning doubles latency in a mode whose point is watching, and refining a bad sketch
polishes the structure rather than fixing it. Instead, **one planning pass** fires when a
scene starts or the location shifts: it drafts the rough arc under the heat setting —
escalation curve, key beats, a wind-down point — stored as a scene-plan card/setting that
steers every subsequent Pass A. If small models later prove they need more structure, an
optional per-turn "planning pass" toggle can return as an escape hatch — but only against
measured routing failures.

## Prompt layer

- A **relationship-mode system section**: sensory writing guidance (five senses,
  show-don't-tell), anti-rush pacing directives, consent-as-narration (keeps small models
  from skipping buildup and makes better fiction), the voice convention (lover dialogue in
  quotes, narration in third-person prose), and the heat block.
- **`theaterCue`** (`core/theater.ts`, suggested): the Pass B direction — first-person
  protagonist voice from the persona, Form/mood-aware, scene-plan-aware, with the POV
  question settled: first person, always, because the mode disables the POV setting.

## Architecture notes

- **Keep the store thin.** It is already 3356 lines; this mode's logic belongs in core
  modules — `core/voices.ts` (channel split), `core/theater.ts` (loop controller, stop
  conditions, cue builder), mode directive blocks in the prompt assembly — with the store
  holding only mode state, box routing and Theater UI state.
- **Reuse, don't fork:** the VN stage components behind the mode (VisualNovel, VnFigures,
  SpriteFraming, dynamicShots, relight, titleCards), Forms, the thoughts system, the
  chronicle (plus a checkpoint when a Theater run ends), cards (scene plans; player
  preference/desire cards via the existing keyword activation), personas, settings
  plumbing (`chatMode` validation accepts the fourth value), the typewriter.
- **Zero migrations** in v1.

## Phases

### Phase 1 — mode + stage (manual play; no Theater)

- [x] `relationship` as a fourth `chatMode` value, with validation and mode switcher UI ("tête-à-tête")
- [x] Three-box layout (LOVER top / NARRATOR center, conditional / USER bottom) + log button + per-turn segmentation
- [x] Voice-channel parser in `core/voices.ts` (quote-vs-prose with tag reinforcement), fully tested, choices.ts-style streaming robustness
- [x] Rework (2026-12-12): boxes over the full VN stage, segments in written order, speaker labels + attribution so the player's and side characters' lines stay out of the lover box, model never writes the player's lines
- [x] Relationship-mode prompt section + heat setting (directives only)
- [x] Thoughts rendering in the LOVER box (existing focus/spoiler settings)
- [x] POV setting disabled/hidden in this mode

### Phase 2 — Theater

- [x] `theaterCue` + the auto-loop on the existing generate/impersonate machinery (discrete passes, auto-send)
- [x] Locked composer with typewriter playback of the protagonist's side
- [x] Pause / resume / Take over (draft-preserving) / non-blocking nudge / optional auto-stop-after-N setting
- [x] Chronicle checkpoint when a Theater run ends

### Phase 3 — staging

- [ ] Beat tag protocol + parser on the lover-side output
- [ ] Stage interpretation: Forms, relight, shots, expressions, title cards
- [ ] Heuristic fallback (mood/heat/scene phase) so missing tags degrade gracefully
- [ ] Scene-plan pass at scene boundaries, steering Pass A

## Deferred / unconfirmed ideas

Not committed — recorded so the design space is visible:

- **Rapport/attraction ledger:** a small structured progression value the model updates per
  scene, surfaced as a subtle meter (the sequel relationship-ledger concept hung on the
  chronicle). The differentiator that makes long sessions stick.
- **Visual heat levels:** sprite-state granularity and fade behavior responding to the dial
  (v1 heat is prompt-directives only).
- **Ambient audio:** optional, local assets only, in keeping with the privacy stance.
- **Per-turn planning pass toggle** for weak models, against measured failures.
- **Multi-lover choreography:** scene plans and beats with more than two participants.

## Open build-time decisions

None of these block Phase 1; all are resolvable while building:

- Heat scale shape (discrete levels vs slider) and its directive wording.
- Exact beat tag syntax — follow the existing tag conventions (`choices.ts`, face tags).
- Log overlay design (modal vs panel, search).
- Whether the NARRATOR box also carries location/title-card transitions.