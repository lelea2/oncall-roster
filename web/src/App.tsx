import { useState } from "react";
import "./App.css";
import { EngineerSchedulePage } from "./pages/EngineerSchedulePage";
import { PtoAndSwapPage } from "./pages/PtoAndSwapPage";
import { TeamCalendarPage } from "./pages/TeamCalendarPage";

type View = "team" | "engineer" | "pto";

function App() {
  const [view, setView] = useState<View>("team");

  return (
    <div className="app">
      <header className="app-header">
        <h1>Oncall Roster</h1>
        <nav className="view-toggle">
          <button type="button" className={view === "team" ? "active" : ""} onClick={() => setView("team")}>
            By Team
          </button>
          <button type="button" className={view === "engineer" ? "active" : ""} onClick={() => setView("engineer")}>
            By Engineer
          </button>
          <button type="button" className={view === "pto" ? "active" : ""} onClick={() => setView("pto")}>
            PTO &amp; Swaps
          </button>
        </nav>
      </header>
      <main>
        {view === "team" && <TeamCalendarPage />}
        {view === "engineer" && <EngineerSchedulePage />}
        {view === "pto" && <PtoAndSwapPage />}
      </main>
    </div>
  );
}

export default App;
