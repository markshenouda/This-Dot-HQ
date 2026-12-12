import { useEffect, useRef, useState } from "react";
import { clusterClock } from "@shared/blackout";
import { TANNER_LIMIT, type Conversation, type Destination, type DirectoryView } from "@shared/tanner";
import { useGame } from "../store";
import { net } from "../game/net";

const sprite = new URL("./dot-icons.svg", import.meta.url).href;
export function Icon({ name }: { name: string }) {
  if (name === "tanner") return <img className="os-icon os-tanner" src="/assets/portraits/tanner.webp"
    alt="" draggable={false} />;
  return <svg className="os-icon" viewBox="0 0 32 32" shapeRendering="crispEdges" aria-hidden="true">
    <use href={sprite + "#" + name} />
  </svg>;
}

async function request<T>(endpoint: "files" | "tanner", body: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/b1/" + endpoint, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ selfId: net.selfId, runId: net.latest?.blackout.runId, ...body }), signal,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Unable to contact DOT-9.");
  return result;
}

export function FileBrowser() {
  const [path, open] = useState("/");
  const [revision, refresh] = useState(0);
  const [directory, set] = useState<DirectoryView>();
  const [error, fail] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fail("");
    set(undefined);
    request<DirectoryView>("files", { path }, controller.signal).then(set).catch(e => {
      if (!controller.signal.aborted) fail(e.message);
    });
    return () => controller.abort();
  }, [path, revision]);
  return <div className="os-files">
    <div className="os-row">
      <button disabled={path === "/"} onClick={() => open(path.slice(0, path.lastIndexOf("/")) || "/")}>Up</button>
      <button onClick={() => refresh(n => n + 1)}>Refresh</button>
      <code>{path}</code>
    </div>
    <div className="os-inset">
      {error || (!directory && "Reading volume…")}
      {directory?.entries?.map(entry => <button key={entry.path} onClick={() => open(entry.path)}>
        <Icon name={entry.folder ? "files" : "log"} />{entry.path.split("/").pop()}{entry.folder && "/"}
      </button>)}
      {directory?.entries?.length === 0 && "Empty folder"}
      {directory?.text !== undefined && <pre>{directory.text}</pre>}
    </div>
    <small>Read only · Use Terminal to edit files in /work.</small>
  </div>;
}

