import { useEffect, useState } from "react";
import { cases, incidentTime, type IncidentEvent } from "@shared/defense";
import type { Blackout } from "@shared/blackout";
import "./defense.css";

function Timeline({ events }: { events: IncidentEvent[] }) {
  return (
    <ol className="incident-history">
      {[...events].reverse().map((e, i) => (
        <li key={events.length - i}>
          <time>{incidentTime(e.at)}</time> <b>{e.by}</b> · {e.text}
        </li>
      ))}
    </ol>
  );
}

export function Postmortem({ round, onReturn }: { round: Blackout; onReturn: () => void }) {
  const report = round.report!;
  const [count, seek] = useState(report.actions.length);
  const [playing, play] = useState(false);
  useEffect(() => {
    if (!playing) return;
    if (count >= report.actions.length) {
      play(false);
      return;
    }
    const timer = window.setTimeout(() => seek(count + 1), 1100);
    return () => clearTimeout(timer);
  }, [playing, count, report.actions.length]);
  return (
    <section className="bo-results postmortem" aria-label="Operation Blackout results">
      <header>
        <div>
          <small>DOT HQ / INCIDENT REPORT</small>
          <h2>{report.verified ? "Recovery verified" : "Recovery incomplete"}</h2>
        </div>
        <strong>{report.total}/100</strong>
      </header>
      <p>
        <b>{cases[round.scenario!].title}</b> · {report.summary}
      </p>
      {round.objectives && <p>
        {round.objectives.completed}/{round.objectives.total} objectives · {round.scored
          ? <><b>+{round.results[0].coins} coins each</b> ({round.results.map(r => r.name).join(", ")})</>
          : "No coins awarded"}
      </p>}
      <div className="defense-scores">
        {report.metrics.map((m) => (
          <div key={m.name}>
            {m.name}{" "}
            <b>
              {m.points}/{m.max}
            </b>
            <progress max={m.max} value={m.points} />
          </div>
        ))}
      </div>
      <div className="replay">
        <button
          onClick={() => {
            if (count === report.actions.length) seek(1);
            play(!playing);
          }}
        >
          {playing ? "Pause" : "Replay"}
        </button>
        <input
          type="range"
          aria-label="Timeline"
          min={1}
          max={report.actions.length}
          value={count}
          onChange={(e) => {
            play(false);
            seek(Number(e.target.value));
          }}
        />
        <span>
          {count} / {report.actions.length}
        </span>
      </div>
      <Timeline events={report.actions.slice(0, count)} />
      <button onClick={onReturn}>Return to sign-in</button>
    </section>
  );
}
