import { useEffect, useRef, useState } from "react";
import { CUP_CATCH } from "@shared/cupCatch";
import { DESK_GOLF, SOLO_GAMES, type SoloGameId, type StationGameId } from "@shared/soloGames";
import { SWAG_CATALOG, SWAG_SPRINT, formatSwagAccuracy, type SwagRound } from "@shared/swagSprint";
import { formatRcTime } from "@shared/rcRace";
import { GOLF_MAX_STROKES, GOLF_TITLE } from "@shared/deskGolf";
import { FIREWALL_FLOOR } from "@shared/firewallFloor";
import { bus } from "../../game/bus";
import { net } from "../../game/net";
import { useGame } from "../../store";
import { JoystickPad } from "../Joystick";
import { EventCoinBadge } from "../EventLeaderboard";
import { GameResult } from "../GameResult";
import "./soloGames.css";

function HoldButton({ label, touch, disabled, holding }: {
  label: string; touch: boolean; disabled?: boolean; holding?: boolean;
}) {
  const pointer = useRef<number | null>(null);
  function end(id: number, canceled: boolean) {
    if (pointer.current !== id) return;
    pointer.current = null;
    bus.emit("hold", canceled ? "cancel" : "release");
  }
  return (
    <button type="button" className="basketball-shoot game-hold" disabled={disabled}
      aria-label={label} data-holding={holding}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0 || pointer.current !== null) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = event.pointerId;
        bus.emit("hold", "start");
      }}
      onPointerUp={(event) => end(event.pointerId, false)}
      onPointerCancel={(event) => end(event.pointerId, true)}
      onLostPointerCapture={(event) => end(event.pointerId, true)}
      onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => {
        // Enter and assistive technology can activate the button without a pointer.
        if (event.detail !== 0) return;
        bus.emit("hold", "start");
        bus.emit("hold", "release");
      }}>
      {holding ? "Release" : label}
      {!touch && <kbd className="basketball-key" aria-hidden="true">Space</kbd>}
    </button>
  );
}

function GolfHud({ touch, group }: { touch: boolean; group: boolean }) {
  const round = useGame((state) => state.golfRound);
  const tournament = useGame((state) => group ? state.view?.groupGolf : null);
  const exit = useGame((state) => state.setWorldPanel);
  const hud = useRef<HTMLElement>(null);
  const [now, setNow] = useState(net.serverNow());
  useEffect(() => hud.current?.focus({ preventScroll: true }), [round?.outcome]);
  useEffect(() => {
    if (!group) return;
    const timer = window.setInterval(() => setNow(net.serverNow()), 150);
    return () => window.clearInterval(timer);
  }, [group]);

  if (!group && round?.outcome) {
    const summary = round.hole === DESK_GOLF.holes.length - 1;
    return <GameResult title="Desk Golf" touch={touch}
      score={summary ? round.sunk + " / " + DESK_GOLF.holes.length + " holes" : "Hole " + (round.hole + 1)}
      detail={summary ? round.totalStrokes + " total strokes" : round.outcome === "sunk" ? "Sunk!" : "Stroke limit reached"}
      action={summary ? "Play again" : "Next hole"} onPlay={() => bus.emit("golf", "advance")} />;
  }

  const countdown = tournament ? Math.max(0, Math.ceil((tournament.startsAt - now) / 1000)) : 0;
  const seconds = tournament ? Math.max(0, Math.ceil((tournament.endsAt - Math.max(now, tournament.startsAt)) / 1000)) : 0;
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const blocked = !round || Boolean(round.rolling || round.busy || (group && (!tournament || countdown > 0 || seconds === 0)));
  return (
    <section className="hud basketball-hud golf-hud" aria-labelledby="golf-title" ref={hud} tabIndex={-1}>
      <div className="basketball-top">
        <div className="basketball-score">
          <h2 id="golf-title">{group ? GOLF_TITLE : "Desk Golf"}</h2>
          <output aria-label="Current hole">{(round?.hole ?? 0) + 1}<span> / {DESK_GOLF.holes.length}</span></output>
          <span className="golf-strokes" role="status">{round?.strokes ?? 0} {round?.strokes === 1 ? "stroke" : "strokes"}{group && ` · ${round?.totalStrokes ?? 0} total`}</span>
          {tournament && <span className="rc-race-clock" role="timer" data-low={seconds <= 30}>{clock} left</span>}
        </div>
        <div className="event-coin-actions">
          <EventCoinBadge />
          {!group && <button type="button" className="basketball-exit" onClick={() => exit(null)}>
            Exit {!touch && <kbd className="basketball-key" aria-hidden="true">Esc</kbd>}
          </button>}
        </div>
      </div>
      {countdown > 0 && <div className="activity-countdown" aria-live="assertive">{countdown}</div>}
      <div className={round?.outcome ? "basketball-actions" : "basketball-actions putt-actions"}>
        {round?.outcome ? <>
          <span className="basketball-feedback" role="status" data-made={round.outcome === "sunk"}>
            {round.finished ? `${round.totalStrokes} total strokes · Waiting for the other players` :
              round.outcome === "sunk" ? "Sunk!" : `Stroke limit reached · ${GOLF_MAX_STROKES + 1} on the scorecard`}
          </span>
          {!round.finished && <button type="button" className="basketball-shoot" disabled={round.busy}
            onClick={() => bus.emit("golf", "advance")}>
            Next hole
          </button>}
        </> : <>
          {round?.charging && (
            <div className="putt-power" role="meter" aria-label="Power" aria-valuenow={round.power}>
              <span style={{ width: round.power + "%" }} />
              <strong>{round.power}%</strong>
            </div>
          )}
          <HoldButton label="Putt" touch={touch} disabled={blocked} holding={round?.charging} />
          <small>{round?.charging ? "Release to putt" : touch ? "Drag to aim. Hold for power." : "Drag or ← → to aim · Hold for power"}</small>
        </>}
      </div>
    </section>
  );
}

