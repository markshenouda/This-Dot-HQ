import { useState } from "react";
import type { PlayerView } from "@shared/protocol";
import { CloseIcon, CopyIcon, LogoutIcon } from "./icons";

const APPS = {
  notes: { title: "Notepad", icon: CopyIcon },
} as const;

type AppId = keyof typeof APPS;
const APP_IDS: AppId[] = ["notes"];

function AppIcon({ app, size }: { app: AppId; size: number }) {
  const Icon = APPS[app].icon;
  return <span className={`branch-icon branch-icon-${app}`} aria-hidden="true"><Icon size={size} /></span>;
}

function readNotes(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function ComputerDesktop({ player, close }: { player: PlayerView; close: () => void }) {
  const [active, setActive] = useState<AppId | null>("notes");
  const [running, setRunning] = useState<AppId[]>(["notes"]);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const notesKey = `clocked-in:branch-os:notes:${player.name.toLowerCase()}`;
  const [notes, setNotes] = useState(() => readNotes(notesKey));
  const [notesSaved, setNotesSaved] = useState(true);

  const launch = (app: AppId) => {
    setRunning((apps) => apps.includes(app) ? apps : [...apps, app]);
    setActive(app);
    setLauncherOpen(false);
  };

  const closeApp = (app: AppId) => {
    setRunning((apps) => apps.filter((entry) => entry !== app));
    setActive(null);
  };

  const writeNotes = (value: string) => {
    setNotes(value);
    try {
      localStorage.setItem(notesKey, value);
      setNotesSaved(true);
    } catch {
      setNotesSaved(false);
    }
  };

  return (
    <div className="branch-desktop">
      <div className="branch-workspace" onClick={() => launcherOpen && setLauncherOpen(false)}>
        <nav className="branch-shortcuts" aria-label="Desktop apps">
          {APP_IDS.map((app) => (
            <button type="button" className="branch-shortcut" key={app} onClick={() => launch(app)}>
              <AppIcon app={app} size={23} />
              <span>{APPS[app].title}</span>
            </button>
          ))}
        </nav>
        {active && (
          <section className="branch-window" aria-labelledby="branch-window-title" key={active}>
            <header className="branch-titlebar">
              <AppIcon app={active} size={14} />
              <h2 id="branch-window-title">{APPS[active].title}</h2>
              <button type="button" aria-label={`Minimize ${APPS[active].title}`} onClick={() => setActive(null)}>−</button>
              <button type="button" aria-label={`Close ${APPS[active].title}`} onClick={() => closeApp(active)}><CloseIcon size={14} /></button>
            </header>
            <div className="branch-window-content">
              {active === "notes" && (
                <div className="branch-notepad">
                  <textarea aria-label="Notes" placeholder="Write a note…" value={notes} maxLength={4000} onChange={(event) => writeNotes(event.target.value)} />
                  <p role="status">{notesSaved ? "Saved in this browser" : "Browser storage is unavailable"}</p>
                </div>
              )}
            </div>
          </section>
        )}
      </div>
      <footer className="branch-taskbar">
        <button type="button" className="branch-launcher-button" aria-label="This Dot OS apps" aria-expanded={launcherOpen}
          aria-controls={launcherOpen ? "branch-launcher" : undefined} onClick={() => setLauncherOpen((open) => !open)}>
          This Dot OS
        </button>
        {launcherOpen && (
          <nav className="branch-launcher" id="branch-launcher" aria-label="App launcher">
            {APP_IDS.map((app) => (
              <button type="button" key={app} onClick={() => launch(app)}><AppIcon app={app} size={17} />{APPS[app].title}</button>
            ))}
          </nav>
        )}
        <nav className="branch-open-apps" aria-label="Open apps">
          {running.map((app) => (
            <button type="button" key={app} aria-label={APPS[app].title} title={APPS[app].title} aria-pressed={active === app}
              onClick={() => { setActive(active === app ? null : app); setLauncherOpen(false); }}>
              <AppIcon app={app} size={14} /><span>{APPS[app].title}</span>
            </button>
          ))}
        </nav>
        <button type="button" className="branch-exit" aria-label="Exit computer" title="Exit computer (Esc)" onClick={close}>
          <LogoutIcon size={16} /><span>Exit</span>
        </button>
      </footer>
    </div>
  );
}
