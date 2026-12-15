import { lazy, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { PlayerView } from "@shared/protocol";
import { useGame } from "../store";
import { CloseIcon, ClipboardIcon, ClockIcon, LogoutIcon } from "./icons";
import { ComputerNotepad } from "./computer/ComputerNotepad";
import { DotNet } from "./computer/DotNet";
import { DotPaint } from "./computer/DotPaint";
import { OfficeRadio } from "./computer/OfficeRadio";
import { SnakeGame } from "./computer/SnakeGame";
import { CamelCrossing } from "./computer/CamelCrossing";
import { DeskPlant } from "./computer/DeskPlant";
import { FileCabinet } from "./computer/FileCabinet";
import type { DesktopFile } from "./computer/desktopFiles";
import "./computer/desktop.css";
import "./computer/apps.css";

const PhotoBooth = lazy(() => import("./computer/PhotoBooth").then((module) => ({ default: module.PhotoBooth })));

const APPS = {
  dotnet: { title: "DotNet", detail: "Your office, connected" },
  notes: { title: "Notepad", detail: "A little space to think" },
  paint: { title: "Dot Paint", detail: "Small pixels, big ideas" },
  photos: { title: "Photo Booth", detail: "Make a little memory" },
  radio: { title: "Office Radio", detail: "A soundtrack for your desk" },
  arcade: { title: "Dot Arcade", detail: "One more little round" },
  camel: { title: "Camel Crossing", detail: "Hop the office to the cooler" },
  plant: { title: "My Desk Plant", detail: "A little growing company" },
  files: { title: "File Cabinet", detail: "Your little collection" },
} as const;
type AppId = keyof typeof APPS;
const APP_IDS = Object.keys(APPS) as AppId[];
const isDesktopGame = (app: AppId | null) => app === "arcade" || app === "camel";
const WALLPAPERS = ["evergreen", "blueprint", "terracotta"] as const;
type Wallpaper = typeof WALLPAPERS[number];
interface Bounds { x: number; y: number; width: number; height: number; }
interface AppWindow extends Bounds { minimized: boolean; maximized: boolean; }
interface DesktopState {
  active: AppId | null;
  running: AppId[];
  windows: Record<AppId, AppWindow>;
  wallpaper: Wallpaper;
  customWallpaper?: string | null;
}
const isApp = (value: unknown): value is AppId => APP_IDS.includes(value as AppId);
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

function readDesktop(key: string): DesktopState {
  const initial: DesktopState = {
    active: "dotnet", running: ["dotnet"], wallpaper: "evergreen",
    windows: Object.fromEntries(APP_IDS.map((app, index) => [app, {
      x: 194 + index % 3 * 14, y: 28 + index % 3 * 18,
      width: app === "notes" ? 610 : app === "camel" ? 820 : 660,
      height: app === "notes" ? 410 : app === "dotnet" ? 450 : app === "camel" ? 680 : 490,
      minimized: false, maximized: app === "camel",
    }])) as Record<AppId, AppWindow>,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!saved || typeof saved !== "object") return initial;
    for (const app of APP_IDS) {
      const entry = saved.windows?.[app];
      if (entry && [entry.x, entry.y, entry.width, entry.height].every(Number.isFinite)) {
        initial.windows[app] = {
          x: entry.x, y: entry.y, width: entry.width, height: entry.height,
          minimized: entry.minimized === true, maximized: entry.maximized === true,
        };
      }
    }
    if (Array.isArray(saved.running)) initial.running = [...new Set<AppId>(saved.running.filter(isApp))];
    const active: unknown = saved.active;
    initial.active = isApp(active) && initial.running.includes(active) && !initial.windows[active].minimized
      ? active : [...initial.running].reverse().find((app) => !initial.windows[app].minimized) ?? null;
    if (WALLPAPERS.includes(saved.wallpaper)) initial.wallpaper = saved.wallpaper;
    if (typeof saved.customWallpaper === "string" && saved.customWallpaper.startsWith("data:image/png;base64,") && saved.customWallpaper.length < 1_000_000) initial.customWallpaper = saved.customWallpaper;
  } catch { /* A workstation can still be used when browser storage is unavailable. */ }
  return initial;
}

function DotMark() {
  return <span className="branch-dotmark" aria-hidden="true"><i /><i /><i /></span>;
}

