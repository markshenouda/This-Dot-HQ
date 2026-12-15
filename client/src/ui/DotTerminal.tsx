import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { clusterClock } from "@shared/blackout";
import { DOT_COMMAND_LIMIT, DOT_COMMANDS, type Stream } from "@shared/dotOS";
import { redactConsoleText } from "@shared/mainframe";
import { bus } from "../game/bus";
import { net } from "../game/net";
import { useGame } from "../store";
import type { Line } from "./TerminalDisplay";
import "./dotTerminal.css";
const Display = lazy(() => import("./TerminalDisplay"));

export interface TerminalSession {
  cwd: string;
  history: string[];
  lines: Line[];
  lastSeq: number;
  draft: string;
  node?: "api-01";
  second?: TerminalSession;
  tab?: number;
}
interface Props {
  active: boolean;
  focused: boolean;
  session: TerminalSession;
  select: (key: number) => void;
}
export function DotTerminal(props: Props) {
  const { session } = props;
  const [selected, change] = useState(session.tab ?? 0);
  const [other] = useState<TerminalSession>(
    () => session.second ?? { cwd: "/var/log", history: [], lines: [], lastSeq: 0, draft: "" },
  );
  useEffect(() => {
    session.second = other;
    session.tab = selected;
  }, [session, selected, other]);
  return (
    <>
      {[session, other].map((s, i) => (
        <Shell key={i} {...props} session={s} tab={i} change={change} active={props.active && i === selected} />
      ))}
    </>
  );
}

