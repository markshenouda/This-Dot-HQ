import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from "react";
import { DOT_COMMAND_LIMIT } from "@shared/dotOS";
import { clusterClock, elapsed } from "@shared/blackout";
import type { Destination } from "@shared/tanner";
import { net } from "../game/net";
import { useGame } from "../store";
import { MainframeMonitor } from "./MainframeMonitor";
import { EquipmentPanel } from "./EquipmentPanel";
import { DotTerminal, type TerminalSession } from "./DotTerminal";
import { FileBrowser, Icon, SystemMonitor, TannerCyber } from "./OperatorApps";
import { Tools } from "./OperatorTools";

type App = Destination | "TannerCyber";
const programs: Record<App, [string, string]> = {
  Building: ["monitor", "System Monitor"], "TannerCyber": ["tanner", "TannerCyber"],
  "Rack map": ["map", "Rack Map"], Logs: ["log", "Event Log"], "DOT/OS": ["shell", "Terminal"],
  Files: ["files", "Files"], Mainframe: ["rack", "Mainframe"], Jobs: ["jobs", "Jobs"],
  Storage: ["storage", "Storage"], Network: ["network", "Network"],
  Deployments: ["deploy", "Deployments"], Manual: ["manual", "Manual"],
};
const apps = Object.keys(programs) as App[];
const shortcut = (app: App) => keys.findIndex(key => key === app) + 1;
const keys = ["Manual", "DOT/OS", "Exit", "Mainframe", "Jobs", "Storage", "Network",
  "Building", "Rack map", "Logs", "Deployments", "Verify live"] as const;
const send = (command: string) => net.b1({action:"execute", command});

type Side = "left" | "right";
const edges = ["n", "s", "w", "e", "nw", "ne", "sw"] as const;
type Edge = typeof edges[number] | "se";
// Floating bounds are percentages of the usable desktop, excluding the taskbar.
interface Bounds { x: number; y: number; width: number; height: number }
interface AppWindow {
  bounds: Bounds;
  side?: Side;
  maximized?: boolean;
}
interface Layout {
  tasks: App[];
  stack: App[];
  windows: Partial<Record<App, AppWindow>>;
  split: number;
  tile?: Destination;
  rack: string;
}
interface Workspace {
  layout: Omit<Layout, "stack">;
  shell: TerminalSession;
}

