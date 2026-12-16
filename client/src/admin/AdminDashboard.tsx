import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ADMIN_VIEWS, HOSTED_GAME_MIN_PLAYERS, isAdminView,
  type AdminAction, type AdminPlayer, type AdminSnapshot, type AdminView, type HostedGameId,
} from "@shared/event";
import { EVENT_GAMES, eventRoundCoinCap, eventRoundCoins } from "@shared/eventStandings";
import { OFFICE_FLOOR_IDS, floorLabel, type FloorId } from "@shared/constants";
import { RC_ROUND_MS } from "@shared/rcRace";
import { BASKETBALL, SHOOTOUT_ID, SHOOTOUT_ROUND_MS } from "@shared/basketball";
import { SWAG_ROUND_MS, SWAG_SPRINT, formatSwagAccuracy } from "@shared/swagSprint";
import { DANCE_OFF } from "@shared/danceOff";
import { CARD_EVENT_DURATION_MS, LONG_TABLE_DURATION_MS } from "@shared/cardGames";
import { DUEL, DUEL_SECONDS, DUEL_TITLE, maxDuelRounds, type DuelSeconds } from "@shared/duel";
import { GOLF_ID, GOLF_ROUND_MS, GOLF_TITLE } from "@shared/deskGolf";
import { DESK_GOLF } from "@shared/soloGames";
import { cases, type Scenario } from "@shared/defense";
import { BLACKOUT_MS, blackoutActive, elapsed } from "@shared/blackout";
import { EventLeaderboard, EventScoringTable } from "../ui/EventLeaderboard";
import { countdown, TIMEOUT_SECONDS, TRAINING, type TimeoutSeconds } from "@shared/security";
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

function PlayerActions({ player, busy, onAction, now, positioningPlayers }: {
  positioningPlayers: boolean;
  now: number;
  player: AdminPlayer;
  busy: boolean;
  onAction: (action: AdminAction) => void;
}) {
  const [floor, setFloor] = useState<FloorId | "">("");
  const [seconds, setSeconds] = useState<TimeoutSeconds>(120);
  const [confirming, setConfirming] = useState(false);
  const visit = player.security;
  if (visit) return <div className="admin-transfer admin-security">
    <strong>{visit.escorting ? "On the way" : countdown(visit.endsAt - now)}</strong>
    {!visit.escorting && <span>{visit.completed}/{TRAINING.length} passed</span>}
    <button type="button" disabled={busy} onClick={() =>
      onAction({ action: "release-security", playerId: player.id, startedAt: visit.startedAt })}>Release early</button>
  </div>;
  if (confirming) return <div className="admin-transfer admin-security">
    <select aria-label={`Timeout for ${player.name}`} value={seconds}
      onChange={e => setSeconds(TIMEOUT_SECONDS.find(n => n === Number(e.target.value)) ?? 120)}>
      {TIMEOUT_SECONDS.map(n => <option key={n} value={n}>{n < 60 ? "30 seconds" : n / 60 + " min"}</option>)}
    </select>
    <button type="button" disabled={busy || player.status === "away"} onClick={() => {
      setConfirming(false);
      onAction({ action: "call-security", playerId: player.id, seconds });
    }}>Send guards</button>
    <button type="button" className="admin-secondary" onClick={() => setConfirming(false)}>Cancel</button>
  </div>;
  return (
    <form className="admin-transfer admin-security" onSubmit={(event) => {
      event.preventDefault();
      if (!positioningPlayers && floor !== "") onAction({ action: "move", playerId: player.id, from: player.floor, to: floor });
    }}>
      <FloorSelect label={`Destination for ${player.name}`} value={floor} onChange={setFloor} exclude={player.floor} />
      <button type="submit" aria-label={`Move ${player.name}`} disabled={busy || positioningPlayers || floor === ""}>Move</button>
      <button type="button" className="admin-secondary" disabled={busy || player.status === "away"}
        onClick={() => setConfirming(true)}>Call security</button>
    </form>
  );
}