function Shell({
  active,
  select,
  session,
  focused,
  tab,
  change,
}: Props & { tab: number; change: (n: number) => void }) {
  const os = useGame((s) => s.view?.dotOS);
  const m = useGame((s) => s.view?.mainframe);
  const c = useGame((s) => s.view?.operator?.cluster);
  const race = useGame((s) => s.view?.blackout.phase === "running" && !s.view.blackout.scenario);
  const [cwd, setCwd] = useState(session.cwd);
  const [command, setCommand] = useState(session.draft);
  const [lines, setLines] = useState(session.lines);
  const [stream, follow] = useState<Stream>();
  const [pager, page] = useState<string[]>();
  const last = useRef(session.lastSeq);
  const logEnd = useRef<string[]>([]);
  const match = useRef<{ value: string; insensitive: boolean } | undefined>(undefined);
  const [node, setNode] = useState(session.node);
  const showRows = (rows: string[]) => {
    const filter = match.current;
    const norm = (text: string) => (filter?.insensitive ? text.toLowerCase() : text);
    const visible = filter ? rows.filter((row) => norm(row).includes(norm(filter.value))) : rows;
    if (visible.length) append({ kind: "output", text: visible.join("\n") });
  };
  const cursor = useRef(session.history.length);
  const draft = useRef("");
  const input = useRef<HTMLInputElement>(null);
  const ready = useGame((s) => s.computerViewReady);
  const prompt = "root@" + (node ?? "dot-9") + ":" + cwd + "#";
  const append = (...rows: Line[]) => setLines((prev) => [...prev, ...rows].slice(-300));
  useEffect(() => {
    Object.assign(session, { node, cwd, draft: command, lines, lastSeq: last.current });
  }, [session, command, lines, cwd, node]);
  useEffect(() => {
    if (active && focused && ready && matchMedia("(pointer: fine)").matches)
      input.current?.focus({ preventScroll: true });
  }, [active, focused, ready, os?.phase]);
  useEffect(
    () =>
      bus.on("dot-os:reply", (reply) => {
        if ((reply.tab ?? 0) !== tab) return;
        const next: Line[] = [];
        if (reply.input) next.push({ kind: "input", text: prompt + " " + reply.input });
        let text = reply.text;
        if (!reply.error && reply.input.startsWith("less ")) {
          const rows = text.split("\n");
          text = rows.splice(0, 10).join("\n");
          if (rows.length) page(rows);
        }
        if (text) next.push({ kind: reply.error ? "error" : "output", text });
        if (reply.stream) {
          logEnd.current = net.latest?.operator?.cluster?.logs ?? [];
          match.current = reply.match;
          follow(reply.stream);
        }
        append(...next);
        setCwd(reply.cwd);
      }),
    [tab, prompt],
  );

  useEffect(() => {
    if (!os || !active) return;
    if (!last.current)
      append({
        kind: "event",
        text:
          "DOT/OS 1.0 · " +
          (race ? "Private" : "Shared") +
          " OPS partition\nType help for commands. Tab completes paths.",
      });
    if (stream === "system") {
      const rows = os.events
        .filter((e) => e.seq > last.current)
        .map((e) => (c ? clusterClock(c, e.at) : new Date(e.at).toISOString().slice(11, 19)) + "  " + e.text);
      showRows(rows);
    }
    last.current = os.events.at(-1)?.seq ?? 0;
    if (!c || !m) return;
    if (stream === "bookings") {
      const prior = logEnd.current;
      const suffix = c.logs.slice(c.logs.lastIndexOf(prior[prior.length - 1]) + 1);
      showRows(suffix);
      logEnd.current = c.logs;
    }
    if (stream === "top") {
      const text =
        "CPU " +
        m.cpuPercent +
        "%   RAM " +
        m.usedMiB +
        " MiB   Queue " +
        c.queue +
        "\n" +
        os.processes +
        " tasks · " +
        os.jobs.length +
        " jobs · " +
        c.replicas +
        " replicas";
      setLines((prev) => {
        const table = prev.at(-1)?.text.split("\nPID")[1];
        const next = text + (table ? "\nPID" + table : "");
        if (prev.at(-1)?.text === next) return prev;
        return [...prev.slice(0, -1), { kind: "output", text: next }];
      });
    }
  }, [active, os, c, m, stream]);

  function run(value: string) {
    const line = value.trim();
    if (!line || stream || pager) return;
    setCommand("");
    if (/^=([1-9]|1[0-2])$/.test(line)) {
      select(Number(line.slice(1)));
      return;
    }
    if (line.startsWith("connect ")) {
      const host = line.slice(8).trim();
      append({ kind: "input", text: prompt + " " + line });
      if (host === "api-01" || host === "dot-9") {
        setNode(host === "api-01" ? host : undefined);
        setCwd("/work");
        append({ kind: "event", text: "Connected to " + host + " · shared booking logs · local WORK volume" });
      } else append({ kind: "error", text: "Hosts: dot-9, api-01" });
    } else if (line === "clear") setLines([]);
    else if (line === "history")
      append({ kind: "output", text: session.history.map((s, i) => i + 1 + "  " + s).join("\n") });
    else if (net.connected) net.dotOS({ line, cwd, tab, node });
    else {
      append({ kind: "error", text: "Disconnected. Retry after reconnecting." });
      return;
    }
    session.history = [...session.history, redactConsoleText(line)].slice(-100);
    cursor.current = session.history.length;
    draft.current = "";
    input.current?.focus();
  }
  function stop() {
    append({ kind: "input", text: stream || pager ? "^C" : prompt + " " + command + "^C" });
    follow(undefined);
    page(undefined);
    setCommand("");
    input.current?.focus();
  }
  function more() {
    if (!pager) return;
    append({ kind: "output", text: pager.slice(0, 10).join("\n") });
    page(pager.length > 10 ? pager.slice(10) : undefined);
  }
  async function complete() {
    const word = command.split(/\s+/).at(-1) ?? "";
    let candidates: string[] = [...DOT_COMMANDS, "history"];
    if (command.startsWith("connect ")) candidates = ["dot-9", "api-01"];
    else if (/^systemctl\s+\S*$/.test(command)) candidates = ["status", "list-units", "start", "stop", "restart"];
    else if (/^systemctl\s+status\s+\S*$/.test(command))
      candidates = ["zeus", "booking-api", "spooler", "archive", "catalog"];
    else if (/^systemctl\s+(?:start|stop|restart)\s+\S*$/.test(command))
      candidates = ["spooler", "archive", "catalog"];
    else if (command.includes(" ") && !/\|\s*\w*$/.test(command)) {
      const prefix = word.slice(0, word.lastIndexOf("/") + 1);
      const path = prefix.startsWith("/") ? prefix : cwd + "/" + prefix;
      try {
        const response = await fetch("/api/b1/files", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            selfId: net.selfId,
            node,
            runId: net.latest?.blackout.runId,
            path: path.replace(/\/$/, "") || "/",
          }),
        });
        if (!response.ok || input.current?.value !== command) return;
        const entries = (await response.json()).entries as { path: string; folder: boolean }[];
        candidates = (entries ?? []).map((e) => prefix + e.path.split("/").pop() + (e.folder ? "/" : ""));
      } catch {
        return;
      }
    }
    const matches = candidates.filter((cmd) => cmd.startsWith(word));
    if (matches.length === 1)
      setCommand(
        command.slice(0, command.length - word.length) + matches[0] + (matches[0].endsWith("/") ? "" : " "),
      );
    else if (matches.length) append({ kind: "output", text: matches.join("  ") });
  }
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    const k = e.key;
    if (e.ctrlKey && k === "c" && !window.getSelection()?.toString()) {
      e.preventDefault();
      stop();
    } else if ((stream || pager) && k === "q") {
      e.preventDefault();
      stop();
    } else if (pager && (k === " " || k === "Enter")) {
      e.preventDefault();
      more();
    } else if (k === "ArrowUp" || k === "ArrowDown") {
      e.preventDefault();
      const end = session.history.length;
      if (cursor.current === end) draft.current = command;
      cursor.current = Math.max(0, Math.min(end, cursor.current + (k === "ArrowUp" ? -1 : 1)));
      setCommand(session.history[cursor.current] ?? draft.current);
    } else if (k === "Tab" && !e.shiftKey && command) {
      e.preventDefault();
      void complete();
    } else if (e.ctrlKey && k === "l") {
      e.preventDefault();
      setLines([]);
    } else if (e.ctrlKey && k === "u") {
      e.preventDefault();
      setCommand("");
    }
  }
  if (!active) return null;
  if (!os || !m) return <p className="machine-wait">Connecting to OPS…</p>;
  return (
    <section className="dot-os" aria-label="DOT/OS operator console">
      <header className="dot-title">
        {["01  shell", "02  logs"].map((name, i) => (
          <button key={i} type="button" aria-pressed={tab === i} onClick={() => change(i)}>
            {name}
          </button>
        ))}
        <span>{m.cpuPercent}% CPU</span>
        <b>{os.phase.toUpperCase()}</b>
      </header>
      <Suspense fallback={<div>Connecting to DOT-9…</div>}>
        <Display lines={lines} focus={() => input.current?.focus()} />
      </Suspense>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(command);
        }}
      >
        <label htmlFor="dot-line" title={cwd}>
          {stream ? "● LIVE" : pager ? "--More--" : prompt}
        </label>
        <input
          id="dot-line"
          aria-label="DOT/OS command"
          ref={input}
          value={command}
          readOnly={!!stream || !!pager}
          onKeyDown={onKey}
          onChange={(e) => setCommand(e.target.value)}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={DOT_COMMAND_LIMIT}
        />
        {pager && (
          <button type="button" onClick={more}>
            More
          </button>
        )}
        {stream || pager ? (
          <button type="button" onClick={stop}>
            Ctrl+C
          </button>
        ) : (
          <button disabled={!command.trim()}>↵</button>
        )}
      </form>
      <div className="dot-actions">
        {os.phase === "halted" ? (
          <button onClick={() => run("boot")}>Boot OPS</button>
        ) : (
          <>
            {["help", "ps", "ls", "top"].map((line) => (
              <button key={line} onClick={() => run(line)}>
                {line}
              </button>
            ))}
            <button onClick={() => run("tail -f /log/bookings")}>Live log</button>
          </>
        )}
      </div>
    </section>
  );
}