function AppIcon({ app, size = 20 }: { app: AppId; size?: number }) {
  const paths: Partial<Record<AppId, string>> = {
    paint: "m4 17 10-10 3 3-10 10H4v-3ZM14 7l2-2 3 3-2 2M3 4h6M3 8h3M15 17h6M18 14v6",
    photos: "M3 7h5l2-3h4l2 3h5v13H3V7Zm13 6a4 4 0 1 0-8 0 4 4 0 0 0 8 0Z",
    radio: "M4 8h16v12H4V8Zm1-3 12-3M7 12h4M7 16h4M18 14a2 2 0 1 0-4 0 2 2 0 0 0 4 0Z",
    arcade: "M4 15h16v6H4v-6Zm8 0V7m3-3a3 3 0 1 0-6 0 3 3 0 0 0 6 0ZM7 18h2m7 0h1",
    camel: "M3 17v-4c0-1.7 1.3-3 3-3h1c1-2.4 2.7-4 4.5-4 1.6 0 2.7 1.2 3.5 3.5h3c1.7 0 3 1.3 3 3V17M5 17v2.5M9 17v2.5M14 17v2.5M18 17v2.5M20 13V9c0-.8.5-1.5 1.3-1.5H22.5M21 7.5V9M3 13 1.5 15",
    plant: "M7 15h10l-1 7H8l-1-7Zm5 0V7m0 5C5 12 4 7 5 5c5 0 7 4 7 7Zm0-3c6 0 7-4 7-6-5 0-7 3-7 6Z",
    files: "M3 6h7l2 3h9v12H3V6Zm1 6h16M6 3h12v6",
  };
  return <span className={`branch-icon branch-icon-${app}`} aria-hidden="true">
    {app === "notes" ? <ClipboardIcon size={size} /> : <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
      {app === "dotnet" ? <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18M5 6.5h14M5 17.5h14" /></> : <path d={paths[app]} />}
    </svg>}
  </span>;
}

export function ComputerDesktop({ player, close }: { player: PlayerView; close: () => void }) {
  const storageKey = `clocked-in:branch-os:desktop:${player.name.toLowerCase()}`;
  const outage = useGame(state => state.view?.building.mode === "blackout");
  const [saved, setDesktop] = useState(() => readDesktop(storageKey));
  // Filter restored and minimized games too, before any of them can mount.
  const desktop = useMemo(() => {
    if (!outage || !saved.running.some(isDesktopGame)) return saved;
    const running = saved.running.filter(app => !isDesktopGame(app));
    const active = isDesktopGame(saved.active)
      ? [...running].reverse().find(app => !saved.windows[app].minimized) ?? null : saved.active;
    return { ...saved, running, active };
  }, [saved, outage]);
  const wasPlaying = useRef(false);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [noteRequest, setNoteRequest] = useState<{ id: string } | null>(null);
  const [drawingRequest, setDrawingRequest] = useState<DesktopFile | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const workspace = useRef<HTMLDivElement>(null);
  const taskbarApps = useRef<HTMLElement>(null);
  const gesture = useRef<{ app: AppId; kind: "move" | "resize"; pointer: number; x: number; y: number; bounds: Bounds } | null>(null);
  const online = useGame((state) => state.view?.players.filter((entry) => entry.connected).length ?? 0);
  const compact = size.width < 620 || size.height < 340;

  useEffect(() => {
    const element = workspace.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(desktop)); } catch { /* Preferences are optional. */ }
  }, [desktop, storageKey]);
  useEffect(() => {
    if (saved !== desktop) setDesktop(desktop);
    if (outage && wasPlaying.current) close();
    wasPlaying.current = isDesktopGame(desktop.active);
  }, [outage, saved, desktop, close]);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  useEffect(() => {
    taskbarApps.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [desktop.active, desktop.running.length]);

  function fit(bounds: Bounds): Bounds {
    const width = clamp(bounds.width, Math.min(440, size.width), size.width);
    const height = clamp(bounds.height, Math.min(240, size.height), size.height);
    return { width, height, x: clamp(bounds.x, 0, size.width - width), y: clamp(bounds.y, 0, size.height - height) };
  }
  function focus(app: AppId) {
    setDesktop((state) => state.active === app ? state : {
      ...state, active: app, running: [...state.running.filter((entry) => entry !== app), app],
    });
  }
  function launch(app: AppId, request?: { note?: string; drawing?: DesktopFile }) {
    if (outage && isDesktopGame(app)) return;
    if (app === "notes") setNoteRequest(request?.note ? { id: request.note } : null);
    if (app === "paint") setDrawingRequest(request?.drawing ? { ...request.drawing } : null);
    setDesktop((state) => ({
      ...state, active: app, running: [...state.running.filter((entry) => entry !== app), app],
      windows: {
        ...state.windows,
        [app]: {
          ...state.windows[app],
          minimized: false,
          ...(app === "camel" ? { maximized: true } : {}),
        },
      },
    }));
    setLauncherOpen(false);
  }
  function dismiss(app: AppId, remove: boolean) {
    setDesktop((state) => {
      const running = remove ? state.running.filter((entry) => entry !== app) : state.running;
      return {
        ...state, running,
        active: state.active === app ? [...running].reverse().find((entry) => entry !== app && !state.windows[entry].minimized) ?? null : state.active,
        windows: { ...state.windows, [app]: { ...state.windows[app], minimized: true } },
      };
    });
    setLauncherOpen(false);
  }
  function maximize(app: AppId) {
    setDesktop((state) => ({ ...state, windows: { ...state.windows, [app]: { ...state.windows[app], maximized: !state.windows[app].maximized } } }));
  }
  function startGesture(event: PointerEvent<HTMLElement>, app: AppId, kind: "move" | "resize") {
    if (compact || desktop.windows[app].maximized || event.button !== 0) return;
    if (kind === "move" && (event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    focus(app);
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { app, kind, pointer: event.pointerId, x: event.clientX, y: event.clientY, bounds: fit(desktop.windows[app]) };
  }
  function moveGesture(event: PointerEvent<HTMLElement>) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId || compact) return;
    const dx = event.clientX - current.x, dy = event.clientY - current.y;
    const bounds = fit(current.kind === "move"
      ? { ...current.bounds, x: current.bounds.x + dx, y: current.bounds.y + dy }
      : { ...current.bounds, width: Math.min(current.bounds.width + dx, size.width - current.bounds.x), height: Math.min(current.bounds.height + dy, size.height - current.bounds.y) });
    setDesktop((state) => ({ ...state, windows: { ...state.windows, [current.app]: { ...state.windows[current.app], ...bounds } } }));
  }
  function adjustWithKeyboard(event: KeyboardEvent<HTMLElement>, app: AppId, kind: "move" | "resize") {
    if (event.target !== event.currentTarget || compact || desktop.windows[app].maximized || !event.key.startsWith("Arrow")) return;
    event.preventDefault();
    const step = event.shiftKey ? 20 : 10;
    const dx = event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0;
    const dy = event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0;
    setDesktop((state) => {
      const bounds = fit(state.windows[app]);
      const next = fit(kind === "move" ? { ...bounds, x: bounds.x + dx, y: bounds.y + dy }
        : { ...bounds, width: Math.min(bounds.width + dx, size.width - bounds.x), height: Math.min(bounds.height + dy, size.height - bounds.y) });
      return { ...state, windows: { ...state.windows, [app]: { ...state.windows[app], ...next } } };
    });
  }

  return (
    <div className={`branch-desktop branch-wallpaper-${desktop.wallpaper}${compact ? " is-compact" : ""}`}>
      <div className="branch-workspace" ref={workspace} style={desktop.customWallpaper ? { backgroundImage: `url(${desktop.customWallpaper})`, backgroundSize: "cover", backgroundPosition: "center", imageRendering: "pixelated" } : undefined} onPointerDown={() => launcherOpen && setLauncherOpen(false)}>
        <nav className="branch-shortcuts" aria-label="Desktop apps">
          {APP_IDS.map((app) => <button type="button" className="branch-shortcut" key={app} disabled={outage && isDesktopGame(app)} onClick={() => launch(app)}>
            <AppIcon app={app} size={28} /><span>{APPS[app].title}</span>
          </button>)}
        </nav>
        <div className="branch-wallpaper-brand" aria-hidden="true"><DotMark /><strong>THIS DOT</strong><span>A little space for good work.</span></div>
        <div className="branch-workstation"><span className="branch-online-dot" />{player.name}’s workstation</div>
        {desktop.running.map((app, index) => {
          const window = desktop.windows[app];
          const full = compact || window.maximized;
          const bounds = fit(window);
          return <section key={app} aria-labelledby={`branch-title-${app}`} className={`branch-window${desktop.active === app ? " is-active" : ""}${full ? " is-maximized" : ""}`}
            hidden={window.minimized || (compact && desktop.active !== app)}
            style={{ left: full ? 0 : bounds.x, top: full ? 0 : bounds.y, width: full ? "100%" : bounds.width, height: full ? "100%" : bounds.height, zIndex: index + 1 }}
            onPointerDown={() => focus(app)} onFocus={() => focus(app)} onPointerMove={moveGesture}
            onPointerUp={() => { gesture.current = null; }} onPointerCancel={() => { gesture.current = null; }} onLostPointerCapture={() => { gesture.current = null; }}>
            <header className="branch-titlebar" tabIndex={full ? undefined : 0} aria-label={`Move ${APPS[app].title} window`} title={full ? undefined : "Drag to move · use arrow keys when focused"}
              onPointerDown={(event) => startGesture(event, app, "move")} onKeyDown={(event) => adjustWithKeyboard(event, app, "move")}
              onDoubleClick={(event) => { if (!compact && !(event.target as HTMLElement).closest("button")) maximize(app); }}>
              <AppIcon app={app} size={14} /><h2 id={`branch-title-${app}`}>{APPS[app].title}</h2>
              <span className="branch-window-caption">{APPS[app].detail}</span>
              <button type="button" aria-label={`Minimize ${APPS[app].title}`} onClick={() => dismiss(app, false)}>−</button>
              {!compact && <button type="button" aria-label={`${window.maximized ? "Restore" : "Maximize"} ${APPS[app].title}`} onClick={() => maximize(app)}><span className={`branch-maximize-icon${window.maximized ? " is-restored" : ""}`} /></button>}
              <button type="button" aria-label={`Close ${APPS[app].title}`} onClick={() => dismiss(app, true)}><CloseIcon size={13} /></button>
            </header>
            <div className="branch-window-content">
              <Suspense fallback={<p className="os-status" role="status">Opening {APPS[app].title}…</p>}>
              {app === "notes" && <ComputerNotepad playerName={player.name} request={noteRequest} />}
              {app === "dotnet" && <DotNet player={player} openNotes={() => launch("notes")} />}
              {app === "paint" && <DotPaint playerName={player.name} request={drawingRequest} useWallpaper={(image) => setDesktop((state) => ({ ...state, customWallpaper: image }))} />}
              {app === "photos" && <PhotoBooth player={player} />}
              {app === "radio" && <OfficeRadio playerName={player.name} />}
              {app === "arcade" && <SnakeGame playerName={player.name} foreground={desktop.active === app && !window.minimized} />}
              {app === "camel" && <CamelCrossing playerName={player.name} foreground={desktop.active === app && !window.minimized} />}
              {app === "plant" && <DeskPlant playerName={player.name} />}
              {app === "files" && <FileCabinet playerName={player.name} openDrawing={(file) => launch("paint", { drawing: file })} openNote={(id) => launch("notes", { note: id })} />}
              </Suspense>
            </div>
            {!full && <button type="button" className="branch-resize" aria-label={`Resize ${APPS[app].title}`} title="Drag to resize · use arrow keys when focused"
              onPointerDown={(event) => startGesture(event, app, "resize")} onKeyDown={(event) => adjustWithKeyboard(event, app, "resize")} />}
          </section>;
        })}
      </div>
      <footer className="branch-taskbar">
        <button type="button" className="branch-launcher-button" aria-label="This Dot OS apps" aria-expanded={launcherOpen} aria-controls={launcherOpen ? "branch-launcher" : undefined} onClick={() => setLauncherOpen((open) => !open)}><DotMark /><span>This Dot OS</span></button>
        {launcherOpen && <nav className="branch-launcher" id="branch-launcher" aria-label="App launcher">
          <div className="branch-launcher-head"><DotMark /><div><strong>This Dot OS</strong><small>{player.name}’s workstation</small></div></div>
          {APP_IDS.map((app) => <button type="button" key={app} disabled={outage && isDesktopGame(app)} onClick={() => launch(app)}><AppIcon app={app} size={23} /><span><strong>{APPS[app].title}</strong><small>{APPS[app].detail}</small></span></button>)}
          <fieldset className="branch-wallpaper-picker"><legend>Desktop wallpaper</legend>{WALLPAPERS.map((wallpaper) => <button type="button" key={wallpaper} className={`branch-swatch-${wallpaper}`} aria-label={`${wallpaper} wallpaper`} aria-pressed={!desktop.customWallpaper && desktop.wallpaper === wallpaper} onClick={() => setDesktop((state) => ({ ...state, wallpaper, customWallpaper: null }))}>{wallpaper}</button>)}</fieldset>
        </nav>}
        <nav ref={taskbarApps} className="branch-open-apps" aria-label="Open apps">{desktop.running.map((app) => <button type="button" key={app} aria-label={APPS[app].title} title={APPS[app].title} aria-pressed={desktop.active === app && !desktop.windows[app].minimized}
          onClick={() => desktop.active === app && !desktop.windows[app].minimized ? dismiss(app, false) : launch(app)}><AppIcon app={app} size={15} /><span>{APPS[app].title}</span></button>)}</nav>
        <div className="branch-system-tray"><span className="branch-network" title={`${online} online`}><span className="branch-online-dot" />{online} online</span><time title={`Local time · ${now.toLocaleDateString()}`} dateTime={now.toISOString()}><ClockIcon size={13} />{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time></div>
        <button type="button" className="branch-exit" aria-label="Exit computer" title="Exit computer (Esc)" onClick={close}><LogoutIcon size={16} /><span>Exit</span></button>
      </footer>
    </div>
  );
}
