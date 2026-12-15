import { useEffect, useRef, useState } from "react";
import { elapsed } from "@shared/blackout";
import type { OperatorDesk } from "@shared/serverLayout";
import { BlackoutReport } from "./BlackoutHud";
import { useGame } from "../store";
import { bus } from "../game/bus";
import { net } from "../game/net";
import "./blackout.css";
import { Desktop95 } from "./Desktop95";
import "./desktop95.css";

function Login({ desk }: { desk: OperatorDesk }) {
  const [error, setError] = useState("");
  const ready = useGame((s) => s.computerViewReady);
  const password = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ready && matchMedia("(pointer: fine)").matches) password.current?.focus();
  }, [ready]);
  useEffect(() => bus.on("b1:access", (r) => {
    if (r.target === "root" && !r.ok) setError(r.error ?? "Access denied");
  }), []);
  return (
    <form className="b1-login" onSubmit={(e) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      net.b1({ action: "login", user: String(data.get("user")), password: String(data.get("password")) });
      password.current!.value = "";
    }}>
      <div className="logon-mark" aria-hidden="true">DOT/OS <i>95</i></div>
      <h3>Operator sign-in</h3>
      <p>{desk.address} · DOT-9 mainframe · Operations</p>
      <label>User ID <input name="user" defaultValue="root" autoCapitalize="off" spellCheck={false} required /></label>
      <label>Root password <input ref={password} type="password" name="password" autoComplete="off" required maxLength={64} /></label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" aria-label="Sign in">Sign in</button>
    </form>
  );
}

export function ServerPanel({ close }: { close: () => void }) {
  const { blackout: b, operator, mainframe, dotOS } = useGame(s => s.view)!;
  const desk = useGame(s => s.operatorDesk)!;
  const report = useGame(s => s.blackoutReport);
  const showReport = b.phase === "results" && report === b.runId;
  const active = !showReport && operator?.authenticated && operator.time === null && operator.cluster && mainframe && dotOS;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "F3" || (e.key === "Escape" && e.target instanceof HTMLInputElement && e.target.type === "search")) {
        e.preventDefault();
        close();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  if (active) return <Desktop95 key={b.phase + b.runId + desk.address} address={desk.address} close={close} />;
  return (
    <div className="bo-console os-logon">
      <header className="bo-strip">
        <h2 id="world-panel-title">DOT-9 console</h2>
        <strong>{desk.address} / {b.phase === "running" && !b.scenario ? "PRIVATE" : "SHARED"}</strong>
        <button type="button" aria-label="Close panel" onClick={close}>Exit</button>
      </header>
      {showReport ? (
        <BlackoutReport b={b} onReturn={() => useGame.setState({ blackoutReport: null })} />
      ) : b.phase === "briefing" ? (
        <div className="b1-login">
          <small>DOT-9 / STANDBY</small>
          <h3>Operator station ready</h3>
          <p>Sign-in will open when the host starts the clock.</p>
        </div>
      ) : !operator?.authenticated ? (
        <>
          <Login desk={desk} />
          {b.phase === "results" && <button type="button" onClick={() => useGame.setState({blackoutReport:b.runId})}>Last recovery report</button>}
        </>
      ) : operator.time !== null ? (
        <div className="b1-login">
          <small>RECOVERY VERIFIED</small>
          <h3>{elapsed(operator.time)}</h3>
          <p>Your time is locked. Results will appear when the round ends.</p>
        </div>
      ) : <p className="machine-wait">Synchronizing DOT-9…</p>}
    </div>
  );
}
