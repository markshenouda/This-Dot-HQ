import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from "react";
import { DOT_COMMAND_LIMIT } from "@shared/dotOS";
import { clusterClock, elapsed } from "@shared/blackout";
import type { Destination } from "@shared/tanner";
import { net } from "../game/net";
import { useGame } from "../store";
import { MainframeMonitor } from "./MainframeMonitor";
import { EquipmentPanel } from "./EquipmentPanel";
import { DotTerminal, type TerminalSession } from "./DotTerminal";
import { FileBrowser, Icon, SystemMonitor, TannerAI } from "./OperatorApps";
import { Tools } from "./OperatorTools";

type App = Destination | "Tanner AI";
const programs: Record<App, [string, string]> = {
  Building: ["monitor", "System Monitor"], "Tanner AI": ["tanner", "Tanner AI"],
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
  maximized?: App;
  tile?: Destination;
  rack: string;
}
interface Workspace {
  layout: Layout;
  shell: TerminalSession;
}
// Per-tab memory, never persisted on disk. A different player or round starts fresh.
let scope = "";
const desks = new Map<string, Workspace>();
function workspace(owner: string, address: string) {
  if (owner !== scope) { desks.clear(); scope = owner; }
  const existing = desks.get(address);
  if (existing) return existing;
  const tasks: App[] = ["Building","Tanner AI"];
  const initial: Workspace = {
    layout: { tasks, stack: [...tasks], position: {}, rack: "A01" },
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
  const [layout, setLayout] = useState(local.layout);
  const [menu, setMenu] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const { stack, tasks, tile, maximized } = layout;
  const front = recovery ? "DOT/OS" : stack.at(-1);
  useEffect(() => { local.layout = layout; }, [layout, local]);
  useEffect(() => { if (recovery) setMenu(false); }, [recovery]);

  function open(app: App, rack?: string) {
    setMenu(false);
    setLayout(old => ({
      ...old,
      tasks: old.tasks.includes(app) ? old.tasks : [...old.tasks, app],
      stack: [...old.stack.filter(item => item !== app), app],
      maximized: old.maximized === app ? app : undefined,
      tile: old.tile && app !== "Tanner AI" ? app : old.tile,
      rack: rack ?? old.rack,
    }));
  }
  function dismiss(app: App, remove: boolean) {
    setLayout(old => ({
      ...old,
      tasks: remove ? old.tasks.filter(x => x !== app) : old.tasks,
      stack: old.stack.filter(x => x !== app),
      maximized: undefined, tile: undefined,
    }));
  }
  function arrange() {
    const tool = [...stack].reverse().find((id): id is Destination => id !== "Tanner AI") ?? "Building";
    open(tool);
    open("Tanner AI");
    setLayout(old => ({...old, tile: tile ? undefined : tool, position: {}, maximized: undefined}));
  }
  function toggleFull(app: App) {
    setLayout(old => ({...old, maximized: old.maximized === app ? undefined : app, tile: undefined}));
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

  function startDrag(e: PointerEvent<HTMLElement>) {
    if (e.button || tile || maximized || (e.target as HTMLElement).closest("button")) return;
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
    if (app === "Tanner AI") return <TannerAI open={open} visible={visible} title={app => programs[app][1]}/>;
    if (app === "Building") return <SystemMonitor/>;
    if (app === "Files") return <FileBrowser/>;
    return <>
      {app === front && <form className="os-row os-command" onSubmit={e => {
        e.preventDefault();
        const field = e.currentTarget.elements.namedItem("line") as HTMLInputElement;
        const line = field.value.trim();
        if (!line) return;
        if (/^=([1-9]|1[0-2])$/.test(line)) select(Number(line.slice(1)));
        else send(line);
        field.value = "";
      }}>
        <label htmlFor="panel-line">COMMAND ===&gt;</label>
        <input id="panel-line" name="line" maxLength={DOT_COMMAND_LIMIT} autoComplete="off"
          autoCapitalize="off" placeholder="Command or =panel number" spellCheck={false}/>
        <button>Enter ↵</button>
      </form>}
      <div className="bo-workspace os-inset">
        {app === "Mainframe" ? <MainframeMonitor machine={mainframe}/> :
          app === "Rack map" ? <EquipmentPanel key={layout.rack} focus={layout.rack}/> :
          <Tools tab={app} c={c} hints={operator!.hints} race={race}/>}
      </div>
    </>;
  }

  function renderWindow(app: App) {
    const active = app === front;
    const tool = tile ?? "Building";
    const paired = !recovery && !maximized && (front === "Tanner AI" || front === tool) &&
      stack.includes(tool) && stack.includes("Tanner AI");
    const visible = active || paired && (app === "Tanner AI" || app === tool);
    const [icon,title] = programs[app];
    const pos = layout.position[app];
    const full = maximized === app;
    const kind = app === "Tanner AI" ? "assistant" : app === "Building" ? "monitor" : app === "DOT/OS" ? "terminal" : "tool";
    return <section key={app} hidden={!visible} aria-label={title + " window"}
      className={"os-window os-raised " + kind + (active ? " active" : "") + (full ? " full" : "")}
      style={pos && !tile && !full ? {left:pos.x+"%",top:pos.y+"%"} : undefined}
      onPointerDown={() => { if (!active) open(app); }}
      onFocus={() => { if (!active) open(app); }}>
      <div className="os-title" onPointerDown={startDrag} onPointerMove={e => move(e,app)}
        onLostPointerCapture={() => { drag.current = null; }}
        onDoubleClick={e => { if (!(e.target as HTMLElement).closest("button")) toggleFull(app); }}>
        <Icon name={icon}/><b>{app === "Building" ? "DOT-9 System Monitor" : app === "DOT/OS" ? "DOT/OS Terminal" : title}</b>
        <button aria-label={"Minimize " + title} onClick={() => dismiss(app,false)}>_</button>
        <button className="os-max" aria-label={(full ? "Restore " : "Maximize ") + title} onClick={() => toggleFull(app)}>{full ? "❐" : "□"}</button>
        <button aria-label={"Close " + title} onClick={() => dismiss(app,true)}>×</button>
      </div>
      {content(app,visible)}
      {active && operator!.reply && app !== "DOT/OS" && app !== "Tanner AI" && app !== "Files" &&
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
    <div className={"os-desk" + (tile ? " tiled" : "")} ref={area}>
      <div className="os-shortcuts" role="group" aria-label="Console mode">
        {apps.map(app => <button key={app} onClick={() => open(app)} aria-label={app}
          aria-pressed={front === app} title={programs[app][1] + (shortcut(app) ? " · F" + shortcut(app) : "")}>
          <Icon name={programs[app][0]}/><span>{programs[app][1]}</span>
        </button>)}
      </div>
      {tasks.map(renderWindow)}
      {menu && <div className="os-menu os-raised">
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
      <button className="os-tile" onClick={arrange} title="Arrange the current tool beside Tanner AI">{tile ? "Stack" : "Tile"}</button>
      <div className="os-tasks">{tasks.map(app =>
        <button key={app} aria-label={"Switch to " + app} aria-pressed={front === app} title={programs[app][1]}
          onClick={() => front === app ? dismiss(app,false) : open(app)}>
          <Icon name={programs[app][0]}/><span>{programs[app][1]}</span>
        </button>)}</div>
      <button aria-label="Verify live" title="Verify live (F12)" onClick={() => select(12)}><Icon name="ok"/><span>Verify live</span></button>
      <div className="os-tray" title={race ? "Private session · remaining time" : "Shared mainframe · UTC"}>
        <b>{address}</b><span>{clusterClock(c).slice(0,5)}</span>
        {race && <em title="Time remaining">{elapsed(blackout.endsAt-c.last,false)}</em>}
      </div>
      <button aria-label="Close panel" title="Return to the room (F3)" onClick={close}>Exit</button>
    </footer>
  </div>;
}
