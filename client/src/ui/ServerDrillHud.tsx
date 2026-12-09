import { useEffect, useState } from "react";
import { BASEMENT_FLOOR, floorLabel } from "@shared/constants";
import {
  formatDrillClock,
  serverDrillObjective,
  serverDrillSteps,
} from "@shared/serverDrill";
import { net } from "../game/net";
import { useGame } from "../store";
import "./serverDrill.css";

export function ServerDrillHud() {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const firstPerson = useGame((state) => state.firstPerson);
  const setFirstPerson = useGame((state) => state.setFirstPerson);
  const touch = useGame((state) => state.touchMode);
  const modalOpen = useGame((state) => Boolean(
    state.worldPanel || state.elevatorOpen || state.scoreboard || state.rosterOpen || state.emoteWheel || state.paperPlaneMode,
  ));
  const [now, setNow] = useState(() => net.serverNow());
  const drill = view?.serverDrill;
  const self = view?.players.find((player) => player.id === selfId);

  useEffect(() => {
    if (!drill || (drill.phase !== "active" && !drill.resolvedAt)) return;
    setNow(net.serverNow());
    const timer = window.setInterval(() => setNow(net.serverNow()), 250);
    return () => window.clearInterval(timer);
  }, [drill?.runId, drill?.phase, drill?.resolvedAt]);

  if (!drill || drill.phase === "idle") {
    if (modalOpen || self?.floor !== BASEMENT_FLOOR) return null;
    return <div className="drill-fp-pill">
      <button type="button" onClick={() => setFirstPerson(!firstPerson)}>
        {firstPerson ? "Exit first person · V" : "Enter first person · V"}
      </button>
    </div>;
  }
  if (modalOpen) return null;
  const onB1 = self?.floor === BASEMENT_FLOOR;
  const objective = serverDrillObjective(drill, now);
  const steps = serverDrillSteps(drill, now);
  const active = drill.phase === "active";
  const resultVisible = !active && drill.resolvedAt > 0 && now - drill.resolvedAt < 20_000;
  if (!active && !resultVisible) return null;

  return <div className={`drill-hud${active ? " is-active" : " is-result"}${onB1 ? "" : " is-away"}${firstPerson && onB1 && active ? " is-first-person" : ""}`}>
    {firstPerson && onB1 && active && <div className="drill-crosshair" aria-hidden="true" />}
    <section className="drill-card" aria-label="On Call incident">
      <header className="drill-card-head">
        <span className="drill-kicker"><i aria-hidden="true" /> ON CALL · {onB1 ? "B1" : floorLabel(self?.floor ?? 0)}</span>
        {active
          ? <strong className="drill-clock">{formatDrillClock(drill.endsAt - now)}</strong>
          : <strong className="drill-clock is-done">{drill.phase === "resolved" ? "STABLE" : "FAILED"}</strong>}
      </header>
      <h2>{active ? objective.title : drill.phase === "resolved" ? "B1 stable" : "Containment failed"}</h2>
      <p>{active ? objective.detail : drill.phase === "resolved"
        ? `${drill.resolvedBy} restarted B1 in ${formatDrillClock(drill.durationMs)}.`
        : drill.failedReason}</p>
      {active && onB1 && (
        <ol className="drill-mini-steps" aria-label="Drill checklist">
          {steps.map((step) => <li key={step.key} className={step.done ? "is-done" : ""}>{step.label}</li>)}
        </ol>
      )}
      {!active && (
        <div className="drill-result-row">
          <span><b>{drill.score}</b> points</span>
          <span>MVP <b>{drill.mvpName || "the room"}</b></span>
          <span><b>{drill.mistakes}</b> {drill.mistakes === 1 ? "mistake" : "mistakes"}</span>
        </div>
      )}
      {drill.aiLine && <div className="drill-card-ai"><span>DOT-9</span>{drill.aiLine}</div>}
      {active && onB1 && (
        <div className="drill-card-actions">
          <button type="button" className="drill-view-toggle" onClick={() => setFirstPerson(!firstPerson)}>
            {touch ? (firstPerson ? "Leave first person" : "First-person view") : `${firstPerson ? "Leave" : "Enter"} first person · V`}
          </button>
          {!firstPerson && !touch && <span className="drill-view-hint">Drag to look. <kbd>E</kbd> interact. <kbd>V</kbd> view.</span>}
        </div>
      )}
      {active && !onB1 && <p className="drill-away-hint">Take the elevator to B1 to join the repair.</p>}
    </section>
  </div>;
}
