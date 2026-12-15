import { useEffect, useRef } from "react";
import { BASKETBALL, SHOOTOUT_ROUND_MS } from "@shared/basketball";
import { bus } from "../game/bus";
import { useGame } from "../store";
import { EventCoinBadge } from "./EventLeaderboard";
import { GameResult } from "./GameResult";
import "./basketballShootout.css";

function ShootoutStandings() {
  const players = useGame((state) => state.view?.shootout?.players);
  const selfId = useGame((state) => state.selfId);
  if (!players) return null;
  const leaders = players.map((player) => ({ ...player, baskets: player.results.filter(Boolean).length }))
    .sort((a, b) => b.baskets - a.baskets || (a.lastBasketAt ?? 0) - (b.lastBasketAt ?? 0) ||
      a.name.localeCompare(b.name));
  return (
    <aside className="shootout-standings" aria-label="Live shootout standings">
      <h3>Live standings</h3>
      <ol>
        {leaders.slice(0, 4).map((player) => (
          <li key={player.id} aria-current={player.id === selfId ? "true" : undefined}>
            <span>{player.name}{player.id === selfId ? " (you)" : ""}</span><strong>{player.baskets}</strong>
          </li>
        ))}
      </ol>
    </aside>
  );
}

export function BasketballHud({ touch, group = false }: { touch: boolean; group?: boolean }) {
  const round = useGame((state) => state.basketballRound);
  const setWorldPanel = useGame((state) => state.setWorldPanel);
  const hud = useRef<HTMLElement>(null);

  const results = round?.results ?? [];
  const attempts = BASKETBALL.shots.length;
  const made = results.filter(Boolean).length;
  const finished = results.length === attempts;
  useEffect(() => hud.current?.focus({ preventScroll: true }), [finished]);
  const shots = (
    <div className="basketball-shots" role="img" aria-label={`${results.length} of ${attempts} shots taken`}>
      {BASKETBALL.shots.map((offset, index) =>
        <i key={offset} className={results[index] === true ? "is-made" : results[index] === false ? "is-missed" : ""} />,
      )}
    </div>
  );
  if (finished && !group) {
    return (
      <GameResult title="Basketball" score={made + " / " + attempts} scoreLabel="Baskets"
        detail="Baskets made" touch={touch} onPlay={() => bus.emit("basketball", "replay")}>
        {shots}
      </GameResult>
    );
  }
  const lastShot = results.at(-1);
  const feedback = round?.inFlight || lastShot === undefined ? "" : lastShot ? "Basket!" : "Miss";
  const secondsLeft = round?.secondsLeft ?? SHOOTOUT_ROUND_MS / 1000;
  const clock = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`;

  return (
    <section ref={hud} tabIndex={-1} className="hud basketball-hud" aria-labelledby="basketball-title">
      <div className="basketball-top">
        <div className="basketball-score">
          <h2 id="basketball-title">{group ? "Basketball Shootout" : "Basketball"}</h2>
          <output aria-label="Baskets">{made}<span> / {attempts}</span></output>
          {shots}
          {group && <span className="shootout-clock" data-low={secondsLeft <= 10}>{clock} left</span>}
        </div>
        <div className="event-coin-actions">
          <EventCoinBadge />
          {!group && <button type="button" className="basketball-exit" onClick={() => setWorldPanel(null)}>
            Exit {!touch && <kbd className="basketball-key" aria-hidden="true">Esc</kbd>}
          </button>}
        </div>
      </div>
      {group && <ShootoutStandings />}
      {group && round?.countdown && <div className="shootout-countdown" aria-live="polite">{round.countdown}</div>}
      {!finished && <span className="basketball-reticle" aria-hidden="true" />}
      <div className="basketball-actions">
        <span className="basketball-feedback" role="status" data-made={lastShot === true}>
          {feedback}
        </span>
        {finished ? <small role="status">Waiting for final standings</small> : (
          <>
            <button type="button" className="basketball-shoot" disabled={!round?.ready}
              onClick={() => bus.emit("basketball", "shoot")}>
              Shoot {!touch && <kbd className="basketball-key" aria-hidden="true">Space</kbd>}
            </button>
            <small>{touch ? "Drag to aim" : "Drag or use arrow keys to aim"}</small>
          </>
        )}
      </div>
    </section>
  );
}
