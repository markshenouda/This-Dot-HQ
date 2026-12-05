import { useEffect, useRef } from "react";
import { CUP_CATCH } from "@shared/cupCatch";
import { DESK_GOLF, SOLO_GAMES, type SoloGameId, type StationGameId } from "@shared/soloGames";
import { SWAG_CATALOG, SWAG_SPRINT, type SwagRound } from "@shared/swagSprint";
import { bus } from "../../game/bus";
import { useGame } from "../../store";
import "./soloGames.css";

function GolfHud({ touch }: { touch: boolean }) {
  const round = useGame((state) => state.golfRound);
  const exit = useGame((state) => state.setWorldPanel);
  const hud = useRef<HTMLElement>(null);
  useEffect(() => hud.current?.focus({ preventScroll: true }), []);

  const summary = round?.outcome && round.hole === DESK_GOLF.holes.length - 1;
  return (
    <section className="hud basketball-hud golf-hud" aria-labelledby="golf-title" ref={hud} tabIndex={-1}>
      <div className="basketball-top">
        <div className="basketball-score">
          <h2 id="golf-title">Desk Golf</h2>
          <output aria-label="Current hole">{(round?.hole ?? 0) + 1}<span> / {DESK_GOLF.holes.length}</span></output>
          <span className="golf-strokes" role="status">{round?.strokes ?? 0} strokes</span>
        </div>
        <button type="button" className="basketball-exit" onClick={() => exit(null)}>
          Exit {!touch && <kbd className="basketball-key" aria-hidden="true">Esc</kbd>}
        </button>
      </div>
      <div className="basketball-actions">
        {round?.outcome ? <>
          <span className="basketball-feedback" role="status" data-made={round.outcome === "sunk"}>
            {summary ? `${round.sunk} / ${DESK_GOLF.holes.length} holes · ${round.totalStrokes} strokes` :
              round.outcome === "sunk" ? "Sunk!" : "Stroke limit reached"}
          </span>
          <button type="button" className="basketball-shoot" onClick={() => bus.emit("golf", { action: "advance" })}>
            {summary ? "Play again" : "Next hole"}
          </button>
        </> : <>
          <div className="golf-controls">
            <label>Power <input type="range" min={8} max={100} value={round?.power ?? 54}
              disabled={!round || round.rolling}
              onChange={(event) => bus.emit("golf", { action: "power", value: event.target.valueAsNumber })} /></label>
            <button type="button" className="basketball-shoot" disabled={!round || round.rolling}
              onClick={() => bus.emit("golf", { action: "putt" })}>
              Putt {!touch && <kbd className="basketball-key" aria-hidden="true">Space</kbd>}
            </button>
          </div>
          <small>{touch ? "Drag to aim" : "Drag or use ← → to aim"}</small>
        </>}
      </div>
    </section>
  );
}

const DRIVE = [
  { key: "arrowup", label: "Drive forward", icon: "↑" },
  { key: "arrowleft", label: "Drive left", icon: "←" },
  { key: "arrowdown", label: "Reverse", icon: "↓" },
  { key: "arrowright", label: "Drive right", icon: "→" },
] as const;
const CUP_DIRECTIONS = [
  { key: "arrowleft", label: "Move cup left", icon: "←" },
  { key: "arrowright", label: "Move cup right", icon: "→" },
] as const;
const RC_DRIVE = [
  { key: "arrowup", label: "Accelerate", icon: "↑" },
  { key: "arrowleft", label: "Steer left", icon: "←" },
  { key: "arrowdown", label: "Brake and reverse", icon: "↓" },
  { key: "arrowright", label: "Steer right", icon: "→" },
] as const;

function SwagTicket({ round, touch }: { round: SwagRound; touch: boolean }) {
  if (round.result) {
    const result = round.result;
    return (
      <section className="swag-results" aria-label="Shipping results">
        <span className="swag-eyebrow">SHIFT COMPLETE</span>
        <h3>Ten orders. Signed, sealed, shipped.</h3>
        <div className="swag-result-headline"><strong>{result.accuracy}% accuracy</strong><span>{round.elapsed} total time</span></div>
        <dl>
          <div><dt>Correct items</dt><dd>{result.correct} / {result.required}</dd></div>
          <div><dt>Missing items</dt><dd>{result.missed}</dd></div>
          <div><dt>Extra items</dt><dd>{result.extra}</dd></div>
          <div><dt>Perfect orders</dt><dd>{result.perfectOrders} / {round.totalOrders}</dd></div>
          <div><dt>Item points</dt><dd>{result.itemPoints}</dd></div>
          <div><dt>Speed bonus</dt><dd>+{result.speedBonus}</dd></div>
        </dl>
        <p>100 points per correct item · −50 per extra.<br />Faster runs earn a larger bonus, scaled by accuracy.</p>
      </section>
    );
  }
  return (
    <aside className="swag-ticket" aria-label="Current order">
      <span className="swag-eyebrow">ORDER {round.order} / {round.totalOrders}</span>
      <h3>Ship to {round.recipient}</h3>
      <ul aria-label="Requested items">
        {round.items.map(({ id, quantity }) => (
          <li key={id}><span className="swag-ticket-dot" style={{ background: SWAG_CATALOG[id].color }} />
            <span>{SWAG_CATALOG[id].name}</span><strong>×{quantity}</strong></li>
        ))}
      </ul>
      <span className="swag-desk-count" role="status">On desk: {round.packedCount} / {SWAG_SPRINT.capacity}</span>
      {!touch && <small>1–6 pick · Backspace return</small>}
    </aside>
  );
}

