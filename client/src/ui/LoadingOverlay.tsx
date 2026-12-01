import { useEffect, useState } from "react";
import { useGame } from "../store";
import { ClockIcon } from "./icons";

export function LoadingOverlay() {
  const ready = useGame((state) => state.gameReady);
  const roomId = useGame((state) => state.roomId);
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
        <div className="loading-clock" aria-hidden="true">
          <ClockIcon size={30} />
          <span />
        </div>
        <span className="eyebrow">SCRANTON BRANCH · DAY ONE</span>
        <h2>Clocking in…</h2>
        <p>
          Office <strong>{roomId?.slice(0, 6) ?? "-----"}</strong> · straightening the tie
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