function SwagTicket({ round, touch, group }: { round: SwagRound; touch: boolean; group: boolean }) {
  if (round.result) {
    const result = round.result;
    return (
      <section className="swag-results" aria-label="Shipping results">
        <span className="swag-eyebrow">SHIFT COMPLETE</span>
        <h3>All {round.totalOrders} orders shipped</h3>
        <div className="swag-result-headline"><strong>{formatSwagAccuracy(result.accuracy)} accuracy</strong><span>{round.elapsed} total time</span></div>
        <dl>
          <div><dt>Correct items</dt><dd>{result.correct} / {result.required}</dd></div>
          <div><dt>Missing items</dt><dd>{result.missed}</dd></div>
          <div><dt>Extra items</dt><dd>{result.extra}</dd></div>
          <div><dt>Perfect orders</dt><dd>{result.perfectOrders} / {round.totalOrders}</dd></div>
          {!group && <>
            <div><dt>Item points</dt><dd>{result.itemPoints}</dd></div>
            <div><dt>Speed bonus</dt><dd>+{result.speedBonus}</dd></div>
          </>}
        </dl>
        {!group && <p>100 points per correct item · −50 per extra.<br />Faster runs earn a larger bonus, scaled by accuracy.</p>}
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
      {!touch && <small>1–{SWAG_CATALOG.length} pick · Backspace return</small>}
    </aside>
  );
}

function SwagProgress() {
  const sprint = useGame((state) => state.view?.swagSprint);
  const selfId = useGame((state) => state.selfId);
  if (!sprint) return null;
  const players = [...sprint.players].sort((a, b) => b.shipped - a.shipped || a.name.localeCompare(b.name));
  return (
    <aside className="rc-standings swag-progress" aria-label="Live packing progress">
      <h3>Packing progress</h3>
      <ol>
        {players.slice(0, 4).map((player) => (
          <li key={player.id} aria-current={player.id === selfId ? "true" : undefined}>
            <span>{player.name}{player.id === selfId ? " (you)" : ""}</span>
            <strong>{player.shipped}/{sprint.orders.length}</strong>
          </li>
        ))}
      </ol>
    </aside>
  );
}

function RcStandings() {
  const race = useGame((state) => state.view?.rcRace);
  const selfId = useGame((state) => state.selfId);
  if (!race) return null;
  return (
    <aside className="rc-standings" aria-label="Live standings">
      <h3>Live standings</h3>
      <ol>
        {race.racers.slice(0, 4).map((car) => (
          <li key={car.id} aria-current={car.id === selfId ? "true" : undefined}>
            <span>{car.name}{car.id === selfId ? " (you)" : ""}</span>
            {car.finishedAt > 0 && <strong>{formatRcTime((car.finishedAt - race.startsAt) / 1000)}</strong>}
          </li>
        ))}
      </ol>
    </aside>
  );
}

function ActivityHud({ id, touch, group = false }: { id: StationGameId; touch: boolean; group?: boolean }) {
  const round = useGame((state) => state.stationRound);
  const exit = useGame((state) => state.setWorldPanel);
  const hud = useRef<HTMLElement>(null);
  useEffect(() => hud.current?.focus({ preventScroll: true }), [round?.finished]);
  const groupSwag = group && id === "swag-sprint";
  const groupRc = group && id === "rc-race";
  const title = groupRc ? "Group RC Grand Prix" : SOLO_GAMES[id].title;
  if (!round) return group ? (
    <section className="hud basketball-hud" aria-label={title}>
      <div className="basketball-top">
        <div className="basketball-score"><h2>{title}</h2><span role="status">{groupRc ? "Loading race…" : "Preparing the packing desk…"}</span></div>
        <div className="event-coin-actions">
          <EventCoinBadge />
        </div>
      </div>
    </section>
  ) : null;

  const catchControls = id === "cup-catch" && !round.finished;
  const rcRace = id === "rc-race";
  const showJoystick = touch && (catchControls || (rcRace && round.driving));
  const hint = showJoystick && catchControls ? "Move the stick left, center, or right"
    : showJoystick && round.countdown && round.countdown !== "GO!" ? "Up to accelerate · Left or right to steer · Down to brake or reverse"
    : id === "sticker-flick" && touch && !round.holding ? "Drag to aim · Hold to rotate"
    : round.hint;
  const lives = round.lives;
  const firewall = id === "firewall-floor";
  const lifeTotal = firewall ? FIREWALL_FLOOR.shields : CUP_CATCH.hearts;
  const hearts = lives !== undefined && (
    <div className="activity-hearts" role="img" aria-label={lives + " of " + lifeTotal + (firewall ? " shields" : " hearts") + " remaining"}>
      {Array.from({ length: lifeTotal }, (_, index) => (
        <span key={index} aria-hidden="true" className={index < lives ? undefined : "is-empty"}>
          {firewall ? (index < lives ? "◆" : "◇") : (index < lives ? "♥" : "♡")}
        </span>
      ))}
    </div>
  );
  if (!group && round.finished) {
    const detail = round.swag ? undefined : round.feedback;
    return (
      <GameResult title={title} score={round.score} detail={detail} touch={touch}
        onPlay={() => bus.emit("activity", { action: "primary" })}>
        {round.swag ? <SwagTicket round={round.swag} touch={touch} group={false} /> : hearts}
      </GameResult>
    );
  }
  const timeLeft = round.raceTimeLeft;
  const clock = timeLeft === undefined ? null :
    `${Math.floor(timeLeft / 60)}:${String(timeLeft % 60).padStart(2, "0")}`;
  return (
    <section className={`hud basketball-hud activity-hud${showJoystick ? " has-joystick" : ""}`} data-activity={id} aria-labelledby="activity-title" ref={hud} tabIndex={-1}>
      <div className={groupRc ? "basketball-top rc-race-top" : "basketball-top"}>
        <div className="basketball-score">
          <h2 id="activity-title">{title}</h2>
          <output aria-label={groupRc ? "Race time" : groupSwag ? "Packing accuracy" : "Score"}
            aria-live={group ? "off" : undefined}>{round.score}</output>
          {!round.finished && round.progress && <span className="golf-strokes">{round.progress}</span>}
          {timeLeft !== undefined && (
            <span className="rc-race-clock" data-low={timeLeft <= 30}>
              {clock} left
              {groupRc && <>{" · "}{round.bumps ?? 0} {round.bumps === 1 ? "bump" : "bumps"}</>}
            </span>
          )}
          {hearts}
        </div>
        <div className="event-coin-actions">
          <EventCoinBadge />
          {!group && <button type="button" className="basketball-exit" onClick={() => exit(null)}>
            Exit {!touch && <kbd className="basketball-key" aria-hidden="true">Esc</kbd>}
          </button>}
        </div>
        {groupRc && <RcStandings />}
      </div>
      {groupSwag && <SwagProgress />}
      {round.swag && <SwagTicket round={round.swag} touch={touch} group={groupSwag} />}
      {round.countdown && <div className="activity-countdown" aria-live="assertive">{round.countdown}</div>}
      <div className="basketball-actions">
        {round.feedback && <span className="basketball-feedback" role="status">{round.feedback}</span>}
        {round.action && (id === "sticker-flick" ?
          <HoldButton label={round.action} disabled={round.busy} touch={touch} holding={round.holding} /> :
          <button type="button" className="basketball-shoot" disabled={round.busy}
            onClick={() => bus.emit("activity", { action: "primary" })}>
            {round.action}{!touch && <kbd className="basketball-key" aria-hidden="true">Space</kbd>}
          </button>
        )}
        {!round.finished && hint && <small>{hint}</small>}
      </div>
      {showJoystick && <JoystickPad label={catchControls ? "Cup joystick" : "RC driving joystick"}
        horizontal={catchControls} onChange={(x, y, active) => bus.emit("activity", { action: "joystick", x, y, active })} />}
    </section>
  );
}

export function SoloGameHud({ id, touch, group = false }: { id: SoloGameId; touch: boolean; group?: boolean }) {
  return id === "desk-golf" ? <GolfHud key={group ? "tournament" : "practice"} touch={touch} group={group} /> :
    <ActivityHud key={group ? "group" : id} id={id} touch={touch} group={group} />;
}