// Leave both shortcut columns clear and expose a title bar between steps.
const cascade = [{ x: 13, y: 1 }, { x: 15, y: 6.5 }, { x: 17, y: 12 }, { x: 19, y: 17.5 }];
function initialBounds(app: App, { tasks, stack, windows }: Layout): Bounds {
  const saved = windows[app]?.bounds;
  if (app === "TannerCyber") return saved ?? { x: 26, y: 46, width: 61, height: 52 };
  // Prefer a free row, then one under a minimized or least recently focused window.
  const rows = [...tasks, ...stack].map(id => windows[id]?.bounds.y);
  const candidates = saved ? [saved, ...cascade] : cascade;
  const pos = candidates.reduce((best, slot) => rows.lastIndexOf(slot.y) < rows.lastIndexOf(best.y) ? slot : best);
  const size = saved ?? (app === "Building" ? { width: 62, height: 56 } : { width: 68, height: 81 });
  return { x: pos.x, y: pos.y, width: size.width, height: size.height };
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
function pane(side: Side, split: number): Bounds {
  return { x: side === "left" ? 0 : split, y: 0, width: side === "left" ? split : 100 - split, height: 100 };
}
function frame({ x, y, width, height }: Bounds) {
  return { left: x + "%", top: y + "%", width: width + "%", height: height + "%" };
}

interface Drag {
  id: number;
  app: App;
  kind: Edge | "move" | "split";
  x: number;
  y: number;
  original: Bounds;
  start: Bounds;
  split: number;
  moved: boolean;
}

// Per-tab memory, never persisted on disk. A different player or round starts fresh.
let scope = "";
const desks = new Map<string, Workspace>();
function workspace(owner: string, address: string) {
  if (owner !== scope) { desks.clear(); scope = owner; }
  const existing = desks.get(address);
  if (existing) return existing;
  const initial: Workspace = {
    layout: { tasks: [], windows: {}, split: 50, rack: "A01" },
    shell: { cwd: "/work", lines: [], history: [], lastSeq: 0, draft: "" },
  };
  desks.set(address, initial);
  return initial;
}

export function Desktop95({ address, close }: { address: string; close: () => void }) {
  const { operator, dotOS, mainframe, blackout } = useGame(s => s.view)!;
  const c = operator!.cluster!;
  const race = blackout.phase === "running";
  const recovery = dotOS!.phase !== "online";
  const [local] = useState(() => workspace([net.selfId, blackout.runId, blackout.phase].join("/"),address));
  // Returning to a desk keeps its session and taskbar, with every window minimized.
  const [layout, setLayout] = useState<Layout>(() => ({ ...local.layout, stack: [] }));
  const [menu, setMenu] = useState(false);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<Side>();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const area = useRef<HTMLDivElement>(null);
  const { stack, tasks, tile, windows } = layout;
  // Keep controls usable while allowing two windows on the smallest desktop.
  const minWidth = Math.min(48, 100 * 280 / size.width);
  const minHeight = Math.min(50, 100 * 210 / size.height);
  const split = clamp(layout.split, minWidth, 100 - minWidth);
  const front = recovery ? "DOT/OS" : stack.at(-1);
  // Minimize hides a tiled pair until both windows are back on the desktop.
  const tiled = !recovery && !!tile && !windows[tile]?.maximized && !windows.TannerCyber?.maximized &&
    (front === "TannerCyber" || front === tile) && stack.includes(tile) && stack.includes("TannerCyber");
  useEffect(() => {
    const desk = area.current;
    if (!desk) return;
    const observer = new ResizeObserver(([{ contentRect }]) => setSize(contentRect));
    observer.observe(desk);
    return () => observer.disconnect();
  }, [recovery]);
  useEffect(() => {
    const { stack: _, ...saved } = layout;
    local.layout = saved;
  }, [layout, local]);
  useEffect(() => {
    if (recovery) {
      setMenu(false);
      drag.current = null;
      setPreview(undefined);
    }
  }, [recovery]);
  useEffect(() => {
    // A function key can switch apps while the old window still owns keyboard input.
    area.current?.querySelector<HTMLElement>(".os-window:not(.active) :focus")?.blur();
  }, [front]);

  function open(app: App, rack?: string) {
    setMenu(false);
    setLayout(old => {
      const running = old.tasks.includes(app);
      return {
        ...old,
        tasks: running ? old.tasks : [...old.tasks, app],
        windows: running ? old.windows : { ...old.windows, [app]: { bounds: initialBounds(app, old) } },
        stack: [...old.stack.filter(item => item !== app), app],
        tile: tiled && app !== "TannerCyber" && !old.windows[app]?.maximized ? app : old.tile,
        rack: rack ?? old.rack,
      };
    });
  }
  function dismiss(app: App, remove: boolean) {
    setLayout(old => ({
      ...old,
      tasks: remove ? old.tasks.filter(x => x !== app) : old.tasks,
      stack: old.stack.filter(x => x !== app),
      tile: remove && (app === old.tile || app === "TannerCyber") ? undefined : old.tile,
    }));
  }
  function arrange() {
    const tool = [...stack].reverse().find((id): id is Destination => id !== "TannerCyber")
      ?? (c.incident ? "DOT/OS" : "Building");
    open(tool);
    open("TannerCyber");
    setLayout(old => ({
      ...old, tile: tiled ? undefined : tool,
      windows: {
        ...old.windows,
        [tool]: { bounds: old.windows[tool]!.bounds },
        TannerCyber: { bounds: old.windows.TannerCyber!.bounds },
      },
    }));
  }
  function updateWindow(app: App, change: Partial<AppWindow>) {
    setLayout(old => ({
      ...old, windows: { ...old.windows, [app]: { ...old.windows[app]!, ...change } },
      tile: app === old.tile || app === "TannerCyber" ? undefined : old.tile,
    }));
  }
  function toggleFull(app: App) {
    updateWindow(app, { maximized: !windows[app]?.maximized });
  }
  function select(number: number) {
    const key = keys[number - 1];
    if (key === "Exit") return close();
    if (!key || recovery) return;
    if (key === "Verify live") { open("Mainframe"); send("verify-live"); }
    else open(key);
  }
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === "Escape" && menu) { e.preventDefault(); setMenu(false); return; }
    if (e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || !/^F([1-9]|1[0-2])$/.test(e.key) || e.key === "F3") return;
    e.preventDefault();
    if (!e.repeat) select(Number(e.key.slice(1)));
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown",key);
    return () => window.removeEventListener("keydown",key);
  }, []);

  function fit(bounds: Bounds): Bounds {
    const width = Math.max(minWidth, bounds.width), height = Math.max(minHeight, bounds.height);
    return { width, height, x: clamp(bounds.x, 0, 100 - width), y: clamp(bounds.y, 0, 100 - height) };
  }
  function resize(app: App, start: Bounds, edge: Edge, dx: number, dy: number) {
    const { x, y, width, height } = start;
    const left = edge.includes("w") ? clamp(x + dx, 0, x + width - minWidth) : x;
    const top = edge.includes("n") ? clamp(y + dy, 0, y + height - minHeight) : y;
    const right = edge.includes("e") ? clamp(x + width + dx, x + minWidth, 100) : x + width;
    const bottom = edge.includes("s") ? clamp(y + height + dy, y + minHeight, 100) : y + height;
    updateWindow(app, { bounds: { x: left, y: top, width: right - left, height: bottom - top } });
  }
  function setSplit(value: number) {
    setLayout(old => ({ ...old, split: clamp(value, minWidth, 100 - minWidth) }));
  }
  function startDrag(e: PointerEvent<HTMLElement>, app: App, kind: Drag["kind"]) {
    if (e.button || !e.isPrimary || (kind === "move" && (e.target as HTMLElement).closest("button"))) return;
    const win = windows[app]!;
    const start = fit(win.bounds);
    if (kind === "move" && (tiled || win.maximized || win.side)) {
      // Restore under the same point of the title bar, even when dragging from the right pane.
      const desk = area.current!.getBoundingClientRect();
      const rect = e.currentTarget.parentElement!.getBoundingClientRect();
      start.x = 100 * (e.clientX - desk.left) / desk.width - start.width * (e.clientX - rect.left) / rect.width;
      start.y = 0;
    }
    drag.current = { id: e.pointerId, app, kind, x: e.clientX, y: e.clientY,
      original: win.bounds, start, split, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function snapTarget(e: PointerEvent<HTMLElement>): Side | undefined {
    const desk = area.current!.getBoundingClientRect();
    if (e.clientY < desk.top || e.clientY > desk.bottom) return;
    if (e.clientX <= desk.left + 20) return "left";
    if (e.clientX >= desk.right - 20) return "right";
  }
  function move(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return;
    d.moved = true;
    const dx = 100 * (e.clientX - d.x) / size.width, dy = 100 * (e.clientY - d.y) / size.height;
    if (d.kind === "split") return setSplit(d.split + dx);
    if (d.kind !== "move") return resize(d.app, d.start, d.kind, dx, dy);
    setPreview(snapTarget(e));
    const bounds = fit({ ...d.start, x: d.start.x + dx, y: d.start.y + dy });
    updateWindow(d.app, { bounds, side: undefined, maximized: false });
  }
  function endDrag(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setPreview(undefined);
    if (e.type === "pointerup" && d.moved && d.kind === "move") {
      const side = snapTarget(e);
      if (side) updateWindow(d.app, { side, bounds: d.original });
    }
  }
  function adjust(e: ReactKeyboardEvent, app: App, side?: Side) {
    const dx = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const dy = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    if (side) setSplit(split + dx * 2);
    else resize(app, fit(windows[app]!.bounds), "se", dx * 2, dy * 2);
  }

  function content(app: App, visible: boolean) {
    if (app === "DOT/OS") return <DotTerminal active={visible} focused={app === front} session={local.shell} select={select}/>;
    if (app === "TannerCyber") return <TannerCyber visible={visible}/>;
    if (app === "Building") return <SystemMonitor/>;
    if (app === "Files") return <FileBrowser/>;
    const commandId = "panel-line-" + programs[app][0];
    return <>
      <form className="os-row os-command" onSubmit={e => {
        e.preventDefault();
        const field = e.currentTarget.elements.namedItem("line") as HTMLInputElement;
        const line = field.value.trim();
        if (!line) return;
        if (/^=([1-9]|1[0-2])$/.test(line)) select(Number(line.slice(1)));
        else send(line);
        field.value = "";
      }}>
        <label htmlFor={commandId}>COMMAND ===&gt;</label>
        <input id={commandId} name="line" maxLength={DOT_COMMAND_LIMIT} autoComplete="off"
          autoCapitalize="off" placeholder="Command or =panel number" spellCheck={false}/>
        <button>Enter ↵</button>
      </form>
      <div className="bo-workspace os-inset">
        {app === "Mainframe" ? <MainframeMonitor machine={mainframe}/> :
          app === "Rack map" ? <EquipmentPanel key={layout.rack} focus={layout.rack}/> :
          <Tools tab={app} c={c} hints={operator!.hints} race={race}/>}
      </div>
    </>;
  }

  function renderWindow(app: App) {
    const active = app === front;
    const layer = stack.indexOf(app);
    const visible = layer >= 0 && (!tiled || app === "TannerCyber" || app === tile);
    const [icon,title] = programs[app];
    const win = windows[app]!;
    const full = win.maximized;
    const side = tiled ? (app === "TannerCyber" ? "right" : "left") : win.side;
    const bounds = side ? pane(side, split) : fit(win.bounds);
    const kind = app === "TannerCyber" ? "assistant" : app === "Building" ? "monitor" : app === "DOT/OS" ? "terminal" : "tool";
    return <section key={app} hidden={!visible} aria-label={title + " window"}
      className={"os-window os-raised " + kind + (active ? " active" : "") + (full ? " full" : "")}
      style={{ zIndex: layer + 1, ...(!full && frame(bounds)) }}
      onPointerMove={move} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}
      onPointerDown={() => { if (!active) open(app); }}
      onFocus={() => { if (!active) open(app); }}>
      <div className="os-title" onPointerDown={e => startDrag(e, app, "move")}
        onDoubleClick={e => { if (!(e.target as HTMLElement).closest("button")) toggleFull(app); }}>
        <Icon name={icon}/><b title="Drag to move · Drop at the left or right edge to snap · Double-click to maximize or restore">
          {app === "Building" ? "DOT-9 System Monitor" : app === "DOT/OS" ? "DOT/OS Terminal" : title}
        </b>
        <button aria-label={"Minimize " + title} onClick={() => dismiss(app,false)}>_</button>
        <button className="os-max" aria-label={(full ? "Restore " : "Maximize ") + title} onClick={() => toggleFull(app)}
          title="Left or right arrow to snap · Down arrow to restore"
          onKeyDown={e => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "ArrowDown") return;
            e.preventDefault();
            updateWindow(app, { maximized: false, side: e.key === "ArrowLeft" ? "left" : e.key === "ArrowRight" ? "right" : undefined });
          }}>{full ? "❐" : "□"}</button>
        <button aria-label={"Close " + title} onClick={() => dismiss(app,true)}>×</button>
      </div>
      {content(app,visible)}
      {active && operator!.reply && app !== "DOT/OS" && app !== "TannerCyber" && app !== "Files" &&
        <pre className="bo-response os-inset" role="status">{operator!.reply}</pre>}
      {!full && (side ?
        <div className={"os-edge " + (side === "left" ? "e" : "w")} role="separator" tabIndex={0}
          aria-label="Adjust split" aria-orientation="vertical" aria-valuenow={Math.round(split)}
          aria-valuemin={Math.round(minWidth)} aria-valuemax={Math.round(100 - minWidth)}
          title="Drag or use arrow keys to adjust the split"
          onPointerDown={e => startDrag(e, app, "split")} onKeyDown={e => adjust(e, app, side)}/>
        : <>
          {edges.map(edge => <div key={edge} className={"os-edge " + edge}
            onPointerDown={e => startDrag(e, app, edge)}/>)}
          <button className="os-edge se" aria-label={"Resize " + title} title="Drag or use arrow keys to resize"
            onPointerDown={e => startDrag(e, app, "se")} onKeyDown={e => adjust(e, app)}/>
        </>)}
    </section>;
  }

  if (recovery) return <div className="bo-console">
    <header className="bo-strip"><h2 id="world-panel-title">DOT-9 console</h2>
      <strong>{address} / Recovery</strong><button aria-label="Close panel" onClick={close}>Exit</button></header>
    <div className="bo-workspace"><DotTerminal active focused session={local.shell} select={select}/></div>
  </div>;

  return <div className="os95" onPointerDown={e => {
    if (!(e.target as HTMLElement).closest(".os-start,.os-menu")) setMenu(false);
  }}>
    <h2 id="world-panel-title" hidden>DOT-9 console</h2>
    <div className={"os-desk" + (!front ? " desktop" : tiled ? " tiled" : "")} ref={area}>
      <div className="os-shortcuts" role="group" aria-label="Console mode">
        {apps.map(app => <button key={app} onClick={() => open(app)} aria-label={app}
          aria-pressed={front === app} title={programs[app][1] + (shortcut(app) ? " · F" + shortcut(app) : "")}>
          <Icon name={programs[app][0]}/><span>{programs[app][1]}</span>
        </button>)}
      </div>
      {tasks.map(renderWindow)}
      {preview && <div className="os-snap-preview" aria-hidden="true" style={{ ...frame(pane(preview, split)), zIndex: stack.length + 1 }}/>}
      {menu && <div className="os-menu os-raised" style={{ zIndex: stack.length + 1 }}>
        <strong>DOT/OS 95</strong>
        {apps.map(app => <button key={app} onClick={() => open(app)} aria-label={"Launch " + app}>
          <Icon name={programs[app][0]}/>{programs[app][1]}
          <small>{shortcut(app) > 0 && "F" + shortcut(app)}</small>
        </button>)}
        <button onClick={() => select(12)}><Icon name="ok"/>Verify service<small>F12</small></button>
      </div>}
    </div>
    <footer className="os-taskbar">
      <button className="os-start" onClick={() => setMenu(!menu)} aria-expanded={menu}><Icon name="logo"/>Start</button>
      <button className="os-tile" onClick={arrange} title="Arrange the current tool beside TannerCyber">{tiled ? "Stack" : "Tile"}</button>
      <div className="os-tasks">{tasks.map(app =>
        <button key={app} aria-label={"Switch to " + app} aria-pressed={front === app} title={programs[app][1]}
          onClick={() => front === app ? dismiss(app,false) : open(app)}>
          <Icon name={programs[app][0]}/><span>{programs[app][1]}</span>
        </button>)}</div>
      <button aria-label="Verify live" title="Verify live (F12)" onClick={() => select(12)}><Icon name="ok"/><span>Verify live</span></button>
      <div className="os-tray" title={race ? (c.incident?"Team defense · remaining time":"Private session · remaining time") : "Shared mainframe · UTC"}>
        <b>{address}</b><span>{clusterClock(c).slice(0,5)}</span>
        {race && <em title="Time remaining">{elapsed(blackout.endsAt-c.last,false)}</em>}
      </div>
      <button aria-label="Close panel" title="Return to the room (F3)" onClick={close}>Exit</button>
    </footer>
  </div>;
}
