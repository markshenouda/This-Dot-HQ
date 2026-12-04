import { useEffect, useState } from "react";
import { useGame } from "../store";
import { ClockIcon } from "./icons";

export function LoadingOverlay() {
  const ready = useGame((state) => state.gameReady);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (ready) return;
    const timer = window.setTimeout(() => setSlow(true), 14000);
    return () => window.clearTimeout(timer);
  }, [ready]);

  if (ready) return null;

  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <div className="loading-card">
        <div className="retro-titlebar" aria-hidden="true">This Dot HQ — Connecting</div>
        <div className="loading-clock" aria-hidden="true">
          <ClockIcon size={30} />
          <span />
        </div>
        <span className="eyebrow">THIS DOT HQ</span>
        <h2>Connecting to the office…</h2>
        <p>
          Getting the event ready
        </p>
        <div className="loading-track" aria-hidden="true">
          <span />
        </div>
        <em>Your coworkers are already arguing about the thermostat.</em>
        {slow && (
          <p className="loading-slow">
            Still loading. If this hangs, refresh the page or check that the office server
            is running.
          </p>
        )}
      </div>
    </div>
  );
}