export function TannerAI({ open, title, visible }: {
  open: (app: Destination, rack?: string) => void;
  title: (app: Destination) => string;
  visible: boolean;
}) {
  const [thread, show] = useState<Conversation>();
  const [draft, edit] = useState("");
  const [pending, setPending] = useState("");
  const [error, fail] = useState("");
  const transcript = useRef<HTMLDivElement>(null);
  const race = useGame(s => s.view?.blackout.phase === "running");
  const connected = useGame(s => Boolean(s.view?.serverRoom?.links && s.view.mainframe?.channels));
  const last = thread?.turns.at(-1);
  useEffect(() => {
    const controller = new AbortController();
    request<Conversation>("tanner", {}, controller.signal).then(show).catch(e => {
      if (!controller.signal.aborted) fail(e.message);
    });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (visible && transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [thread, pending, error, visible]);
  async function ask(text: string) {
    const question = text.trim();
    if (pending || !question) return;
    setPending(question);
    edit("");
    fail("");
    try { show(await request<Conversation>("tanner", { question })); }
    catch (e) { fail(e instanceof Error ? e.message : "Tanner AI disconnected. Try the Manual."); }
    finally { setPending(""); }
  }
  const line = (user: boolean, text: string, guide = false) =>
    <div className="ta-line">
      <Icon name={user ? "monitor" : "tanner"} />
      <div><b>{user ? "You" : "Tanner AI"}{guide && <small> · Field guide</small>}</b>{text}</div>
    </div>;
  return <div className="ta-chat">
    <div className="os-inset ta-history" ref={transcript} role="log" aria-label="Tanner AI conversation">
      {line(false, race ? "I can read your private DOT-9 session. Tell me what looks wrong, or ask for one clue at a time."
        : "All six desks connect to DOT-9. Ask me about the hardware, files or jobs. Our conversation follows you between terminals.")}
      {thread?.turns.map((turn,i) => <div key={i}>{line(true,turn.question)}{line(false,turn.answer,turn.source === "guide")}</div>)}
      {pending && <>{line(true,pending)}<span>Checking DOT-9…</span></>}
      {error && <div role="alert">{error}</div>}
    </div>
    <div className="os-row">
      <button disabled={!!pending} onClick={() => ask(race ? "What should I check next?" : "How do I run a job?")}>
        {race ? "Next hint" : "How do I run a job?"}
      </button>
      {last ? <button onClick={() => open(last.destination, last.rack)}>
        {last.rack ? "Locate " + last.rack : "Open " + title(last.destination)}
      </button> : <button onClick={() => open(race ? "Logs" : "Manual")}>{race ? "Open event log" : "Open guide"}</button>}
    </div>
    <form className="os-row" onSubmit={e => { e.preventDefault(); void ask(draft); }}>
      <input placeholder="Ask Tanner AI…" aria-label="Ask Tanner AI" autoComplete="off" value={draft}
        maxLength={TANNER_LIMIT} onChange={e => edit(e.target.value)} />
      <button type="submit" disabled={!draft.trim() || !!pending}>Send</button>
    </form>
    <small>{!connected ? "Link down · Local guide" : !thread ? "Connecting…" : !thread.available ? "Local field guide" :
      last?.source === "guide" ? "Field guide reply" : "DeepSeek V4.1 Flash"} · Private · No passwords</small>
  </div>;
}

export function SystemMonitor() {
  const [details, setDetails] = useState(false);
  const { operator, mainframe, building } = useGame(s => s.view)!;
  const c = operator!.cluster!;
  const edge = c.source === "edge";
  const failed = !edge && (c.latency > 1000 || c.paused || c.release === "4.8" || c.release === "4.6");
  const cpu = mainframe!.cpuPercent;
  const samples = c.samples;
  const graph = samples.map((s, i) => [310 * i / Math.max(1,samples.length-1), 98 - s.cpu * .96].join(",")).join(" ");
  const peak = Math.max(64, ...samples.map(s => s.queue));
  return <div className="os-monitor">
    {details ? <div className="os-services os-inset">
      <h3>B03 / Office services · {building.mode}</h3>
      <p>Board posts {building.published} · Queued {building.queued} · Announcements {building.announcements}</p>
      <p>DotNet reads {building.pageReads} · Cache hits {building.cacheHits} · Lift trips {building.trips} · Access grants {building.grants}</p>
      <h3>Independent rack sample · {c.queue} pending jobs</h3>
      <svg viewBox="0 0 320 64" preserveAspectRatio="none" role="img" aria-label="Pending jobs history">
        {samples.map((s,i) => <rect key={s.at} x={i*10} width="8" y={62-60*s.queue/peak} height={2+60*s.queue/peak}/>)}
      </svg>
    </div> : <>
    <div className="os-overview">
      <div className="os-plot">
        <strong>CPU history <span>{cpu}%</span></strong>
        <svg viewBox="0 0 310 100" preserveAspectRatio="none" aria-label="Live CPU history" role="img">
          {samples.length < 2 && <circle cx="4" cy={98-cpu*.96} r="3" fill="#49ff5d"/>}
          <polyline points={graph} stroke="#49ff5d" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke"/>
        </svg>
      </div>
      <dl>
        <div><dt>Source</dt><dd>{edge ? "Cache" : "Origin"}</dd></div>
        <div><dt>Sample</dt><dd>{edge ? "08:58" : clusterClock(c).slice(0,5)}</dd></div>
        <div><dt>Delay</dt><dd>{edge ? 36 : c.latency} ms</dd></div>
        <div><dt>Queued</dt><dd>{edge ? "—" : c.queue}</dd></div>
      </dl>
    </div>
    <div className="os-signal os-inset">
      <Icon name={failed ? "error" : "ok"}/>
      <div><b>{edge ? "All services healthy" : failed ? "Booking service degraded" : "Booking service online"}</b>
        {edge ? "Cached sample from 08:58 UTC" : "Origin · API " + c.release + (c.paused ? " · Intake paused" : "")}
      </div>
    </div>
    </>
    }
    <div className="os-row">{["origin", "edge"].map(source =>
      <button key={source} aria-pressed={c.source === source}
        onClick={() => { setDetails(false); net.b1({ action: "execute", command: "monitor " + source }); }}>
        {source === "origin" ? "Live origin" : "Edge cache"}
      </button>)}<button aria-pressed={details} onClick={() => setDetails(!details)}>{details ? "Monitor" : "Services"}</button></div>
    <small>B03 · {building.mode} · Board queue {building.queued} · Lift trips {building.trips}</small>
  </div>;
}
