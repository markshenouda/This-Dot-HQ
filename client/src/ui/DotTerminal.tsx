import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { DOT_COMMAND_LIMIT, DOT_COMMANDS } from "@shared/dotOS";
import { redactConsoleText } from "@shared/mainframe";
import { bus } from "../game/bus";
import { net } from "../game/net";
import { useGame } from "../store";
import "./dotTerminal.css";

type Line = { kind: "input" | "output" | "event" | "error"; text: string };
export interface TerminalSession {
  cwd: string;
  history: string[];
  lines: Line[];
  lastSeq: number;
  draft: string;
}
const quick = [
  ["Help", "help"], ["Guide", "cat /sys/guide"], ["Processes", "ps"],
  ["Files", "ls"], ["Jobs", "jobs"], ["Run report", "submit report"],
] as const;

export function DotTerminal({ active, select, session, focused }: {
  session: TerminalSession;
  focused: boolean;
  active: boolean;
  select: (key: number) => void;
}) {
  const os = useGame((s) => s.view?.dotOS);
  const hardware = useGame((s) => s.view?.mainframe);
  const race = useGame((s) => s.view?.blackout.phase === "running");
  const [cwd, setCwd] = useState(session.cwd);
  const [command, setCommand] = useState(session.draft);
  const [lines, setLines] = useState<Line[]>(session.lines);
  const lastSeq = useRef(session.lastSeq);
  const history = useRef(session.history);
  const cursor = useRef(session.history.length);
  const draft = useRef("");
  const input = useRef<HTMLInputElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const cameraReady = useGame((s) => s.computerViewReady);
  const ready = Boolean(focused && active && os && hardware && cameraReady);
  useEffect(() => {
    Object.assign(session, { cwd, draft: command, lines, history: history.current, lastSeq: lastSeq.current });
  }, [session, command, lines, cwd]);

  useEffect(() => {
    if (!ready) return;
    if (matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
  }, [ready]);

  useEffect(() => bus.on("dot-os:reply", (reply) => {
    const next: Line[] = [];
    if (reply.input) next.push({ kind: "input", text: cwd + " ===> " + reply.input });
    if (reply.text) next.push({ kind: reply.error ? "error" : "output", text: reply.text });
    setLines((prev) => [...prev, ...next].slice(-100));
    setCwd(reply.cwd);
    stick.current = true;
  }), [cwd]);

  useEffect(() => {
    if (!os || !active) return;
    const fresh = os.events.filter((event) => event.seq > lastSeq.current);
    if (!fresh.length) return;
    const next: Line[] = fresh.map((e) => ({
      kind: "event", text: new Date(e.at).toISOString().slice(11, 19) + "  " + e.text,
    }));
    if (lastSeq.current === 0) next.push({ kind: "output", text: (race ? "Private" : "Shared") + " OPS partition. Type help or read /sys/guide." });
    lastSeq.current = fresh[fresh.length - 1].seq;
    setLines((prev) => [...prev, ...next].slice(-100));
  }, [active, os, race]);

  useEffect(() => {
    if (active && screen.current && stick.current) screen.current.scrollTop = screen.current.scrollHeight;
  }, [lines, active]);

  function run(value: string) {
    const line = value.trim();
    if (!line) return;
    if (/^=([1-9]|1[0-2])$/.test(line)) {
      select(Number(line.slice(1)));
      setCommand("");
      return;
    }
    stick.current = true;
    if (line.toLowerCase() === "clear") setLines([]);
    else if (net.connected) net.dotOS({ line, cwd });
    else {
      setLines((prev) => [...prev.slice(-99), { kind: "error", text: "Disconnected. Retry after reconnecting." }]);
      return;
    }
    history.current = [...history.current, redactConsoleText(line)].slice(-50);
    cursor.current = history.current.length;
    draft.current = "";
    setCommand("");
    if (matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const end = history.current.length;
      if (cursor.current === end) draft.current = command;
      cursor.current = Math.max(0, Math.min(end, cursor.current + (event.key === "ArrowUp" ? -1 : 1)));
      setCommand(history.current[cursor.current] ?? draft.current);
    } else if (event.key === "Tab" && !event.shiftKey && command && !command.includes(" ")) {
      const matches = DOT_COMMANDS.filter((cmd) => cmd.startsWith(command.toLowerCase()));
      if (!matches.length) return;
      event.preventDefault();
      if (matches.length === 1) setCommand(matches[0] + " ");
      else setLines((prev) => [...prev.slice(-99), { kind: "output", text: matches.join("  ") }]);
    } else if (event.ctrlKey && event.key.toLowerCase() === "l") {
      event.preventDefault();
      setLines([]);
    }
  }

  if (!active) return null;
  if (!os || !hardware) return <p className="machine-wait" role="status">Connecting to OPS…</p>;
  const online = os.phase === "online";
  const halted = os.phase === "halted";
  const phase = os.phase.toUpperCase();
  return <section className="dot-os" aria-label="DOT/OS operator console">
    <header className="dot-title">
      <strong>DOT/OS {os.release}</strong>
      <span>{race ? "PRIVATE" : "SHARED"} / OPS · CPU {hardware.cpuPercent}% · {os.processes} TASKS</span>
      <b className={online ? "is-online" : ""}>{phase}</b>
    </header>
    <div className="dot-display">
      <div className="dot-scroll" ref={screen} role="log" aria-label="DOT/OS output" aria-live="polite"
        onScroll={(event) => {
          const el = event.currentTarget;
          stick.current = el.scrollHeight - el.clientHeight - el.scrollTop < 30;
        }}>
        {lines.map((line, i) => <div key={i} className={`dot-${line.kind}`}>{line.text}</div>)}
      </div>
    </div>
    <form onSubmit={(e) => { e.preventDefault(); run(command); }}>
      <label htmlFor="dot-line" title={cwd}>{online ? cwd : "IPL"} ===&gt;</label>
      <input id="dot-line" aria-label="DOT/OS command" ref={input} value={command} onKeyDown={onKey}
        onChange={(e) => setCommand(e.target.value)} autoComplete="off" autoCorrect="off" autoCapitalize="off"
        spellCheck={false} maxLength={DOT_COMMAND_LIMIT} placeholder={halted ? "boot" : "Command or =panel number"} />
      <button disabled={!command.trim()} type="submit">Run ↵</button>
    </form>
    <div className="dot-actions" role="group" aria-label="Operator shortcuts">
      {halted && <button type="button" onClick={() => run("boot")}>Boot OPS</button>}
      {online ? quick.map(([label, line]) => <button key={line} type="button" aria-label={"Terminal " + label} onClick={() => run(line)}>{label}</button>)
        : ["status", "building", "logs", "hardware"].map((line) => <button key={line} type="button" onClick={() => run(line)}>{line}</button>)}
    </div>
  </section>;
}
