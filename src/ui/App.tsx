import { useEffect } from "react";
import { CampaignView } from "./components/CampaignView";
import { GenreChatView } from "./components/GenreChatView";
import { SequelView } from "./components/SequelView";
import { CardsView } from "./components/CardsView";
import { ExpressionsView } from "./components/ExpressionsView";
import { CharacterEditor } from "./components/CharacterEditor";
import { ChatView } from "./components/ChatView";
import { SettingsView } from "./components/SettingsView";
import { ShotsView } from "./components/ShotsView";
import { Sidebar } from "./components/Sidebar";
import { StoryImportDialog } from "./components/StoryImport";
import { useStore } from "./store";

export function App() {
  const ready = useStore((s) => s.ready);
  const view = useStore((s) => s.view);
  const error = useStore((s) => s.error);
  const notice = useStore((s) => s.notice);
  const { setError, setNotice } = useStore.getState();

  useEffect(() => {
    void useStore.getState().init();
  }, []);

  useEffect(() => {
    if (!notice) return;
    // Notices with buttons stay longer so there's time to press Undo.
    const t = setTimeout(
      () => setNotice(null),
      notice.actions?.length ? 15000 : 5000,
    );
    return () => clearTimeout(t);
  }, [notice, setNotice]);

  if (!ready) return <div className="loading">Loading…</div>;

  return (
    <div className="app">
      <Sidebar />
      <main className="main">
        {/* Floats over the page so a notice never shifts the chat under the reader. */}
        <div className="banners">
          {error && (
            <div className="banner error" role="alert">
              <span>{error}</span>
              <button
                className="ghost"
                onClick={() => setError(null)}
                aria-label="Dismiss"
              >
                ✕
              </button>
            </div>
          )}
          {notice && (
            <div className="banner notice" role="status">
              <span>{notice.text}</span>
              {notice.actions?.map((a) => (
                <button
                  key={a.label}
                  className="secondary"
                  onClick={() => {
                    setNotice(null);
                    Promise.resolve(a.run()).catch((err: unknown) =>
                      setError(
                        err instanceof Error ? err.message : String(err),
                      ),
                    );
                  }}
                >
                  {a.label}
                </button>
              ))}
              <button
                className="ghost"
                onClick={() => setNotice(null)}
                aria-label="Dismiss"
              >
                ✕
              </button>
            </div>
          )}
        </div>
        {view.name === "settings" && <SettingsView />}
        {view.name === "character" && (
          <CharacterEditor key={view.id ?? "new"} id={view.id} />
        )}
        {view.name === "expressions" && <ExpressionsView key={`${view.id}:${view.form ?? ""}`} id={view.id} location={view.location ?? false} form={view.form} focus={view.focus} backToChat={view.back === "chat"} />}
        {view.name === "shots" && <ShotsView key={`shots:${view.kind}:${view.id}:${view.form ?? ""}`} id={view.id} kind={view.kind} form={view.form} backToChat={view.back === "chat"} />}
        {view.name === "sprites" && <ExpressionsView key={`sprites:${view.id}:${view.form ?? ""}`} id={view.id} sprites form={view.form} />}
        {view.name === "cards" && (
          <CardsView
            key={view.attachTo ? `new-for-${view.attachTo}` : `${view.filter ?? "all"}:${view.id ?? ""}`}
            initialId={view.id ?? null}
            attachTo={view.attachTo ?? null}
            filter={view.filter ?? "all"}
          />
        )}
        {view.name === "chat" && <ChatView />}
        {view.name === "campaign" && <CampaignView />}
        {view.name === "genreChat" && <GenreChatView />}
        {view.name === "sequel" && <SequelView />}
      </main>
      <StoryImportDialog />
    </div>
  );
}
