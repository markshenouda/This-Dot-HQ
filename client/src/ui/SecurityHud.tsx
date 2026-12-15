import { useEffect, useRef, useState } from "react";
import { countdown, TRAINING, type SecurityVisit } from "@shared/security";
import { net } from "../game/net";
import { useGame } from "../store";
import { Joystick } from "./Joystick";
import { CloseIcon } from "./icons";
import "./security.css";

function ReleaseTimer({ visit }: { visit: SecurityVisit }) {
  const [now, setNow] = useState(() => net.serverNow());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(net.serverNow()), 200);
    return () => window.clearInterval(timer);
  }, []);
  return <time role="timer" aria-label="Until release">{countdown(visit.endsAt - Math.max(now, visit.arrivesAt))}</time>;
}

export function TrainingTerminal({ visit, name, close }: { visit: SecurityVisit; name: string; close: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  const [miss, setMiss] = useState<number | null>(null);
  const question = TRAINING[visit.completed];
  useEffect(() => {
    title.current?.focus();
    setMiss(null);
  }, [visit.completed]);

  return <div className="conduct-terminal">
    <header>
      <span>DOT/OS &nbsp; / &nbsp; Personnel</span>
      <ReleaseTimer visit={visit} />
      <button aria-label="Leave computer" onClick={close}><CloseIcon size={17} /></button>
    </header>
    <section>
      <div className="conduct-progress">{TRAINING.map((q, i) =>
        <span key={q.question} data-passed={i < visit.completed} />)}</div>
      <small id="world-panel-title">Mandatory Workplace Conduct Training</small>
      <h2 ref={title} tabIndex={-1}>{question?.question ?? "Cleared for office life."}</h2>
      {question ? <>
        {question.options.map((option, i) => <button key={option} className="conduct-option" data-miss={miss === i}
          onClick={() => {
            if (i !== question.correct) setMiss(i);
            else net.answerTraining(visit.startedAt, visit.completed, i);
          }}>
          <b aria-hidden="true">{"ABC"[i]}</b> {option}
        </button>)}
        <p role="status">{miss !== null ? question.hint + " Try again." :
          `Question ${visit.completed + 1} of ${TRAINING.length} · Your progress is saved.`}</p>
      </> : <>
        <div className="conduct-certificate">
          <small>Certificate of completion</small><strong>{name}</strong>
          <span>All {TRAINING.length} questions passed · This Dot HQ</span>
        </div>
        <p role="status">Training complete. Your paper pilot’s license is still under review. The elevator will open when the timer runs out.</p>
        <button className="conduct-option" onClick={close}>Return to the security room</button>
      </>}
    </section>
  </div>;
}

export function SecurityHud({ visit }: { visit: SecurityVisit }) {
  const panel = useGame(state => state.worldPanel);
  const setPanel = useGame(state => state.setWorldPanel);
  const done = visit.completed === TRAINING.length;
  const introduced = useRef(false);
  useEffect(() => {
    if (panel === "conduct") introduced.current = true;
    if (visit.escort || panel || visit.completed || introduced.current) return;
    const timer = window.setTimeout(() => setPanel("conduct"), Math.max(0, visit.arrivesAt + 5500 - net.serverNow()));
    return () => window.clearTimeout(timer);
  }, [visit.escort, visit.arrivesAt, visit.completed, panel, setPanel]);
  useEffect(() => {
    if (visit.escort || panel) return;
    const key = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "e" && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey)
        setPanel("conduct");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [panel, visit.escort, setPanel]);

  if (panel === "conduct") return null;
  return <>
    <section className="security-clock" aria-label={visit.escort ? "Security escort" : "Security room"}>
      <span>{visit.escort ? "Security escort" : "Security room"}</span>
      <ReleaseTimer visit={visit} />
      <small>{!net.connected ? "Reconnecting…" : visit.escort ? "Timeout starts on arrival" : "Until release"}</small>
    </section>
    {!visit.escort && <>
      <Joystick />
      {!panel && <button className="conduct-launch" onClick={() => setPanel("conduct")}>
        <kbd>E</kbd><span><small>{done ? "Training complete" : "Mandatory training"}</small>
          {done ? "View certificate" : visit.completed ? "Resume training" : "Use training computer"}</span>
      </button>}
    </>}
  </>;
}