function ActivityHud({ id, touch }: { id: StationGameId; touch: boolean }) {
  const round = useGame((state) => state.stationRound);
  const exit = useGame((state) => state.setWorldPanel);
  const hud = useRef<HTMLElement>(null);
  useEffect(() => hud.current?.focus({ preventScroll: true }), []);
  if (!round) return null;

  const drive = (key: string, down: boolean) => bus.emit("activity", { action: "drive", key, down });
  const reticle = id === "card-match" || id === "find-bug" || id === "patch-panel";
  const catchControls = id === "cup-catch" && !round.finished;
  const rcRace = id === "rc-race";
  const directions = catchControls ? CUP_DIRECTIONS : rcRace ? RC_DRIVE : DRIVE;
  const lives = round.lives;
  const choose = (key: string) => { drive(key, true); drive(key, false); };
  return (
    <section className="hud basketball-hud activity-hud" data-activity={id} aria-labelledby="activity-title" ref={hud} tabIndex={-1}>
      <div className="basketball-top">
        <div className="basketball-score">
          <h2 id="activity-title">{SOLO_GAMES[id].title}</h2>
          <output aria-label="Score">{round.score}</output>
          {!round.finished && round.progress && <span className="golf-strokes">{round.progress}</span>}
          {lives !== undefined && (
            <div className="activity-hearts" role="img" aria-label={`${lives} of ${CUP_CATCH.hearts} hearts remaining`}>
              {Array.from({ length: CUP_CATCH.hearts }, (_, index) => (
                <span key={index} aria-hidden="true" className={index < lives ? undefined : "is-empty"}>
                  {index < lives ? "♥" : "♡"}
                </span>
              ))}
            </div>
          )}
        </div>
        <button type="button" className="basketball-exit" onClick={() => exit(null)}>
          Exit {!touch && <kbd className="basketball-key" aria-hidden="true">Esc</kbd>}
        </button>
      </div>
      {reticle && !round.finished && <span className="basketball-reticle" aria-hidden="true" />}
      {round.swag && <SwagTicket round={round.swag} touch={touch} />}
      {round.countdown && <div className="activity-countdown" aria-live="assertive">{round.countdown}</div>}
      <div className="basketball-actions">
        {!round.finished && round.inspection && <div className="maintenance-game-controls" role="group" aria-label="QA devices"><div className="maintenance-control-row">{[1, 2, 3].map((unit) => <button type="button" key={unit} disabled={round.busy} onClick={() => choose(String(unit))}>Flag unit {unit}</button>)}</div></div>}
        {!round.finished && round.repair && <div className="maintenance-game-controls" role="group" aria-label="Patch panel controls">
          <div className="maintenance-control-row"><span>Source</span>{["A", "B", "C", "D"].map((letter, index) => <button type="button" key={letter} aria-label={`Source ${letter}`} aria-pressed={round.repair?.source === index} disabled={round.busy || round.repair?.connected.includes(index)} onClick={() => choose(String(index + 1))}>{letter}</button>)}</div>
          <div className="maintenance-control-row"><span>Destination</span>{["A", "B", "C", "D"].map((letter, index) => <button type="button" key={letter} aria-label={`Destination ${letter}`} disabled={round.busy || round.repair?.source === -1 || round.repair?.connected.includes(index)} onClick={() => choose(letter.toLowerCase())}>{letter}</button>)}</div>
        </div>}
        {round.feedback && <span className="basketball-feedback" role="status">{round.feedback}</span>}
        <div className="golf-controls">
          {round.power !== undefined && !round.finished && (
            <label>{round.dial ?? "Power"} <input type="range" min={round.dial ? 0 : 8} max={100}
              value={round.power} disabled={round.busy} onChange={(event) =>
                bus.emit("activity", { action: "power", value: event.target.valueAsNumber })} /></label>
          )}
          {round.action && (
            <button type="button" className="basketball-shoot" disabled={round.busy}
              onClick={() => bus.emit("activity", { action: "primary" })}>
              {round.action}{!touch && !round.finished && <kbd className="basketball-key" aria-hidden="true">Space</kbd>}
            </button>
          )}
        </div>
        {!round.finished && <small>{round.hint}</small>}
      </div>
      {(round.driving || catchControls) && touch && (
        <div className={`activity-drive${catchControls ? " cup-catch-controls" : ""}`}
          role="group" aria-label={catchControls ? "Cup controls" : rcRace ? "RC controls" : "Game controls"}>
          {directions.map(({ key, label, icon }) => (
            <button type="button" className="basketball-exit" key={key} aria-label={label}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                drive(key, true);
              }}
              onPointerUp={() => drive(key, false)}
              onLostPointerCapture={() => drive(key, false)}
              onPointerCancel={() => drive(key, false)}>{icon}</button>
          ))}
        </div>
      )}
    </section>
  );
}

export function SoloGameHud({ id, touch }: { id: SoloGameId; touch: boolean }) {
  return id === "desk-golf" ? <GolfHud touch={touch} /> : <ActivityHud key={id} id={id} touch={touch} />;
}
