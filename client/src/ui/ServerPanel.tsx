import { useEffect, useRef, useState, type FormEvent } from "react";
import type { IncidentService } from "@shared/incident";
import {
  formatDrillClock,
  serverDrillObjective,
  serverDrillSteps,
  type ServerDrillState,
} from "@shared/serverDrill";
import { net } from "../game/net";
import { useGame } from "../store";
import "./incidentTerminal.css";

function duration(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function DrillCard({ drill, now }: { drill: ServerDrillState; now: number }) {
  const objective = serverDrillObjective(drill, now);
  const steps = serverDrillSteps(drill, now);
  const fakeHealthy = drill.phase === "active" && now < drill.fakeHealthyUntil;
  return (
    <section className={`drill-console ${drill.phase}${fakeHealthy ? " is-fake-healthy" : ""}`} aria-label="On Call drill status">
      <header className="drill-console-head">
        <span className="drill-console-kicker">ON CALL · B1</span>
        <strong>{drill.phase === "active" ? formatDrillClock(drill.endsAt - now) : drill.phase === "resolved" ? "STABLE" : "FAILED"}</strong>
      </header>
      <h3>{objective.title}</h3>
      <p>{objective.detail}</p>
      <ol className="drill-console-steps">
        {steps.map((step) => (
          <li key={step.key} className={step.done ? "is-done" : ""}>
            <i aria-hidden="true" />
            {step.label}
          </li>
        ))}
      </ol>
      {fakeHealthy && <div className="drill-fake-health">ALL SERVICES HEALTHY · according to DOT-9</div>}
      {drill.aiLine && (
        <div className="drill-ai-line"><span>DOT-9</span>{drill.aiLine}</div>
      )}
      {drill.phase === "resolved" && (
        <div className="drill-console-result">
          <strong>{drill.score} points</strong>
          <span>MVP · {drill.mvpName || drill.resolvedBy}</span>
          <span>{drill.mistakes} {drill.mistakes === 1 ? "mistake" : "mistakes"} · {Math.ceil(drill.durationMs / 1000)}s</span>
        </div>
      )}
      {drill.phase === "failed" && <div className="drill-console-failed">{drill.failedReason}</div>}
      {drill.phase === "active" && <p className="drill-console-hint">Walk the room. Interact with <kbd>E</kbd>; <kbd>V</kbd> toggles first person.</p>}
    </section>
  );
}

function ServiceChip({ service }: { service: IncidentService }) {
  return <span className={`incident-service ${service.status}`} title={`${service.name} · ${service.status}`}>
    <i aria-hidden="true" />{service.name}<strong>{service.status}</strong>
  </span>;
}

export function ServerPanel() {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const close = useGame((state) => state.setWorldPanel);
  const incidentState = view?.maintenance.incident;
  const incident = incidentState?.current;
  const drill = view?.serverDrill;
  const recent = incidentState?.recent ?? [];
  const self = view?.players.find((player) => player.id === selfId);
  const [command, setCommand] = useState("");
  const [now, setNow] = useState(Date.now());
  const screen = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (screen.current) screen.current.scrollTop = screen.current.scrollHeight;
  }, [incident?.terminal.length]);
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

  const send = (value: string) => {
    const commandLine = value.trim();
    if (!commandLine || incident?.phase !== "active") return;
    net.maintenance({ action: "incident-command", command: commandLine });
    setCommand("");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    send(command);
  };
  const start = () => net.maintenance({ action: "new-incident" });

  if (drill && drill.phase !== "idle") {
    return <div className="incident-terminal drill-terminal-only">
      <DrillCard drill={drill} now={now} />
      <div className="drill-console-footer">
        <span>The on-call shell is focused on the live drill. Use the room, not the terminal.</span>
        <button type="button" className="primary-button" onClick={() => close(null)}>Back to the drill</button>
      </div>
    </div>;
  }

  if (!incident) {
    return <div className="incident-empty">
      <span className="incident-empty-icon" aria-hidden="true">⌁</span>
      <h3>On-call terminal</h3>
      <p>Connect to the B1 incident simulator and diagnose the next production fault.</p>
      <button type="button" className="primary-button" onClick={start}>Start an incident</button>
    </div>;
  }

  const elapsed = Math.max(0, Math.floor(((incident.phase === "resolved" ? incident.resolvedAt : now) - incident.startedAt) / 1000));
  return <div className="incident-terminal">
    <header className="incident-header">
      <div className="incident-alert">
        <span className={`incident-severity ${incident.phase}`}>{incident.phase === "active" ? "ACTIVE INCIDENT" : "RESOLVED"}</span>
        <h3>{incident.title}</h3>
        <p>{incident.summary}</p>
      </div>
      <dl className="incident-meta">
        <div><dt>Rack</dt><dd>{incident.rackLabel}</dd></div>
        <div><dt>Elapsed</dt><dd>{duration(elapsed)}</dd></div>
        <div><dt>Commands</dt><dd>{incident.commands}</dd></div>
        <div><dt>Hints</dt><dd>{incident.hints}</dd></div>
      </dl>
    </header>

    <div className="incident-services" aria-label="Service health">
      {incident.services.map((service) => <ServiceChip key={service.id} service={service} />)}
    </div>

    <div className="terminal-window">
      <div className="terminal-titlebar">
        <span><i /> b1-oncall-01 · secure shell</span>
        <span>{self?.name ?? "on-call"}@this-dot</span>
      </div>
      <div className="terminal-screen" ref={screen} role="log" aria-live="polite" aria-label="Incident terminal output">
        {incident.terminal.map((line) => <div className={`terminal-line ${line.kind}`} key={line.seq}>{line.text}</div>)}
        {incident.phase === "active" && <div className="terminal-line system">Investigate, apply a fix, then run healthcheck.</div>}
      </div>
      {incident.phase === "active" ? <form className="terminal-input" onSubmit={submit}>
        <label htmlFor="incident-command">oncall@b1:~$</label>
        <input id="incident-command" ref={input} value={command} onChange={(event) => setCommand(event.target.value)}
          maxLength={120} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          placeholder="Type a command…" aria-label="Terminal command" />
        <button type="submit" disabled={!command.trim()}>Run</button>
      </form> : <div className="incident-resolved">
        <div><strong>Resolved by {incident.resolvedBy}</strong><span>{duration(Math.ceil(incident.durationMs / 1000))} · {incident.commands} commands · {incident.hints} hints</span></div>
        <button type="button" className="primary-button" onClick={start}>Next incident</button>
      </div>}
    </div>

    <div className="terminal-quick" aria-label="Quick commands">
      {incident.services.map((service) => <button type="button" key={service.id} disabled={incident.phase !== "active"}
        onClick={() => send(`logs ${service.id}`)}>logs {service.id}</button>)}
      {(["status", "metrics", "ps", "hint", "healthcheck"] as const).map((quick) => <button type="button" key={quick}
        disabled={incident.phase !== "active"} onClick={() => send(quick)}>{quick}</button>)}
      <button type="button" className="terminal-exit" onClick={() => close(null)}>Leave terminal</button>
    </div>

    {recent.length > 0 && <details className="incident-history">
      <summary>Recently resolved</summary>
      <ul>{recent.map((result) => <li key={result.runId}><span>{result.title}</span><strong>{result.resolvedBy} · {Math.ceil(result.durationMs / 1000)}s</strong></li>)}</ul>
    </details>}
  </div>;
}