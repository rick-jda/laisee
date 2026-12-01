import { useEffect } from "react";
import { ChatView } from "./components/ChatView";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import { useStore } from "./store";

export function App() {
  const ready = useStore((s) => s.ready);
  const view = useStore((s) => s.view);
  const error = useStore((s) => s.error);
  const clearError = useStore((s) => s.clearError);

  useEffect(() => {
    void useStore.getState().init();
  }, []);

  if (!ready) return <div className="loading">Loading…</div>;

  return (
    <div className="app">
      <Sidebar />
      <main className="main">
        {error && (
          <div className="banner" role="alert">
            <span>{error}</span>
            <button className="ghost" onClick={clearError} aria-label="Dismiss">
              ✕
            </button>
          </div>
        )}
        {view === "settings" ? <SettingsView /> : <ChatView />}
      </main>
    </div>
  );
}
