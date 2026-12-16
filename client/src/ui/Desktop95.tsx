import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from "react";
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

type Position = { x: number; y: number };
interface Layout {
  tasks: App[];
  stack: App[];
  position: Partial<Record<App,Position>>;
  maximized: Partial<Record<App, boolean>>;
  tile?: Destination;
  rack: string;
}
interface Workspace {
  layout: Omit<Layout, "stack">;
  shell: TerminalSession;
}

// Leave both shortcut columns clear and expose a title bar between steps.
const cascade = [{ x: 13, y: 1 }, { x: 15, y: 6.5 }, { x: 17, y: 12 }, { x: 19, y: 17.5 }];
function initialPosition(app: App, { tasks, stack, position }: Layout): Position {
  const saved = position[app];
  if (app === "TannerCyber") return saved ?? { x: 26, y: 46 };
  // Prefer a free row, then one under a minimized or least recently focused window.
  const rows = [...tasks, ...stack].map(id => position[id]?.y);
  const candidates = saved ? [saved, ...cascade] : cascade;
  return candidates.reduce((best, slot) => rows.lastIndexOf(slot.y) < rows.lastIndexOf(best.y) ? slot : best);
}

// Per-tab memory, never persisted on disk. A different player or round starts fresh.
let scope = "";
const desks = new Map<string, Workspace>();
function workspace(owner: string, address: string) {
  if (owner !== scope) { desks.clear(); scope = owner; }
  const existing = desks.get(address);
  if (existing) return existing;
  const initial: Workspace = {
    layout: { tasks: [], position: {}, maximized: {}, rack: "A01" },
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
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const { stack, tasks, tile, maximized } = layout;
  const front = recovery ? "DOT/OS" : stack.at(-1);
  // Minimize hides a tiled pair until both windows are back on the desktop.
  const tiled = !recovery && !!tile && !maximized[tile] && !maximized.TannerCyber &&
    (front === "TannerCyber" || front === tile) && stack.includes(tile) && stack.includes("TannerCyber");
  useEffect(() => {
    const { stack: _, ...saved } = layout;
    local.layout = saved;
  }, [layout, local]);
  useEffect(() => { if (recovery) setMenu(false); }, [recovery]);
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
        position: running ? old.position : { ...old.position, [app]: initialPosition(app, old) },
        stack: [...old.stack.filter(item => item !== app), app],
        tile: tiled && app !== "TannerCyber" && !old.maximized[app] ? app : old.tile,
        rack: rack ?? old.rack,
      };
    });
  }
  function dismiss(app: App, remove: boolean) {
    setLayout(old => ({
      ...old,
      tasks: remove ? old.tasks.filter(x => x !== app) : old.tasks,
      stack: old.stack.filter(x => x !== app),
      maximized: remove ? { ...old.maximized, [app]: false } : old.maximized,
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
      maximized: { ...old.maximized, [tool]: false, TannerCyber: false },
    }));
  }
  function toggleFull(app: App) {
    setLayout(old => ({
      ...old, maximized: { ...old.maximized, [app]: !old.maximized[app] },
      tile: app === old.tile || app === "TannerCyber" ? undefined : old.tile,
    }));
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

  function startDrag(e: PointerEvent<HTMLElement>, app: App) {
    if (e.button || tiled || maximized[app] || (e.target as HTMLElement).closest("button")) return;
    const bounds = e.currentTarget.parentElement!.getBoundingClientRect();
    drag.current = {id:e.pointerId, x:e.clientX - bounds.left, y:e.clientY - bounds.top};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent<HTMLElement>, app: App) {
    const start = drag.current;
    if (!start || start.id !== e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const bounds = area.current!.getBoundingClientRect();
    const win = e.currentTarget.parentElement!.getBoundingClientRect();
    const x = 100 * Math.max(0,Math.min(bounds.width - win.width,e.clientX - start.x - bounds.left)) / bounds.width;
    const y = 100 * Math.max(0,Math.min(bounds.height - win.height,e.clientY - start.y - bounds.top)) / bounds.height;
    setLayout(old => ({...old,position:{...old.position,[app]:{x,y}}}));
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
    const full = maximized[app];
    const pos = !tiled && !full ? layout.position[app] : undefined;
    const kind = app === "TannerCyber" ? "assistant" : app === "Building" ? "monitor" : app === "DOT/OS" ? "terminal" : "tool";
    return <section key={app} hidden={!visible} aria-label={title + " window"}
      className={"os-window os-raised " + kind + (active ? " active" : "") + (full ? " full" : "")}
      style={{ zIndex: layer + 1, left: pos && pos.x + "%", top: pos && pos.y + "%" }}
      onPointerDown={() => { if (!active) open(app); }}
      onFocus={() => { if (!active) open(app); }}>
      <div className="os-title" onPointerDown={e => startDrag(e,app)} onPointerMove={e => move(e,app)}
        onLostPointerCapture={() => { drag.current = null; }}
        onDoubleClick={e => { if (!(e.target as HTMLElement).closest("button")) toggleFull(app); }}>
        <Icon name={icon}/><b>{app === "Building" ? "DOT-9 System Monitor" : app === "DOT/OS" ? "DOT/OS Terminal" : title}</b>
        <button aria-label={"Minimize " + title} onClick={() => dismiss(app,false)}>_</button>
        <button className="os-max" aria-label={(full ? "Restore " : "Maximize ") + title} onClick={() => toggleFull(app)}>{full ? "❐" : "□"}</button>
        <button aria-label={"Close " + title} onClick={() => dismiss(app,true)}>×</button>
      </div>
      {content(app,visible)}
      {active && operator!.reply && app !== "DOT/OS" && app !== "TannerCyber" && app !== "Files" &&
        <pre className="bo-response os-inset" role="status">{operator!.reply}</pre>}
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
