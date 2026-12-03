import { useRef } from "react";
import { fillMacros } from "../../core/macros";
import { isNarrator, narratorFirst } from "../../core/narrator";
import { useStore } from "../store";
import { Avatar } from "./Avatar";

export function CharactersView() {
  const characters = narratorFirst(useStore((s) => s.characters));
  // The built-in Narrator is always there; the welcome shows until the player has a character of their own.
  const hasOwn = characters.some((c) => !isNarrator(c.id));
  const { importCharacter, newStory, setView, addStarter } = useStore.getState();
  const fileInput = useRef<HTMLInputElement>(null);

  const importFiles = async (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) await importCharacter(file);
  };

  return (
    <section
      className="page"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void importFiles(e.dataTransfer.files);
      }}
    >
      <header className="page-header">
        <h1>Characters</h1>
        <div className="actions">
          <button onClick={() => void newStory()} title="A story told by the Narrator, with no main character">
            New story
          </button>
          <button onClick={() => setView({ name: "character", id: null })}>New character</button>
          <button className="primary" onClick={() => fileInput.current?.click()}>
            Import card
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".png,.json,.charx,image/png,application/json"
            multiple
            hidden
            onChange={(e) => {
              void importFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </header>
      <div className="page-body">
        {characters.length > 0 && (
          <div className="grid">
            {characters.map((c) => (
              <article key={c.id} className="char-card">
                <Avatar src={c.avatar} name={c.name} size={72} />
                <div className="char-info">
                  <h2>{c.name}</h2>
                  {isNarrator(c.id) && <span className="pill builtin">Built in</span>}
                  <p className="muted small clamp">{fillMacros(c.description, { char: c.name, user: "you" }) || "No description yet."}</p>
                  {c.tags.length > 0 && (
                    <div className="tags">
                      {c.tags.slice(0, 4).map((t) => (
                        <span key={t} className="pill">
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="char-actions">
                  <button className="primary" onClick={() => void newStory(c.id)}>
                    Start story
                  </button>
                  <button onClick={() => setView({ name: "character", id: c.id })}>Edit</button>
                  {!isNarrator(c.id) && (
                    <button
                      onClick={() => setView({ name: "cards", create: "persona", from: c.id })}
                      title={`Make a persona from ${c.name}, so you can play as them. The model shortens the card; the card stays as it is.`}
                    >
                      Turn into persona
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
        {!hasOwn && (
          <div className="empty drop">
            <p>
              <strong>Drop a character card here</strong>, or use Import card.
            </p>
            <p className="muted small">PNG and JSON cards in the Character Card V1, V2 and V3 formats work.</p>
            <p className="muted small">New here? The starter story shows every kind of narrative card at work.</p>
            <div className="row">
              <button onClick={() => void addStarter()}>Play the starter story</button>
              <button onClick={() => setView({ name: "campaign" })}>Build your own with Quick start</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
