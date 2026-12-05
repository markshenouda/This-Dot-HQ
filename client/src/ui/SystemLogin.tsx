import { useState } from "react";
import { useGame } from "../store";
import { useBadgeSway } from "./useBadgeSway";

export function SystemLogin({ onPower }: { onPower: (activationCode: string) => void }) {
  const phase = useGame((state) => state.bootPhase);
  const progress = useGame((state) => state.bootProgress);
  const loading = phase === "loading";
  const failed = phase === "error";
  const [activationCode, setActivationCode] = useState("");
  const sway = useBadgeSway(loading);
  const percent = progress.total ? Math.floor(progress.completed / progress.total * 100) : 0;

  return (
    <main ref={sway.surfaceRef} className="office-entry" aria-labelledby="system-logo">
      <div ref={sway.rigRef} className="system-badge-rig" data-loading={loading || undefined}>
        <div className="system-lanyard" aria-hidden="true">
          <div className="system-strap system-strap-left"><span>THIS DOT HQ</span></div>
          <div className="system-strap system-strap-right"><span>THIS DOT HQ</span></div>
          <div className="system-lanyard-binding" />
          <div className="system-lanyard-ring" />
          <div className="system-lanyard-clasp" />
        </div>
        <form ref={sway.cardRef} className="system-window" aria-label="Office startup" autoComplete="off" data-form-type="other" data-lpignore="true" {...sway.pointerHandlers} onFocusCapture={sway.onFocus} onSubmit={(event) => {
          event.preventDefault();
          if (!loading) onPower(activationCode.trim());
        }}>
          <div className="system-badge-grip" aria-hidden="true" />
          <div className="system-badge-slot" aria-hidden="true" />
          <header className="system-badge-header">
            <h1 id="system-logo">
              <img src="/assets/branding/this-dot-hq-sign.svg" width="900" height="300" alt="This Dot HQ" draggable={false} />
            </h1>
            <p className="system-badge-type">Employee<span>Access pass</span></p>
          </header>
          <div className="system-window-body">
            {loading ? (
              <div className="system-boot">
                <h2>Getting your office ready…</h2>
                <div className="system-progress-caption">
                  <p role="status" aria-live="polite">{progress.label}</p>
                  <span aria-hidden="true">{percent}%</span>
                </div>
                <progress className="system-progress" aria-label="Loading office assets" max={progress.total || 1} value={progress.completed} />
                <p className="system-help">Getting everything ready before you create your avatar.</p>
              </div>
            ) : failed ? (
              <div className="system-message" role="alert">
                <h2>Couldn’t open the office.</h2>
                <p>Some office files couldn’t load. Check your connection and try again.</p>
              </div>
            ) : null}
            {!loading && (
              <label className="system-activation">
                <span>Activation code</span>
                <input
                  type="text"
                  inputMode="text"
                  value={activationCode}
                  onChange={(event) => setActivationCode(event.target.value)}
                  placeholder="Enter your activation code"
                  autoComplete="off"
                  data-form-type="other"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={128}
                />
              </label>
            )}
            <button className="primary-button system-power" type="submit" disabled={loading}>
              {loading ? "Entering…" : failed ? "Retry" : "Enter office"}
              {!loading && <span aria-hidden="true">→</span>}
            </button>
          </div>
          <footer className="system-window-footer">
            <span className="system-barcode" aria-hidden="true" />
            <p><strong>This Dot HQ</strong>Employee access</p>
          </footer>
        </form>
      </div>
    </main>
  );
}
