import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { childrenOf, parentsOf } from "../../core/branches";
import { BranchIcon, BranchSwitcher } from "./BranchControls";
import { AuthorNoteField, useAuthorNote } from "./AuthorNote";
import { useImpersonate } from "./Impersonate";
import { AttachPictureButton, MessagePictures, PictureTray, usePictures } from "./Pictures";
import { personaPortraitFor, portraitFor } from "../../core/expressions";
import { fillMacros } from "../../core/macros";
import { isNarrator, storyCharacter } from "../../core/narrator";
import { messageMood, messageText, rawMessageText } from "../../db/repo";
import { useStore } from "../store";
import { formsTimeline, lastOfRole, usePlayerForms, useStoryForms } from "../forms";
import { playerInForm } from "../../core/storyCast";
import { formDisplayName, withForm } from "../../core/forms";
import { useMemoryView } from "../memory";
import { Avatar } from "./Avatar";
import { DeleteButton } from "./DeleteButton";
import { PreviouslyOn } from "./PreviouslyOn";
import { VisualNovel } from "./VisualNovel";
import { RelationshipView } from "./RelationshipView";
import { ChatRail, ContextMeter } from "./ChatRail";
import { ChevronIcon, MoreIcon, QuillIcon, SendIcon, SlidersIcon, StopIcon } from "./Icons";
import { PromptInspector } from "./PromptInspector";
import { RichText } from "./RichText";
import { ScenePanel } from "./ScenePanel";
import { SceneBackdrop } from "./SceneBackdrop";
import { useCurrentLocation, useLocationPicture } from "../locationPicture";
import { ThoughtsStrip } from "./ThoughtsStrip";
import { ImportStoryButton } from "./StoryImport";
import { ToneMoodBar } from "./ToneMoodBar";

/** Size of the large portraits beside messages, in pixels. */
const PORTRAIT = 72;

