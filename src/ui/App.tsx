import { useEffect } from "react";
import { CardsView } from "./components/CardsView";
import { CharacterEditor } from "./components/CharacterEditor";
import { CharactersView } from "./components/CharactersView";
import { ChatView } from "./components/ChatView";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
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
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice, setNotice]);

  if (!ready) return <div className="loading">Loading…</div>;

  return (
    <div className="app">
      <Sidebar />
      <main className="main">
        {error && (
          <div className="banner error" role="alert">
            <span>{error}</span>
            <button className="ghost" onClick={() => setError(null)} aria-label="Dismiss">
              ✕
            </button>
          </div>
        )}
        {notice && (
          <div className="banner notice" role="status">
            <span>{notice}</span>
            <button className="ghost" onClick={() => setNotice(null)} aria-label="Dismiss">
              ✕
            </button>
          </div>
        )}
        {view.name === "settings" && <SettingsView />}
        {view.name === "characters" && <CharactersView />}
        {view.name === "character" && <CharacterEditor key={view.id ?? "new"} id={view.id} />}
        {view.name === "cards" && <CardsView initialId={view.id ?? null} />}
        {view.name === "chat" && <ChatView />}
      </main>
    </div>
  );
}
