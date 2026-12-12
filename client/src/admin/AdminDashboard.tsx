import { useCallback, useEffect, useState, type FormEvent } from "react";
import { HOSTED_GAME_MIN_PLAYERS, type AdminAction, type AdminPlayer, type EventStats, type HostedGameId } from "@shared/event";
import { EVENT_GAMES } from "@shared/eventStandings";
import { OFFICE_FLOOR_IDS, floorLabel, type FloorId } from "@shared/constants";
import { RC_ROUND_MS } from "@shared/rcRace";
import { BASKETBALL, SHOOTOUT_ID, SHOOTOUT_ROUND_MS } from "@shared/basketball";
import { SWAG_ROUND_MS, SWAG_SPRINT, formatSwagAccuracy } from "@shared/swagSprint";
import { CARD_EVENT_DURATION_MS, LONG_TABLE_DURATION_MS } from "@shared/cardGames";
import { DUEL, DUEL_SECONDS, DUEL_TITLE, maxDuelRounds, type DuelSeconds } from "@shared/duel";
import { GOLF_ID, GOLF_ROUND_MS, GOLF_TITLE } from "@shared/deskGolf";
import { DESK_GOLF } from "@shared/soloGames";
import { formatDrillClock, serverDrillObjective, serverDrillSteps } from "@shared/serverDrill";
import { EventLeaderboard, EventScoringTable } from "../ui/EventLeaderboard";
import "./admin.css";

function FloorSelect({ value, label, onChange, exclude }: {
  value: FloorId | "";
  label: string;
  onChange: (floor: FloorId | "") => void;
  exclude?: FloorId | "";
}) {
  return (
    <select aria-label={label} value={value} onChange={(event) => {
      const value = event.currentTarget.value;
      onChange(OFFICE_FLOOR_IDS.find((floor) => String(floor) === value) ?? "");
    }}>
      <option value="">Choose floor</option>
      {OFFICE_FLOOR_IDS.filter((floor) => floor !== exclude).map((floor) =>
        <option value={floor} key={floor}>{floorLabel(floor)}</option>)}
    </select>
  );
}

function PlayerTransfer({ player, busy, onAction }: {
  player: AdminPlayer;
  busy: boolean;
  onAction: (action: AdminAction) => void;
}) {
  const [floor, setFloor] = useState<FloorId | "">("");
  return (
    <form className="admin-transfer" onSubmit={(event) => {
      event.preventDefault();
      if (floor !== "") onAction({ action: "move", playerId: player.id, from: player.floor, to: floor });
    }}>
      <FloorSelect label={`Destination for ${player.name}`} value={floor} onChange={setFloor} exclude={player.floor} />
      <button type="submit" aria-label={`Move ${player.name}`} disabled={busy || floor === ""}>Move</button>
    </form>
  );
}

