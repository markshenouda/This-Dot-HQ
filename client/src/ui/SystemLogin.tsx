import { useState } from "react";
import { useGame } from "../store";

function PowerIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 3v9M7 5.5a8 8 0 1 0 10 0" />
    </svg>
  );
}

export function SystemLogin({ onPower }: { onPower: (activationCode: string) => void }) {
  const phase = useGame((state) => state.bootPhase);
  const progress = useGame((state) => state.bootProgress);
  const loading = phase === "loading";
  const failed = phase === "error";
  const [activationCode, setActivationCode] = useState("");
  const percent = progress.total ? Math.floor(progress.completed / progress.total * 100) : 0;

  return (
    <main className="system-login" aria-labelledby="system-logo">
      <form className="system-window" aria-label="Office startup" onSubmit={(event) => {
        event.preventDefault();
        if (!loading) onPower(activationCode.trim());
      }}>
        <div className="system-titlebar">
          <span className="system-title-icon" aria-hidden="true">▣</span>
          <span>This Dot HQ — System logon</span>
          <span className="system-title-dots" aria-hidden="true">▪ ▪</span>
        </div>
        <div className="system-window-body">
          <div className="system-logo-frame">
            <h1 id="system-logo">
              <img src="/assets/branding/this-dot-hq-sign.svg" width="900" height="300" alt="This Dot HQ" draggable={false} />
            </h1>
          </div>

          {loading ? (
            <div className="system-boot">
              <h2>Starting your workstation…</h2>
              <div className="system-progress-caption">
                <p role="status" aria-live="polite">{progress.label}</p>
                <span aria-hidden="true">{percent}%</span>
              </div>
              <progress className="system-progress" aria-label="Loading office assets" max={progress.total || 1} value={progress.completed} />
              <p className="system-help">Getting everything ready before you create your avatar.</p>
            </div>
          ) : failed ? (
            <div className="system-message" role="alert">
              <h2>Couldn’t start the workstation.</h2>
              <p>Some office files couldn’t load. Check your connection and try again.</p>
            </div>
          ) : (
            <div className="system-message">
              <h2>Your desk is waiting.</h2>
              <p>Power on, make yourself at home, and meet your coworkers.</p>
            </div>
          )}
          {!loading && (
            <label className="system-activation">
              <span>Activation code</span>
              <input
                name="activationCode"
                value={activationCode}
                onChange={(event) => setActivationCode(event.target.value)}
                placeholder="Enter activation code"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={128}
              />
            </label>
          )}
        </div>
        <footer className="system-window-footer">
          <button className="primary-button system-power" type="submit" disabled={loading}>
            <PowerIcon />{loading ? "Starting…" : failed ? "Retry" : "Power"}
          </button>
        </footer>
      </form>
    </main>
  );
}