export function ChatView() {
  const messages = useStore((s) => s.messages);
  const streamingId = useStore((s) => s.streamingId);
  const hiddenPass = useStore((s) => s.hiddenPass);
  const story = useStore((s) => s.stories.find((x) => x.id === s.activeStoryId));
  const characters = useStore((s) => s.characters);
  const character = story ? storyCharacter(story.characterId, characters) : null;
  const persona = useStore((s) => s.personas.find((p) => p.id === story?.personaId));
  const thoughtsOn = useStore((s) => s.thoughtsOn);
  const thoughtsPlace = useStore((s) => s.thoughtsPlace);
  const showScene = useStore((s) => s.scenePaneOpen);
  const showToneMood = useStore((s) => s.toneMoodShown);
  // Visual Novel and RPG both show the stage; RPG's write-in option takes the prompt box's place.
  // The tête-à-tête view has no stage, so it's neither.
  const vn = useStore((s) => s.chatMode === "vn" || s.chatMode === "rpg");
  const rpg = useStore((s) => s.chatMode === "rpg");
  const relationship = useStore((s) => s.chatMode === "relationship");
  // The stage pausing for a sprite change: the prompt box waits until the text box is back.
  const stagePaused = useStore((s) => s.stagePaused) && vn;
  const { setLayout, setThoughts, send, stop, updateStory, setView, newStory, swipe, regenerate, continueReply, editMessage, deleteMessage, branchFrom, switchBranch, cancelBranch } =
    useStore.getState();
  // Branching chats: where the story forks, and whether the branch on show was just started.
  const allMessages = useStore((s) => s.allMessages);
  const forks = useMemo(() => ({ parents: parentsOf(allMessages), kids: childrenOf(allMessages) }), [allMessages]);
  const siblingsOf = (id: string) => forks.kids.get(forks.parents.get(id) ?? "") ?? [id];
  const lastId = messages.at(-1)?.id;
  const forkPending = !!lastId && !streamingId && (forks.kids.get(lastId)?.length ?? 0) > 0;
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [draft, setDraft] = useState("");
  const authorNote = useAuthorNote();
  const impersonate = useImpersonate(draft, setDraft);
  const pictures = usePictures();
  const [inspecting, setInspecting] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const memory = useMemoryView();
  const backdropOn = useStore((s) => s.backdropOn);
  const backdropStrength = useStore((s) => s.backdropStrength);
  const bubbleOpacity = useStore((s) => s.bubbleOpacity);
  const backdrop = useLocationPicture(useCurrentLocation())?.image ?? "";
  const forms = useStoryForms();
  const playerForms = usePlayerForms();
  // The newest reply and your newest message, and which Form each side was in at every message:
  // worked out once per change, not per message per render, since messages changes on every streamed token.
  const lastReply = useMemo(() => lastOfRole(messages, "assistant"), [messages]);
  const lastUser = useMemo(() => lastOfRole(messages, "user"), [messages]);
  const hasForms = !!character && forms.targets.some((t) => t.id === character.id);
  const charId = character?.id;
  const charTimeline = useMemo(() => (charId && hasForms ? formsTimeline(messages, charId) : null), [messages, charId, hasForms]);
  // Your character looks (and is named) as the Form they were in when you wrote; your newest message follows the Form now.
  const you = playerForms.target;
  const youId = you?.id;
  const youTimeline = useMemo(() => (youId ? formsTimeline(messages, youId) : null), [messages, youId]);

  // Keep the newest text in view while it streams.
  const lastText = messages.length ? messageText(messages[messages.length - 1]!) : "";
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, lastText, streamingId, vn]);

  if (!story) {
    return (
      <section className="page">
        <div className="empty">
          <p>Start a story told by the Narrator, or pick a character to play opposite.</p>
          <div className="row">
            <button className="primary" onClick={() => void newStory()}>
              New story
            </button>
            <button onClick={() => setView({ name: "campaign" })}>Build a campaign</button>
            <button onClick={() => setView({ name: "cards", filter: "character" })}>Go to characters</button>
            <ImportStoryButton>Import a story</ImportStoryButton>
          </div>
        </div>
      </section>
    );
  }

  const submit = () => {
    const text = draft.trim();
    if ((!text && !pictures.pictures.length) || streamingId || stagePaused || impersonate.running) return;
    setDraft("");
    const images = pictures.take();
    // The note being typed goes out with this message.
    void authorNote.commit().then(() => send(text, images));
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const charName = character?.name ?? "Character";
  // The header and the latest reply show the character's current look: the mood the player set, else the reply's own expression.
  const playerMood = character ? (story.moods[character.id] ?? "") : "";
  // A character with Forms looks (and is named) as the Form they were in; the latest reply follows the Form now.
  const formOf = (i: number) => (!character || !charTimeline ? undefined : messages[i]?.id === lastReply?.id ? forms.now[character.id] : charTimeline[i]);
  const inForm = (i: number) => (character && hasForms ? withForm(character, formOf(i)) : character);
  const nameAt = (i: number) => (character && hasForms ? formDisplayName(character, formOf(i)) : charName);
  const lookNow = character && hasForms ? withForm(character, forms.now[character.id]) : character;
  const headerPortrait = portraitFor(lookNow, lastReply ? rawMessageText(lastReply) : "", playerMood);
  const userName = persona?.name ?? "You";
  const youFormAt = (i: number) => (!you || !youTimeline ? undefined : messages[i]?.id === lastUser?.id ? forms.now[you.id] : youTimeline[i]);
  const youAt = (i: number) => (you && youTimeline ? (messages[i]?.id === lastUser?.id ? playerForms.player : playerInForm(you.character, youTimeline[i])) : persona);
  const userNameAt = (i: number) => (you ? formDisplayName(you.character, youFormAt(i)) : userName);
  // With a portrait image, portraits sit large beside the messages (the character's on the left,
  // yours on the right) so expressions are easy to see; a letter placeholder stays small by the name.
  const bigLeft = !!character?.avatar || !!character?.expressions?.length || (hasForms && !!character?.forms?.some((f) => f.avatar || f.expressions?.length));
  const bigRight = !!persona?.avatar || !!persona?.expressions?.length || !!you?.character.forms?.some((f) => f.avatar || f.expressions?.length);
  const personaMood = persona ? (story.moods[persona.id] ?? "") : "";
  // Hidden switchers still shape replies, so the toggle shows a green dot while anything is set.
  const toneMoodSet = !!story.tone.trim() || Object.values(story.moods).some((m) => !!m?.trim()) || Object.keys(story.forms).length > 0;
  const columns = `${bigLeft ? `${PORTRAIT + 12}px` : "0px"} minmax(0, 1fr) ${bigRight ? `${PORTRAIT + 12}px` : "0px"}`;

  return (
    <div className={`story ${showScene ? "with-scene" : "scene-hidden"} ${vn ? "vn-mode" : ""}`}>
      <section className="chat">
        <header className="chat-header">
          <div className="title-wrap">
            {character && <Avatar src={headerPortrait} name={character.name} size={32} />}
            <input
              key={`${story.id}:${story.title}`}
              className="title-input"
              defaultValue={story.title}
              aria-label="Story title"
              onBlur={(e) => {
                const t = e.target.value.trim();
                if (t && t !== story.title) void updateStory({ title: t });
              }}
            />
          </div>
          <div className="actions">
            <ContextMeter memory={memory} onOpen={() => setInspecting(true)} />
            <div className="btn-pair" role="group" aria-label="Thoughts and tone">
              <button
                className={thoughtsOn ? "on" : ""}
                onClick={() => void setThoughts({ on: !thoughtsOn })}
                aria-pressed={thoughtsOn}
                title="Character's Thoughts: show what the character is thinking after each reply. Adds a short instruction to the prompt."
              >
                Thoughts
              </button>
              <button
                className={`icon-btn ${showToneMood ? "on" : ""}`}
                onClick={() => void setLayout({ toneMoodShown: !showToneMood })}
                aria-pressed={showToneMood}
                aria-label={showToneMood ? "Hide tone and mood" : "Show tone and mood"}
                title={
                  showToneMood
                    ? "Hide the Tone and Mood switchers. Whatever they're set to keeps working."
                    : toneMoodSet
                      ? "Show the Tone and Mood switchers. A tone or mood is set and shaping replies."
                      : "Show the Tone and Mood switchers"
                }
              >
                <SlidersIcon />
                {!showToneMood && toneMoodSet && <span className="in-effect-dot" aria-hidden="true" />}
              </button>
            </div>
            <MoreMenu onInspect={() => setInspecting(true)} />
          </div>
          {showToneMood && <ToneMoodBar />}
        </header>
        {thoughtsPlace === "top" && !relationship && <ThoughtsStrip place="top" />}

        {relationship ? (
          <RelationshipView />
        ) : vn ? (
          <div className="vn-holder">
            <VisualNovel key={rpg ? "rpg" : "vn"} rpg={rpg} />
            <PreviouslyOn key={`stage:${story.id}`} stage />
          </div>
        ) : (
        <div
          className={`messages-wrap ${backdropOn && backdrop ? "with-backdrop" : ""}`}
          style={{ "--bubble-mix": `${Math.round(bubbleOpacity * 100)}%` } as CSSProperties}
        >
        {backdropOn && <SceneBackdrop image={backdrop} strength={backdropStrength} />}
        <div className={`messages ${messages.length > 1 ? "with-rail" : ""}`} ref={scrollerRef}>
          <PreviouslyOn key={story.id} />
          {messages.length === 0 ? (
            <div className="empty">
              {isNarrator(character?.id) ? (
                <>
                  <p>Set the scene to begin: who you are, where you are, and what you're doing.</p>
                  <p className="muted small">The Narrator describes the world and plays everyone you meet.</p>
                </>
              ) : (
                <p>Write the opening line below to begin.</p>
              )}
            </div>
          ) : (
            messages.map((m, i) => {
              const text = fillMacros(messageText(m), { char: charName, user: persona?.name ?? "you" });
              const live = m.id === streamingId;
              const isUser = m.role === "user";
              const isLast = i === messages.length - 1;
              const busy = !!streamingId;
              const isEditing = editing?.id === m.id;
              // The opening message's alternatives are greetings; later ones are rerolls.
              const altLabel = i === 0 && !isUser ? "greetings" : "versions";
              const portrait = isUser
                ? personaPortraitFor(youAt(i), messageText(m), m.id === lastUser?.id ? personaMood : messageMood(m), m.note)
                : portraitFor(inForm(i), rawMessageText(m), m.id === lastReply?.id ? playerMood : messageMood(m));
              const big = isUser ? bigRight && !!portrait : bigLeft && !!portrait;
              const small = !big && (isUser ? !!persona : !!character);
              const memoryLine = m.id === memory?.firstInMemoryId && (
                <div key={`memory:${m.id}`} className="memory-line" role="separator" title="The model only sees the messages below this line. Earlier ones come back only as chronicle notes, when they're relevant.">
                  <span>The model's memory starts here</span>
                </div>
              );
              return [
                memoryLine,
                <article key={m.id} data-msg-id={m.id} className={`msg ${m.role}`} style={{ gridTemplateColumns: columns, maxWidth: 760 + (bigLeft ? PORTRAIT + 12 : 0) + (bigRight ? PORTRAIT + 12 : 0) }}>
                  <div className="msg-portrait left">{!isUser && big && <Avatar src={portrait} name={nameAt(i)} size={PORTRAIT} />}</div>
                  <div className="msg-body">
                  <div className="who">
                    {small && <Avatar src={portrait} name={isUser ? userNameAt(i) : nameAt(i)} size={20} />}
                    {isUser ? userNameAt(i) : nameAt(i)}
                  </div>
                  {isEditing ? (
                    <div className="edit-box">
                      <textarea
                        autoFocus
                        value={editing.text}
                        onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                        rows={Math.min(12, Math.max(3, editing.text.split("\n").length + 1))}
                        aria-label="Edit message"
                      />
                      <div className="row">
                        <button
                          className="primary"
                          onClick={() => {
                            void editMessage(m.id, editing.text);
                            setEditing(null);
                          }}
                        >
                          Save
                        </button>
                        <button onClick={() => setEditing(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <div className="bubble">
                      <MessagePictures images={m.images} />
                      {text ? <RichText text={text} /> : live ? <span className="typing">{hiddenPass ? "Thinking…" : "…"}</span> : null}
                      {live && text && <span className="caret" />}
                    </div>
                  )}
                  {!live && !isEditing && (
                    <div className="msg-tools">
                      <BranchSwitcher siblings={siblingsOf(m.id)} id={m.id} busy={busy} onSwitch={(d) => void switchBranch(m.id, d)} />
                      {!isUser && (m.swipes.length > 1 || isLast) && (
                        <span className="swipes">
                          <button className="ghost" disabled={busy || m.activeSwipe === 0} onClick={() => void swipe(m.id, -1)} aria-label="Previous version">
                            ‹
                          </button>
                          <span className="muted small">
                            {m.activeSwipe + 1} / {m.swipes.length} {altLabel}
                          </span>
                          <button
                            className="ghost"
                            disabled={busy || (m.activeSwipe === m.swipes.length - 1 && !(isLast && i > 0))}
                            onClick={() => void swipe(m.id, 1)}
                            aria-label={m.activeSwipe === m.swipes.length - 1 ? "Write another version" : "Next version"}
                            title={m.activeSwipe === m.swipes.length - 1 ? "Write another version" : undefined}
                          >
                            ›
                          </button>
                        </span>
                      )}
                      {!isUser && isLast && i > 0 && (
                        <>
                          <button className="ghost" disabled={busy} onClick={() => void regenerate()}>
                            Reroll
                          </button>
                          <button className="ghost" disabled={busy} onClick={() => void continueReply()}>
                            Continue
                          </button>
                        </>
                      )}
                      <button className="ghost" disabled={busy} onClick={() => setEditing({ id: m.id, text: messageText(m) })}>
                        Edit
                      </button>
                      {!isLast && (
                        <button
                          className="ghost"
                          disabled={busy}
                          onClick={() => void branchFrom(m.id)}
                          title={
                            isUser
                              ? "Start a new branch from your message: a new reply is written to it. The messages after it stay on their own branch."
                              : "Start a new branch from this reply: what you write next starts it. The messages after it stay on their own branch."
                          }
                        >
                          Branch
                        </button>
                      )}
                      <DeleteButton disabled={busy} onDelete={() => void deleteMessage(m.id)} />
                    </div>
                  )}
                  </div>
                  <div className="msg-portrait right">{isUser && big && <Avatar src={portrait} name={userNameAt(i)} size={PORTRAIT} />}</div>
                </article>,
              ];
            })
          )}
          {memory?.noneInMemory && (
            <div className="memory-line" role="separator">
              <span>None of the chat fits in the model's memory. Raise the context size or trim the cards.</span>
            </div>
          )}
          <div ref={endRef} />
        </div>
        <ChatRail messages={messages} scroller={scrollerRef} memory={memory} names={{ user: userName, char: charName }} />
        </div>
        )}

        {forkPending && (
          <div className="branch-note" role="status">
            <span>
              <BranchIcon /> New branch from here. {messages.at(-1)?.role === "user" ? "" : "What you write next starts it. "}The other branch is kept.
            </span>
            {messages.at(-1)?.role === "user" && (
              <button className="ghost" onClick={() => void branchFrom(lastId!)}>
                Write a reply
              </button>
            )}
            <button className="ghost" onClick={() => void cancelBranch()}>
              Back to where I was
            </button>
          </div>
        )}
        {thoughtsPlace === "composer" && !relationship && <ThoughtsStrip place="composer" atBottom={rpg} />}
        {!rpg && !relationship && (
        <footer className={`composer ${thoughtsOn && thoughtsPlace === "composer" ? "under-thoughts" : ""}`}>
          {/* The message takes three quarters of the box, the Author's note the right quarter. */}
          <div className="composer-box">
            <div className={`composer-message-wrap ${pictures.dragging ? "dropping" : ""}`} {...pictures.dropProps}>
              <PictureTray state={pictures} />
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKey}
                onPaste={pictures.onPaste}
                readOnly={stagePaused || impersonate.running}
                className={`composer-message ${stagePaused || impersonate.running ? "waiting" : ""}`}
                title={stagePaused ? "A moment: the scene is changing" : impersonate.running ? "Writing your turn…" : undefined}
                placeholder="What do you do? (Enter to send, Shift+Enter for a new line)"
                rows={3}
                aria-label="Your message"
              />
              {/* Bottom-right corner of the box: picture, Impersonate, then Send (or Stop). */}
              <div className="composer-corner">
                <AttachPictureButton state={pictures} className="icon-btn composer-icon" />
                <button
                  className="icon-btn composer-icon"
                  onClick={() => void impersonate.run()}
                  disabled={!!streamingId || stagePaused || impersonate.running}
                  title={`Impersonate: ${impersonate.title}`}
                  aria-label="Impersonate"
                >
                  <QuillIcon />
                </button>
                {streamingId || impersonate.running ? (
                  <button className="icon-btn composer-icon composer-send" onClick={stop} title="Stop" aria-label="Stop">
                    <StopIcon />
                  </button>
                ) : (
                  <button
                    className="icon-btn composer-icon composer-send"
                    onClick={submit}
                    disabled={(!draft.trim() && !pictures.pictures.length) || stagePaused}
                    title="Send (Enter)"
                    aria-label="Send"
                  >
                    <SendIcon />
                  </button>
                )}
              </div>
            </div>
            <AuthorNoteField state={authorNote} rows={2} className="composer-note" />
          </div>
        </footer>
        )}
      </section>
      {showScene ? (
        <ScenePanel onHide={() => void setLayout({ scenePaneOpen: false })} />
      ) : (
        <div className="scene-rail">
          <button className="icon-btn pane-toggle" onClick={() => void setLayout({ scenePaneOpen: true })} aria-label="Show the Scene pane" title="Show the Scene pane">
            <ChevronIcon dir="left" />
          </button>
        </div>
      )}
      {inspecting && <PromptInspector onClose={() => setInspecting(false)} />}
    </div>
  );
}

/** The "⋮" menu: less-used story actions (inspecting the prompt, creating a sequel, exporting). */
function MoreMenu({ onInspect }: { onInspect: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { exportStory } = useStore.getState();
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const run = (action: () => void) => {
    setOpen(false);
    action();
  };
  return (
    <div className="menu" ref={ref}>
      <button
        className={`icon-btn more-btn ${open ? "on" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="More actions"
        title={open ? undefined : "More: inspect prompt, create or plan a sequel, export"}
      >
        <MoreIcon />
      </button>
      {open && (
        <div className="menu-items" role="menu">
          <button role="menuitem" onClick={() => run(onInspect)}>
            Inspect prompt
            <span className="muted">Exactly what the model is sent</span>
          </button>
          <button
            role="menuitem"
            onClick={() =>
              run(() => {
                const st = useStore.getState();
                // A sequel already being prepared from this story is reopened, not started again.
                if (st.sequel && st.sequel.originalId === st.activeStoryId) st.setView({ name: "sequel" });
                else void st.startSequel();
              })
            }
          >
            Create sequel…
            <span className="muted">A new story that continues this one</span>
          </button>
          <button
            role="menuitem"
            onClick={() =>
              run(() => {
                const st = useStore.getState();
                // A sequel to this story already being planned with Lacy is reopened, not started again.
                if (st.campaign.sequel && st.campaign.sequel.originalId === st.activeStoryId) st.setView({ name: "campaign" });
                else void st.startSequelChat();
              })
            }
          >
            Plan sequel with Lacy…
            <span className="muted">Talk over what carries into the sequel</span>
          </button>
          <div className="menu-sep" role="separator" />
          <button role="menuitem" onClick={() => run(() => void exportStory("md"))}>
            Export transcript (Markdown)
            <span className="muted">Easy to read or share</span>
          </button>
          <button role="menuitem" onClick={() => run(() => void exportStory("json"))}>
            Export full backup (JSON)
            <span className="muted">Everything in the story, to import again here or on another computer</span>
          </button>
        </div>
      )}
    </div>
  );
}