export default function AdminDashboard() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [practice, setPractice] = useState(false);
  const [roundCount, setRoundCount] = useState<number>(DUEL.rounds);
  const [seconds, setSeconds] = useState<DuelSeconds>(50);
  const [stats, setStats] = useState<EventStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [from, setFrom] = useState<FloorId | "">("");
  const [to, setTo] = useState<FloorId | "">("");
  const [feedback, setFeedback] = useState<{ section: "move" | "games" | "scoring" | "drill"; text: string; failed?: boolean } | null>(null);
  const [drillTaunt, setDrillTaunt] = useState("");
  const [announcement, setAnnouncement] = useState("");

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/state", { signal });
      if (response.status === 401) {
        setAuthenticated(false);
        setStats(null);
        return;
      }
      if (!response.ok)
        throw new Error("The event server is unavailable. Retrying…");
      const next = (await response.json()) as EventStats;
      setStats((current) => current && current.updatedAt > next.updatedAt ? current : next);
      setAuthenticated(true);
      setError(null);
    } catch (cause) {
      if (!signal?.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not refresh the event.",
        );
    }
  }, []);

  useEffect(() => {
    document.title = "Event dashboard · This Dot HQ";
    const controller = new AbortController();
    let timer: number;
    const poll = async () => {
      // A hidden dashboard should not keep the event Durable Object awake.
      if (document.visibilityState === "visible")
        await refresh(controller.signal);
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 2000);
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      window.clearTimeout(timer);
      void refresh(controller.signal).finally(() => {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, 2000);
      });
    };
    void poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [refresh]);

  const login = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not sign in.");
      setPassword("");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  };
  const logout = async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/logout", { method: "POST" });
      if (!response.ok && response.status !== 401)
        throw new Error("Could not sign out. Please try again.");
      setAuthenticated(false);
      setStats(null);
      setError(null);
      setFeedback(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (action: AdminAction) => {
    const section = action.action === "move" || action.action === "gather" || action.action === "announce" ? "move" :
      action.action === "score-next" ? "scoring" :
      action.action.startsWith("drill-") || action.action.endsWith("-drill") ? "drill" : "games";
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      });
      if (response.status === 401) {
        setAuthenticated(false);
        setStats(null);
        setError("Sign in again to manage the event.");
        return;
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not update the event.");
      setStats((current) => current && current.updatedAt > result.stats.updatedAt ? current : result.stats);
      setFeedback({ section, text: result.message });
      if (action.action === "announce") setAnnouncement("");
    } catch (cause) {
      setFeedback({ section, text: cause instanceof Error ? cause.message : "Could not update the event.", failed: true });
    } finally {
      setBusy(false);
    }
  };

  if (authenticated !== true || !stats)
    return (
      <main className="admin-shell admin-gate">
        <section className="admin-login" aria-labelledby="admin-title">
          <div className="admin-brand-mark" aria-hidden="true">
            ●
          </div>
          <span className="admin-eyebrow">THIS DOT HQ · EVENT DESK</span>
          <h1 id="admin-title">Your event, at a glance.</h1>
          <p>Sign in to manage players and host group games.</p>
          {authenticated === null ? (
            <p role="status">Connecting to the event…</p>
          ) : (
            <form onSubmit={login}>
              <label htmlFor="admin-password">Admin password</label>
              <input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                autoFocus
              />
              <button type="submit" disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </button>
            </form>
          )}
          {error && (
            <p className="admin-error" role="alert">
              {error}
            </p>
          )}
          {authenticated === null && error && (
            <button type="button" onClick={() => void refresh()}>
              Try again
            </button>
          )}
          <a href="/">Back to the event</a>
        </section>
      </main>
    );

  const players = stats.players
    .filter(
      (player) =>
        player.name.toLowerCase().includes(search.toLowerCase()) &&
        (filter === "all" ||
          (filter === "online"
            ? player.status !== "away"
            : player.status === filter)),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const cards = [
    {
      label: "Online now",
      value: stats.online,
      note: `${stats.inOffice} of ${stats.capacity} places held`,
    },
    {
      label: "Actively playing",
      value: stats.active,
      note: "Input in the last 60 seconds",
    },
    {
      label: "Away",
      value: stats.away,
      note: "Place held while they are away",
    },
    {
      label: "Peak online",
      value: stats.peak,
      note: "Highest simultaneous attendance",
    },
  ];
  const race = stats.rcRace;
  const lastWinner = stats.rcResults?.standings.find((row) => row.place === 1);
  const shootout = stats.shootout;
  const topShooters = stats.shootoutResults?.standings.filter((row) => row.place === 1) ?? [];
  const swagSprint = stats.swagSprint;
  const topPackers = stats.swagResults?.standings.filter((row) => row.place === 1) ?? [];
  const cardEvent = stats.cardEvent;
  const cardWinners = stats.cardEventResults?.tables.flatMap(({ standings }) => standings.filter((row) => row.place === 1));
  const cardWinnerNames = cardWinners?.map(({ name }) => name) ?? [];
  const cardWinnerLabel = cardWinnerNames.length > 4
    ? `${cardWinnerNames.slice(0, 3).join(", ")} + ${cardWinnerNames.length - 3} more`
    : cardWinnerNames.join(", ");
  const golf = stats.groupGolf;
  const golfWinners = stats.golfResults?.standings.filter(({ place }) => place === 1) ?? [];
  const lobby = stats.hostedLobby;
  const duel = cardEvent?.duel;
  const duelResults = stats.cardEventResults?.format === "duel" ? stats.cardEventResults : null;
  const roundLimit = maxDuelRounds(stats.online >= 2 ? stats.online : stats.capacity);
  const rounds = Math.min(roundLimit, lobby?.duel?.rounds ?? roundCount);
  const duelSeconds = lobby?.duel?.seconds ?? seconds;
  const duration = rounds * (duelSeconds + DUEL.pickMs / 1000);
  const drill = stats.serverDrill;
  const drillObjective = serverDrillObjective(drill, Date.now());
  const drillSteps = serverDrillSteps(drill, Date.now());
  const canPrepareGame = !busy && !lobby && !race && !shootout && !swagSprint && !cardEvent && !golf;
  const gatheringBlocked = Boolean(lobby || race || shootout || swagSprint || cardEvent || golf || drill.phase === "active");
  const onSourceFloor = stats.players.filter((player) => player.floor === from).length;
  const gameSetup = (game: HostedGameId) => {
    if (lobby?.game !== game) return (
      <button type="button" disabled={!canPrepareGame}
        onClick={() => void runAction({ action: "prepare-game", game, scored: !practice })}>Prepare {EVENT_GAMES[game]}</button>
    );
    const minimum = HOSTED_GAME_MIN_PLAYERS[game];
    const enoughPlayers = stats.online >= minimum;
    return (
      <div className="admin-race-controls">
        <span className="admin-player-status" role="status">
          {lobby.title ?? EVENT_GAMES[game]} · {stats.online} online{!enoughPlayers && ` · ${minimum} required`} · {lobby.scored ? "Scored" : "Practice"}
        </span>
        <button type="button" disabled={busy || !enoughPlayers}
          onClick={() => void runAction({ action: "start-game", lobbyId: lobby.id })}>Start game</button>
        <button type="button" className="admin-secondary" disabled={busy}
          onClick={() => void runAction({ action: "cancel-game", lobbyId: lobby.id })}>Cancel waiting room</button>
      </div>
    );
  };
  const cardEventSetup = () => {
    if (lobby?.game === "dot-bluff") return gameSetup("dot-bluff");
    return (
      <div className="admin-race-controls">
        <button type="button" disabled={!canPrepareGame}
          onClick={() => void runAction({ action: "prepare-game", game: "dot-bluff", scored: !practice, format: "tables" })}>
          Prepare Dot Bluff
        </button>
        <button type="button" disabled={!canPrepareGame}
          onClick={() => void runAction({ action: "prepare-game", game: "dot-bluff", scored: !practice, format: "long-table" })}>
          Prepare The Long Table
        </button>
      </div>
    );
  };
  return (
    <div className="admin-shell admin-dashboard">
      <aside className="admin-sidebar">
        <a className="admin-brand" href="/">
          <span className="admin-brand-mark" aria-hidden="true">
            ●
          </span>
          This Dot <strong>HQ</strong>
        </a>
        <div className="admin-sidebar-event">
          <span className="admin-eyebrow">SINGLE EVENT</span>
          <strong>Event desk</strong>
          <p>Everyone in one office.</p>
        </div>
        <nav aria-label="Dashboard">
          <a href="#overview">Overview</a>
          <a href="#on-call">On Call</a>
          <a href="#group-games">Group games</a>
          <a href="#event-standings">Leaderboard</a>
          <a href="#players">Players</a>
        </nav>
        <div className="admin-sidebar-foot">
          <a href="/" target="_blank" rel="noreferrer">
            Open game
          </a>
          <button type="button" disabled={busy} onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="admin-main" id="overview">
        <header className="admin-header">
          <div>
            <span className="admin-eyebrow">THIS DOT HQ</span>
            <h1>Event overview</h1>
            <p>A little office. Your whole team.</p>
          </div>
          <div className={`admin-live${error ? " is-stale" : ""}`}>
            <span aria-hidden="true" />
            {error ? "Reconnecting" : "Live · updates every 2s"}
          </div>
        </header>
        {error && (
          <p className="admin-error" role="alert">
            {error}
          </p>
        )}
        <section className="admin-metrics" aria-label="Event attendance">
          {cards.map((card) => (
            <article className="admin-metric" key={card.label}>
              <h2>{card.label}</h2>
              <strong aria-label={card.label}>{card.value}</strong>
              <p>{card.note}</p>
            </article>
          ))}
        </section>
        <section className="admin-panel admin-drill" id="on-call" aria-label="On Call B1 drill">
          <div className="admin-panel-head admin-group-game">
            <div>
              <h2>On Call · B1</h2>
              <p>A physical co-op drill in B1. DOT-9 breaks production, rack B05 turns red,
                and the team has three minutes to repair it and restart the server room.</p>
              {drill.phase !== "idle" && (
                <p>
                  {drillObjective.title} · {drill.mistakes} {drill.mistakes === 1 ? "mistake" : "mistakes"}
                  {drill.phase !== "active" ? ` · ${drill.score} points` : ""}
                  {drill.mvpName && drill.phase !== "active" ? ` · MVP ${drill.mvpName}` : ""}
                </p>
              )}
            </div>
            <div className="admin-race-controls">
              {drill.phase === "active" ? (
                <>
                  <span className="admin-player-status" role="status">
                    Live · {formatDrillClock(drill.endsAt - Date.now())} left
                  </span>
                  <button type="button" className="admin-secondary" disabled={busy}
                    onClick={() => void runAction({ action: "end-drill" })}>End drill</button>
                </>
              ) : (
                <button type="button" disabled={busy}
                  onClick={() => void runAction({ action: "start-drill" })}>
                  {drill.phase === "idle" ? "Start B1 drill" : "Run another drill"}
                </button>
              )}
            </div>
          </div>
          {drill.phase !== "idle" && (
            <div className="admin-drill-body">
              <div className="admin-drill-status">
                <h3>{drillObjective.title}</h3>
                <p>{drillObjective.detail}</p>
                <ol className="admin-drill-steps">
                  {drillSteps.map((step) => (
                    <li key={step.key} className={step.done ? "is-done" : ""}>
                      <i aria-hidden="true" />{step.label}
                    </li>
                  ))}
                </ol>
                {drill.aiLine && <blockquote className="admin-drill-ai"><span>DOT-9</span>{drill.aiLine}</blockquote>}
                <div className="admin-drill-log" aria-live="polite">
                  {drill.log.slice(-6).reverse().map((entry, index) => (
                    <p key={`${entry.at}-${index}`}><span>{entry.actor}</span>{entry.text}</p>
                  ))}
                </div>
              </div>
              <div className="admin-drill-controls">
                <form onSubmit={(event) => {
                  event.preventDefault();
                  const text = drillTaunt.trim();
                  if (!text) return;
                  setDrillTaunt("");
                  void runAction({ action: "drill-taunt", text });
                }}>
                  <label htmlFor="drill-taunt">Speak as DOT-9</label>
                  <input id="drill-taunt" value={drillTaunt} maxLength={120}
                    placeholder="I've already fixed it. Trust me."
                    onChange={(event) => setDrillTaunt(event.target.value)} />
                  <button type="submit" disabled={busy || !drillTaunt.trim()}>Send taunt</button>
                </form>
                {drill.phase === "active" && (
                  <div className="admin-drill-buttons">
                    <button type="button" className="admin-secondary" disabled={busy}
                      onClick={() => void runAction({ action: "drill-extend", ms: 30_000 })}>+30 seconds</button>
                  </div>
                )}
                <p className="admin-drill-note">
                  Walk to B1 with the team, or use the People list below to move players there.
                  Players interact with <kbd>E</kbd>; <kbd>V</kbd> toggles first person.
                </p>
              </div>
            </div>
          )}
          {feedback?.section === "drill" && (
            <p className="admin-action-feedback" data-failed={feedback.failed} role={feedback.failed ? "alert" : "status"}>{feedback.text}</p>
          )}
        </section>
        <section className="admin-panel admin-race" id="group-games" aria-label="Group games">
          <label className="admin-practice-toggle">
            <input type="checkbox" checked={lobby ? !lobby.scored : practice} disabled={busy || Boolean(lobby)}
              onChange={(event) => setPractice(event.target.checked)} />
            Start hosted games as practice
          </label>
          <div className="admin-panel-head admin-group-game">
            <div>
              <h2 id="group-race-title">Group RC race</h2>
              <p>{race ? "Everyone plays on the same track." :
                `Bring everyone online to the Office RC Grand Prix. Races last up to ${RC_ROUND_MS / 60_000} minutes.`}</p>
              {stats.rcResults && <p>{lastWinner ? `Last winner · ${lastWinner.name} · +${lastWinner.coins} coins` : "Last race had no finishers."}</p>}
            </div>
            {race ? (
              <div className="admin-race-controls">
                <span className="admin-player-status" role="status">
                  {race.phase === "countdown" ? "Starting" : "In progress"}
                  {" · "}{race.racing} racing · {race.finished} finished
                </span>
                <button type="button" className="admin-secondary" disabled={busy}
                  onClick={() => void runAction({ action: "end-race", raceId: race.id })}>End race</button>
              </div>
            ) : gameSetup("rc-race")}
          </div>
          <div className="admin-panel-head admin-group-game">
            <div>
              <h2>Basketball Shootout</h2>
              <p>{BASKETBALL.shots.length} shots from the same spots in {SHOOTOUT_ROUND_MS / 1000} seconds.</p>
              {stats.shootoutResults && <p>{topShooters.length
                ? `Last top score · ${topShooters.map((row) => row.name).join(", ")} · ${topShooters[0].baskets} ${topShooters[0].baskets === 1 ? "basket" : "baskets"}`
                : "No ranked scores in the last shootout."}</p>}
            </div>
            {shootout ? (
              <div className="admin-race-controls">
                <span className="admin-player-status" role="status">
                  {shootout.phase === "countdown" ? "Starting" : "In progress"}
                  {" · "}{shootout.players} on court · {shootout.finished} finished
                </span>
                <button type="button" className="admin-secondary" disabled={busy}
                  onClick={() => void runAction({ action: "end-shootout", shootoutId: shootout.id })}>End shootout</button>
              </div>
            ) : gameSetup(SHOOTOUT_ID)}
          </div>
          <div className="admin-panel-head admin-group-game">
            <div>
              <h2>Swag Box Sprint</h2>
              <p>{SWAG_SPRINT.recipients.length} shared orders in {SWAG_ROUND_MS / 60_000} minutes. Accuracy first, then time.</p>
              {stats.swagResults && <p>{topPackers.length
                ? `Last top score · ${topPackers.map((row) => row.name).join(", ")} · ${formatSwagAccuracy(topPackers[0].accuracy)} accuracy`
                : "No finishers in the last sprint."}</p>}
            </div>
            {swagSprint ? (
              <div className="admin-race-controls">
                <span className="admin-player-status" role="status">
                  {swagSprint.phase === "countdown" ? "Starting" : "In progress"}
                  {" · "}{swagSprint.players} at the packing desk · {swagSprint.finished} finished
                </span>
                <button type="button" className="admin-secondary" disabled={busy}
                  onClick={() => void runAction({ action: "end-swag", sprintId: swagSprint.id })}>End sprint</button>
              </div>
            ) : gameSetup("swag-sprint")}
          </div>
          <div className="admin-panel-head admin-group-game">
            <div>
              <h2>This.Cards</h2>
              <p>Dot Bluff seats everyone at tables of 3–8 for {CARD_EVENT_DURATION_MS / 60_000} minutes. The Long Table seats everyone in one room for {LONG_TABLE_DURATION_MS / 60_000} minutes, one speaking turn each.</p>
              {!duelResults && cardWinnerNames.length ? <p>Last winners · {cardWinnerLabel}</p> : null}
            </div>
            {cardEvent && !duel ? (
              <div className="admin-race-controls">
                <span className="admin-player-status" role="status">
                  {cardEvent.phase === "countdown" ? "Starting" :
                    cardEvent.format === "long-table"
                      ? `${cardEvent.seats.length} seated · Turn ${cardEvent.turn} of ${cardEvent.turns}`
                      : `${cardEvent.seats.length} seated · ${cardEvent.finishedTables}/${cardEvent.tableCount} tables finished`}
                </span>
                <button type="button" className="admin-secondary" disabled={busy}
                  onClick={() => void runAction({ action: "end-card-event", eventId: cardEvent.id })}>
                  End {cardEvent.format === "long-table" ? "The Long Table" : "Dot Bluff"}
                </button>
              </div>
            ) : cardEventSetup()}
          </div>
          <div className="admin-panel-head admin-group-game admin-duel">
            <div>
              <h2>{DUEL_TITLE}</h2>
              {duel && cardEvent ? <>
                <p role="status">{duel.pausedAt !== null ? "Paused" : duel.scored ? "Scored" : "Practice"} · Round {duel.round} of {duel.rounds} · {duel.phase === "picking" ? "Picking creatures" : `Turn ${cardEvent.turn} of ${cardEvent.turns}`} · {cardEvent.finishedTables}/{cardEvent.tableCount} matches finished</p>
                <details>
                  <summary>Live standings and pairings</summary>
                  <ol>{duel.standings.map(p => {
                    const match = duel.matches.find(m => m.ids.includes(p.id));
                    const rival = duel.standings.find(s => s.id !== p.id && match?.ids.includes(s.id));
                    return <li key={p.id}>{p.place ? `#${p.place}` : "—"} {p.name} · {p.score} pts · {p.left ? "Left" :
                      rival ? `vs ${rival.name}${match?.outcome ? " · Finished" : ""}` : "Rest"}</li>;
                  })}</ol>
                </details>
              </> : <>
                <p>Random 1v1 matches with no repeats. A different player rests each round for odd groups. Shares the Dot Clash prize slot.</p>
                <p>{rounds} rounds · {duelSeconds}s battles + 8s picks · up to {Math.floor(duration/60)}m {duration%60}s</p>
                {duelResults && <details><summary>Last tournament · {duelResults.duelRounds} rounds</summary>
                  <ol>{duelResults.tables[0]?.standings.map(p => <li key={p.id}>{p.place ? `#${p.place}` : "—"} {p.name} · {p.score} pts · {p.coins} coins</li>)}</ol>
                </details>}
              </>}
            </div>
            {duel && cardEvent ? <div className="admin-race-controls">
              <button type="button" disabled={busy} onClick={() => void runAction({
                action: duel.pausedAt !== null ? "resume-duel" : "pause-duel", eventId: cardEvent.id,
              })}>{duel.pausedAt !== null ? "Resume" : "Pause"} duels</button>
              <button type="button" className="admin-secondary" disabled={busy}
                onClick={() => void runAction({ action: "end-card-event", eventId: cardEvent.id })}>End {DUEL_TITLE}</button>
            </div> : lobby?.game === "dot-clash" ? gameSetup("dot-clash") : <div className="admin-race-controls">
              <label>Rounds<select disabled={!canPrepareGame} value={rounds} onChange={e => setRoundCount(Number(e.target.value))}>
                {Array.from({length:roundLimit}, (_,i) => <option key={i+1}>{i+1}</option>)}
              </select></label>
              <label>Battle time<select disabled={!canPrepareGame} value={seconds} onChange={e => setSeconds(Number(e.target.value) as DuelSeconds)}>
                {DUEL_SECONDS.map(time => <option key={time} value={time}>{time}s</option>)}
              </select></label>
              <button type="button" disabled={!canPrepareGame}
                onClick={() => void runAction({ action: "prepare-game", game: "dot-clash", scored: !practice, duel: { rounds, seconds } })}>
                Prepare {DUEL_TITLE}
              </button>
            </div>}
          </div>
          <div className="admin-panel-head admin-group-game">
            <div>
              <h2>{GOLF_TITLE}</h2>
              <p>{DESK_GOLF.holes.length} shared holes in {GOLF_ROUND_MS / 60_000} minutes. Fewest strokes wins, then finish time.</p>
              {golfWinners.length > 0 && <p>Last winner{golfWinners.length === 1 ? "" : "s"} · {golfWinners.map(({ name }) => name).join(", ")} · {golfWinners[0].strokes} strokes</p>}
            </div>
            {golf ? (
              <div className="admin-race-controls">
                <span className="admin-player-status" role="status">
                  {golf.phase === "countdown" ? "Starting" : "Putting"} · {golf.players} players · {golf.finished} finished
                </span>
                <button type="button" className="admin-secondary" disabled={busy}
                  onClick={() => void runAction({ action: "end-golf", golfId: golf.id })}>End Desk Golf</button>
              </div>
            ) : gameSetup(GOLF_ID)}
          </div>
          {feedback?.section === "games" && (
            <p className="admin-action-feedback" data-failed={feedback.failed} role={feedback.failed ? "alert" : "status"}>{feedback.text}</p>
          )}
        </section>
        <section className="admin-panel admin-event-board" id="event-standings" aria-labelledby="event-standings-title">
          <div className="admin-panel-head">
            <div>
              <h2 id="event-standings-title">Event leaderboard</h2>
              <p>Ranked by prize coins from scored rounds. Hosted games switch to practice once their scored rounds are complete. Scored Dance-offs award personal trophy mounts.</p>
            </div>
          </div>
          <EventLeaderboard standings={stats.eventStandings ?? []} />
          <EventScoringTable scoring={stats.eventScoring} busy={busy}
            onScoreNext={(game, enabled) => void runAction({ action: "score-next", game, enabled })} />
          {feedback?.section === "scoring" && (
            <p className="admin-action-feedback" data-failed={feedback.failed} role={feedback.failed ? "alert" : "status"}>{feedback.text}</p>
          )}
        </section>
        <section
          className="admin-panel"
          id="players"
          aria-labelledby="players-title"
        >
          <div className="admin-panel-head">
            <div>
              <h2 id="players-title">People in the office</h2>
              <p>Live presence across every floor.</p>
            </div>
            <div className="admin-filters">
              <label className="admin-sr-only" htmlFor="player-search">
                Search players
              </label>
              <input
                id="player-search"
                type="search"
                placeholder="Search players…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <label className="admin-sr-only" htmlFor="player-status">
                Player status
              </label>
              <select
                id="player-status"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option value="all">All players</option>
                <option value="online">Online</option>
                <option value="active">Active</option>
                <option value="idle">Idle</option>
                <option value="away">Away</option>
              </select>
            </div>
          </div>
          <div className="admin-floor-controls">
            <form className="admin-transfer admin-bulk-transfer" onSubmit={(event) => {
              event.preventDefault();
              if (from !== "" && to !== "") void runAction({ action: "move", from, to });
            }}>
              <strong>Move everyone on a floor</strong>
              <label>From <FloorSelect label="Source floor" value={from} onChange={(floor) => {
                setFrom(floor);
                if (to === floor) setTo("");
              }} /></label>
              <label>To <FloorSelect label="Destination floor" value={to} onChange={setTo} exclude={from} /></label>
              <button type="submit" disabled={busy || to === "" || onSourceFloor === 0}>
                Move {from === "" ? "players" : `${onSourceFloor} ${onSourceFloor === 1 ? "player" : "players"}`}
              </button>
            </form>
            <form className="admin-transfer admin-announce" onSubmit={(event) => {
              event.preventDefault();
              const text = announcement.trim();
              if (text) void runAction({ action: "announce", text });
            }}>
              <strong>Announce to the office</strong>
              <input aria-label="Announcement" value={announcement} maxLength={160}
                placeholder="Game 2 starts in five minutes." disabled={busy}
                onChange={(event) => setAnnouncement(event.target.value)} />
              <button type="submit" disabled={busy || !announcement.trim()}>Send</button>
            </form>
            <button type="button" className="admin-secondary admin-gather" disabled={busy || stats.online === 0 || gatheringBlocked}
              title={gatheringBlocked ? "End the active activity before gathering everyone." : undefined}
              onClick={() => void runAction({ action: "gather" })}>
              Gather everyone at reception
            </button>
            {feedback?.section === "move" && (
              <p className="admin-action-feedback" data-failed={feedback.failed} role={feedback.failed ? "alert" : "status"}>{feedback.text}</p>
            )}
          </div>
          <div className="admin-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Status</th>
                  <th>Location</th>
                  <th>Activity</th>
                  <th>Joined</th>
                  <th>Move to floor</th>
                </tr>
              </thead>
              <tbody>
                {players.map((player) => (
                  <tr key={player.id}>
                    <td>
                      <span className="admin-initial" aria-hidden="true">
                        {player.name[0].toUpperCase()}
                      </span>
                      <strong>{player.name}</strong>
                    </td>
                    <td>
                      <span
                        className={`admin-player-status is-${player.status}`}
                      >
                        {player.status === "active"
                          ? "Active"
                          : player.status === "idle"
                            ? "Idle"
                            : "Away"}
                      </span>
                    </td>
                    <td>{floorLabel(player.floor)}</td>
                    <td>{player.activity}</td>
                    <td>
                      {new Date(player.joinedAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td>
                      <PlayerTransfer key={player.floor} player={player} busy={busy} onAction={(action) => void runAction(action)} />
                    </td>
                  </tr>
                ))}
                {!players.length && (
                  <tr>
                    <td colSpan={6} className="admin-empty">
                      {stats.players.length
                        ? "No players match your filters."
                        : "The office is ready. Players will appear here when they join."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <footer className="admin-table-foot">
            {players.length} {players.length === 1 ? "player" : "players"} shown
            <span>
              Updated {new Date(stats.updatedAt).toLocaleTimeString()}
            </span>
          </footer>
        </section>
      </main>
    </div>
  );
}
