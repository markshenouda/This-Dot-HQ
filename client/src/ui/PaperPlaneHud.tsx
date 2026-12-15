import { useEffect, useState } from "react";
import { bus } from "../game/bus";
import { useGame } from "../store";
import "./paperPlanes.css";

/** Only appears after the hidden shortcut has armed a paper plane. */
export function PaperPlaneHud() {
  const active = useGame((state) => state.paperPlaneMode);
  const readyAt = useGame((state) => state.paperPlaneReadyAt);
  const notice = useGame((state) => state.paperPlaneNotice);
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const [targetId, setTargetId] = useState("");
  const [now, setNow] = useState(() => performance.now());

  useEffect(() => {
    setNow(performance.now());
    if (!active || readyAt <= performance.now()) return;
    const timer = window.setTimeout(() => setNow(performance.now()), Math.max(0, readyAt - performance.now()) + 20);
    return () => window.clearTimeout(timer);
  }, [active, readyAt]);

  useEffect(() => {
    if (!active) setTargetId("");
  }, [active]);

  if (!active) return null;
  const self = view?.players.find((player) => player.id === selfId);
  const coworkers = view?.players.filter((player) =>
    player.id !== selfId && player.connected && !player.security && player.floor === self?.floor,
  ).sort((a, b) => a.name.localeCompare(b.name)) ?? [];
  const target = coworkers.find((player) => player.id === targetId);
  const ready = now >= readyAt;

  return (
    <section className="paper-plane-strip" aria-label="Paper planes">
      <div className="paper-plane-heading">
        <svg className="paper-plane-icon" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path d="M3 14 29 3 20 29 14 19 3 14Z" fill="currentColor" fillOpacity=".15" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="m14 19 15-16M14 19l-1 7 5-5" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
        <div className="paper-plane-copy">
          <strong>Paper planes <span className="paper-plane-ready" role="status">{ready ? "Ready" : "Folding…"}</span></strong>
          <span>Click a coworker to throw · <kbd>P</kbd> / <kbd>Esc</kbd> to put away</span>
        </div>
        <button type="button" className="paper-plane-exit" aria-label="Put away paper plane"
          onClick={() => bus.emit("plane:control", { action: "exit" })}>×</button>
      </div>
      <details className="paper-plane-targets">
        <summary>Choose coworker</summary>
        <div className="paper-plane-target-row">
          <label>
            <span>Aim at coworker</span>
            <select aria-label="Aim at coworker" value={target?.id ?? ""} onChange={(event) => setTargetId(event.target.value)}>
              <option value="">{coworkers.length ? "Choose someone on this floor" : "No coworkers on this floor"}</option>
              {coworkers.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
            </select>
          </label>
          <button type="button" disabled={!target || !ready}
            onClick={() => target && bus.emit("plane:control", { action: "throw", targetId: target.id })}>
            Throw paper plane
          </button>
        </div>
      </details>
      <p className="paper-plane-notice" role="status" aria-live="polite">{notice}</p>
    </section>
  );
}

/** Brief local feedback also works for coworkers who never armed the shortcut. */
export function PaperPlaneHitFeedback() {
  const hitAt = useGame((state) => state.paperPlaneHitAt);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const remaining = hitAt + 650 - performance.now();
    if (!hitAt || remaining <= 0) { setVisible(false); return; }
    setVisible(true);
    const timer = window.setTimeout(() => setVisible(false), remaining);
    return () => window.clearTimeout(timer);
  }, [hitAt]);

  if (!visible) return null;
  return <div key={hitAt} className="paper-plane-hit" role="status" aria-live="polite">
    <span>Ouch! Paper plane!</span>
  </div>;
}