const viewLabels: Record<AdminView, string> = {
  overview: "Overview",
  blackout: "Blackout",
  "group-games": "Group games",
  "event-standings": "Leaderboard",
  players: "Players",
};

function selectedView(): AdminView {
  const hash = window.location.hash.slice(1);
  return isAdminView(hash) ? hash : "overview";
}

export default function AdminDashboard() {
  const main = useRef<HTMLElement>(null);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [practice, setPractice] = useState(false);
  const [roundCount, setRoundCount] = useState<number>(DUEL.rounds);
  const [seconds, setSeconds] = useState<DuelSeconds>(50);
  const [view, setView] = useState(selectedView);
  const [snapshot, setSnapshot] = useState<AdminSnapshot | null>(null);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [from, setFrom] = useState<FloorId | "">("");
  const [to, setTo] = useState<FloorId | "">("");
  const [feedback, setFeedback] = useState<{ view: AdminView; text: string; failed?: boolean } | null>(null);
  const [scenario,setScenario]=useState<Scenario | "random" | "race">("release");
  const [blackoutPractice, setBlackoutPractice] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [showOfficeActions, setShowOfficeActions] = useState(false);

  useEffect(() => {
    const navigate = () => {
      setView(selectedView());
      setFeedback(null);
    };
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);

  const signedOut = authenticated === false;
  useEffect(() => {
    document.title = viewLabels[view] + " · Event dashboard · This Dot HQ";
    if (signedOut) return;

    // One request at a time. A new view starts fresh, including its validator.
    let pending: AbortController | undefined;
    let timer: number | undefined;
    let etag: string | null = null;
    const stop = () => {
      window.clearTimeout(timer);
      pending?.abort();
    };
    const poll = async () => {
      stop();
      if (document.visibilityState !== "visible") return;
      pending = new AbortController();
      const { signal } = pending;
      try {
        const response = await fetch(`/api/admin/state?view=${view}`, {
          signal, headers: etag ? { "If-None-Match": etag } : {},
        });
        if (signal.aborted) return;
        if (response.status === 401) {
          setAuthenticated(false);
          setSnapshot(null);
          setFeedback(null);
          return;
        }
        if (response.status !== 304) {
          if (!response.ok) throw new Error("The event server is unavailable. Retrying…");
          const next = await response.json() as AdminSnapshot;
          if (signal.aborted || next.view !== view) return;
          etag = response.headers.get("ETag");
          setSnapshot(current => current?.view === view && current.updatedAt > next.updatedAt ? current : next);
          setAuthenticated(true);
        }
        setError(null);
      } catch (cause) {
        if (!signal.aborted) setError(cause instanceof Error ? cause.message : "Could not refresh the event.");
      } finally {
        if (!signal.aborted) timer = window.setTimeout(poll, 2000);
      }
    };
    void poll();
    document.addEventListener("visibilitychange", poll);
    return () => {
      document.removeEventListener("visibilitychange", poll);
      stop();
    };
  }, [view, signedOut, retry]);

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
      setAuthenticated(true);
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
      setSnapshot(null);
      setError(null);
      setFeedback(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (action: AdminAction) => {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/admin/action?view=${view}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      });
      if (response.status === 401) {
        setAuthenticated(false);
        setSnapshot(null);
        setError("Sign in again to manage the event.");
        return;
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not update the event.");
      const next = result.stats as AdminSnapshot;
      setSnapshot(current => current?.view === next.view && current.updatedAt <= next.updatedAt ? next : current);
      setFeedback({ view, text: result.message });
      if (action.action === "announce") setAnnouncement("");
    } catch (cause) {
      setFeedback({ view, text: cause instanceof Error ? cause.message : "Could not update the event.", failed: true });
    } finally {
      setBusy(false);
    }
  };

  if (authenticated !== true)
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
            <button type="button" onClick={() => setRetry(n => n + 1)}>
              Try again
            </button>
          )}
          <a href="/">Back to the event</a>
        </section>
      </main>
    );

  const message = feedback?.view === view && (
    <p className="admin-action-feedback" data-failed={feedback.failed} role={feedback.failed ? "alert" : "status"}>
      {feedback.text}
    </p>
  );

  function renderOverview(stats: AdminSnapshot<"overview">) {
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
    return (
      <section id="overview" className="admin-metrics" aria-label="Event attendance">
        {cards.map((card) => (
          <article className="admin-metric" key={card.label}>
            <h2>{card.label}</h2>
            <strong aria-label={card.label}>{card.value}</strong>
            <p>{card.note}</p>
          </article>
        ))}
      </section>
    );
  }

  function renderBlackout(stats: AdminSnapshot<"blackout">) {
    const round = stats.blackout;
    const minutes = BLACKOUT_MS / 60_000;
    const outage = blackoutActive(round);
    const used = scenario === "race" ? stats.scoredRoundUsed : stats.defenseRoundUsed;
    const scored = !used && !blackoutPractice;
    const objectives = round.objectives;
    const teamCoins = round.scored && objectives
      ? eventRoundCoins("blackout-defense", null, objectives.completed / objectives.total) : 0;
    const ready = round.operators.filter(o => o.ready).length;
    return (
      <section className="admin-panel admin-blackout" id="blackout" aria-label="Operation Blackout">
        <div className="admin-panel-head">
          <div><span className="admin-eyebrow">B1 / DOT-9 · {round.phase.toUpperCase()}</span>
            <h2>Operation Blackout</h2>
            <p>{!outage ? <>
              Triggering ends unfinished games without scoring and closes game lobbies.{" "}
              {scenario === "race" && "Players take the lift to private B1 rooms. "}
              {scenario === "race" && scored && "The first verified recovery wins a personal unicorn. "}
              {scenario !== "race" && scored && <>Each operator earns up to {eventRoundCoinCap("blackout-defense")} coins for team progress. A successful command or cabinet action qualifies. The private race has its own prize round. </>}
              Brief everyone before starting the {minutes}-minute clock.
            </> : round.phase === "briefing" ?
              "Emergency power is on. Brief the team and share the B1 password verbally. Start the clock when you’re ready to unlock the consoles."
              : <>
                {round.scenario ? cases[round.scenario].title : "Private recovery race"} ·{" "}
                <strong>End round</strong> restores the office now and publishes {round.scenario ? "the team report" : "race results"}.
                {objectives && <> {objectives.completed}/{objectives.total} objectives complete.</>}
                {" "}<strong>Cancel blackout</strong> discards the round.
              </>}</p>
          </div>
          <div className="bo-controls">
            {outage ? <>
              <strong>{round.scenario && "Team defense · "}{round.scored ? "Scored" : "Practice"} · {ready}/{stats.online} in B1</strong>
              {round.phase === "briefing" ?
                <button disabled={busy} onClick={() => void runAction({ action:"start-blackout",runId:round.runId })}>Start clock · {minutes} min</button>
                : <>
                  <b>{elapsed(round.endsAt - stats.updatedAt,false)} left</b>
                  <button disabled={busy} className="admin-secondary" onClick={() => void runAction({action:"extend-blackout",runId:round.runId})}>Add 5 minutes</button>
                  <button disabled={busy} onClick={() => void runAction({action:"end-blackout",runId:round.runId})}>End round</button>
                </>}
              <button className="admin-secondary" disabled={busy} onClick={() => {
                if (window.confirm("Cancel Blackout and discard all times without awarding prizes?"))
                  void runAction({action:"cancel-blackout",runId:round.runId});
              }}>Cancel blackout</button>
            </> : <>
              <select aria-label="Blackout mode" disabled={busy} value={scenario} onChange={e=>setScenario(e.target.value as typeof scenario)}>
                <optgroup label="Team defense">{Object.entries(cases).map(([id,def])=><option key={id} value={id}>{def.title} · {def.level}</option>)}
                <option value="random">Random incident</option></optgroup>
                <option value="race">Private recovery race</option>
              </select>
              <label className="admin-practice-toggle"><input type="checkbox" disabled={used || busy}
                checked={!scored} onChange={e => setBlackoutPractice(e.target.checked)} />Practice {used && "· scored round used"}</label>
              <button disabled={busy || !stats.canPrepare} onClick={() => void runAction({action:"trigger-blackout",scenario:scenario==="race"?undefined:scenario,scored})}>Trigger blackout</button>
            </>}
          </div>
        </div>
        {outage && <div className="bo-tracker">{round.operators.map((o,i) =>
          <div key={i}><strong>{o.name}</strong><span>{!o.online ? "Away" : o.ready ? "In B1" : "Upstairs"}</span>
            {round.scenario && objectives ? <>
              <span>{o.participating ? "Participating" : "No action yet"}</span>
              <span>{round.scored ? (o.participating ? teamCoins : 0) + " coins so far" : "Practice"}</span>
            </> : <>
              <progress max={6} value={o.progress} aria-label={o.name + " recovery"} />
              <span>{o.time !== null ? elapsed(o.time) : o.progress + "/6"}</span>
            </>}</div>)}</div>}
        {round.report && <p>Team score <strong>{round.report.total}/100</strong>
          {round.objectives && <> · {round.objectives.completed}/{round.objectives.total} objectives</>}
          {round.scored ? <> · <strong>+{round.results[0].coins} coins each</strong> ({round.results.map(r => r.name).join(", ")})</> : " · No coins awarded"}
          {" · "}{round.report.summary}</p>}
        {round.phase === "results" && !round.report && <div className="bo-tracker">{round.results.map((r,i) =>
          <div key={i}><strong>{r.place ?? "—"} · {r.name}{r.place === 1 && round.unicornAwarded && " 🦄"}</strong><span>{r.time ? elapsed(r.time) : "Unfinished"}</span>
            <span>{r.progress}/6</span><span>+{r.coins} coins</span></div>)}</div>}
        {message}
      </section>
    );
  }

  function renderGroupGames(stats: AdminSnapshot<"group-games">) {
    const lobby = stats.hostedLobby;
    const race = lobby ? null : stats.rcRace;
    const lastWinner = stats.rcResults?.standings.find((row) => row.place === 1);
    const shootout = lobby ? null : stats.shootout;
    const topShooters = stats.shootoutResults?.standings.filter((row) => row.place === 1) ?? [];
    const swagSprint = lobby ? null : stats.swagSprint;
    const topPackers = stats.swagResults?.standings.filter((row) => row.place === 1) ?? [];
    const danceOff = lobby ? null : stats.danceOff;
    const danceWinner = stats.danceResults?.standings.find(row => row.id === stats.danceResults?.winnerId);
    const cardEvent = lobby ? null : stats.cardEvent;
    const cardWinners = stats.cardEventResults?.tables.flatMap(({ standings }) => standings.filter((row) => row.place === 1));
    const cardWinnerNames = cardWinners?.map(({ name }) => name) ?? [];
    const cardWinnerLabel = cardWinnerNames.length > 4
      ? `${cardWinnerNames.slice(0, 3).join(", ")} + ${cardWinnerNames.length - 3} more`
      : cardWinnerNames.join(", ");
    const golf = lobby ? null : stats.groupGolf;
    const golfWinners = stats.golfResults?.standings.filter(({ place }) => place === 1) ?? [];
    const duel = cardEvent?.duel;
    const duelResults = stats.cardEventResults?.format === "duel" ? stats.cardEventResults : null;
    const roundLimit = maxDuelRounds(stats.online >= 2 ? stats.online : stats.capacity);
    const rounds = Math.min(roundLimit, lobby?.duel?.rounds ?? roundCount);
    const duelSeconds = lobby?.duel?.seconds ?? seconds;
    const duration = rounds * (duelSeconds + DUEL.pickMs / 1000);
    const canPrepareGame = !stats.blackoutActive && !busy && !lobby && !race && !shootout && !swagSprint && !danceOff && !cardEvent && !golf;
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
            {lobby.title ?? EVENT_GAMES[game]} · {stats.online} in position{enoughPlayers ? "" : ` · ${minimum} required`} · {lobby.scored ? "Scored" : "Practice"}
          </span>
          <button type="button" disabled={busy || !enoughPlayers}
            onClick={() => void runAction({ action: "start-game", lobbyId: lobby.id })}>Start game</button>
          <button type="button" className="admin-secondary" disabled={busy}
            onClick={() => void runAction({ action: "cancel-game", lobbyId: lobby.id })}>Cancel game</button>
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
      <section className="admin-panel admin-race" id="group-games" aria-label="Group games">
        <div className="admin-game-setup">
          <label className="admin-practice-toggle">
            <input type="checkbox" checked={lobby ? !lobby.scored : practice} disabled={busy || Boolean(lobby)}
              onChange={(event) => setPractice(event.target.checked)} />
            Start hosted games as practice
          </label>
          <p>Prepare ends other activities and puts everyone in position. Start game begins the countdown.</p>
        </div>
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
            <h2>Dance-off</h2>
            <p>Bring everyone to Floor 9 for {DANCE_OFF.noteCount} steps at {DANCE_OFF.bpm} BPM. Only a scored hosted win earns Santa’s reindeer.</p>
            <p>Local and hosted rounds share the prize coin limit. At least two dancers must attempt a step for prizes.</p>
            {stats.danceResults && <p>{danceWinner
              ? `Last winner · ${danceWinner.name} · ${danceWinner.score} points`
              : "No scored steps in the last Dance-off."}</p>}
            <label className="admin-practice-toggle admin-local-dance">
              <input type="checkbox" checked={stats.localDanceEnabled} disabled={busy} aria-describedby="local-dance-help"
                onChange={event => void runAction({ action: "set-local-dance", enabled: event.target.checked })} />
              Allow player-started Dance-offs
            </label>
            <p id="local-dance-help">Turning this off cancels any player-started round without scoring. Hosted rounds stay available.</p>
          </div>
          {danceOff ? (
            <div className="admin-race-controls">
              <span className="admin-player-status" role="status">
                {danceOff.phase === "countdown" ? "Starting" : "In progress"}
                {" · "}{danceOff.players} {danceOff.players === 1 ? "dancer" : "dancers"}
              </span>
              <button type="button" className="admin-secondary" disabled={busy}
                onClick={() => void runAction({ action: "end-dance", roundId: danceOff.id })}>End Dance-off</button>
            </div>
          ) : gameSetup("dance-off")}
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
              {lobby?.duel && <p>The tutorial opens automatically. Players can skip it or practice until you start the game.</p>}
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
        {message}
      </section>
    );
  }

  function renderLeaderboard(stats: AdminSnapshot<"event-standings">) {
    return (
      <section className="admin-panel admin-event-board" id="event-standings" aria-labelledby="event-standings-title">
        <div className="admin-panel-head">
          <div>
            <h2 id="event-standings-title">Event leaderboard</h2>
            <p>Ranked by prize coins from scored rounds. Hosted games switch to practice once their scored rounds are complete. Scored winners earn a unicorn in Operation Blackout or a reindeer in a hosted Dance-off.</p>
          </div>
        </div>
        <EventLeaderboard standings={stats.eventStandings ?? []} />
        <EventScoringTable scoring={stats.eventScoring} busy={busy}
          onScoreNext={(game, enabled) => void runAction({ action: "score-next", game, enabled })} />
        {message}
      </section>
    );
  }

  function renderPlayers(stats: AdminSnapshot<"players">) {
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
    const { blackoutActive: outage, gatheringBlocked, positioningPlayers, announcementQueued } = stats;
    const online = stats.players.some(player => !player.security && player.status !== "away");
    const onSourceFloor = stats.players.filter((player) => !player.security && player.floor === from).length;
    return (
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
        <button type="button" className="admin-office-toggle" aria-controls="office-actions"
          aria-expanded={showOfficeActions} onClick={() => setShowOfficeActions(open => !open)}>
          Office-wide actions
        </button>
        <div className="admin-floor-controls" id="office-actions">
          <form className="admin-transfer admin-bulk-transfer" onSubmit={(event) => {
            event.preventDefault();
            if (!positioningPlayers && from !== "" && to !== "") void runAction({ action: "move", from, to });
          }}>
            <strong>{positioningPlayers ? "Moves paused until play begins" : "Move everyone on a floor"}</strong>
            <label>From <FloorSelect label="Source floor" value={from} onChange={(floor) => {
              setFrom(floor);
              if (to === floor) setTo("");
            }} /></label>
            <label>To <FloorSelect label="Destination floor" value={to} onChange={setTo} exclude={from} /></label>
            <button type="submit" disabled={busy || positioningPlayers || to === "" || onSourceFloor === 0}>
              Move {from === "" ? "players" : `${onSourceFloor} ${onSourceFloor === 1 ? "player" : "players"}`}
            </button>
          </form>
          <form className="admin-transfer admin-announce" onSubmit={(event) => {
            event.preventDefault();
            const text = announcement.trim();
            if (text) void runAction({ action: "announce", text });
          }}>
            <strong>{outage ? "Announce during blackout" : "Announce to the office"}</strong>
            <input aria-label="Announcement" value={announcement} maxLength={160}
              placeholder="Game 2 starts in five minutes." disabled={busy}
              onChange={(event) => setAnnouncement(event.target.value)} />
            {outage ? <>
              <button type="submit" disabled={busy || !announcement.trim() || announcementQueued}>
                {announcementQueued ? "1 queued" : "Queue for recovery"}
              </button>
              <button type="button" className="admin-secondary" disabled={busy || !announcement.trim()}
                onClick={() => void runAction({ action: "announce", text: announcement.trim(), priority: true })}>
                Send now
              </button>
              <span className="admin-broadcast-hint">Send now reaches everyone immediately. One queued message can follow when service returns.</span>
            </> : <button type="submit" disabled={busy || !announcement.trim()}>Send</button>}
          </form>
          <button type="button" className="admin-secondary admin-gather" disabled={busy || !online || gatheringBlocked}
            title={gatheringBlocked ? "End the active activity before gathering everyone." : undefined}
            onClick={() => void runAction({ action: "gather" })}>
            Gather everyone at reception
          </button>
        </div>
        {message}
        <div className="admin-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Player</th>
                <th>Status</th>
                <th>Location</th>
                <th>Activity</th>
                <th>Joined</th>
                <th>Player actions</th>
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
                  <td data-label="Location">{player.security && !player.security.escorting ? "Security room" : floorLabel(player.floor)}</td>
                  <td data-label="Activity">{player.activity}</td>
                  <td data-label="Joined">
                    {new Date(player.joinedAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </td>
                  <td>
                    <PlayerActions positioningPlayers={positioningPlayers} now={stats.updatedAt} key={player.floor} player={player} busy={busy} onAction={(action) => void runAction(action)} />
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
    );
  }

  function renderView() {
    if (snapshot?.view !== view) return error ? null : <p role="status">Loading {viewLabels[view]}…</p>;
    switch (snapshot.view) {
      case "overview": return renderOverview(snapshot);
      case "blackout": return renderBlackout(snapshot);
      case "group-games": return renderGroupGames(snapshot);
      case "event-standings": return renderLeaderboard(snapshot);
      case "players": return renderPlayers(snapshot);
    }
  }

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
          {ADMIN_VIEWS.map(id => (
            <a key={id} href={`#${id}`} aria-current={view === id ? "page" : undefined}
              onClick={event => {
                if (view !== id || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                // Re-selecting the active link should include its page heading.
                event.preventDefault();
                main.current?.scrollTo(0, 0);
              }}>
              {viewLabels[id]}
            </a>
          ))}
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
      <main className="admin-main" ref={main} key={view}>
        <header className="admin-header">
          <div>
            <span className="admin-eyebrow">THIS DOT HQ</span>
            <h1>{view === "overview" ? "Event overview" : viewLabels[view]}</h1>
            {view === "overview" && <p>A little office. Your whole team.</p>}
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
        {renderView()}
      </main>
    </div>
  );
}
