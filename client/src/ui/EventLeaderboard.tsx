import { Fragment, useEffect, useRef, useState } from "react";
import { EVENT_GAMES, EVENT_GAME_IDS, EVENT_SCORED_ROUNDS, EVENT_TOTAL_COIN_BUDGET, LOCAL_SCORED_GAMES,
  eventGameCoinBudget, eventRoundCoinRange, formatEventScore, type EventScoring, type EventStanding, type LocalScoredGame } from "@shared/eventStandings";
import { rcPlace } from "@shared/rcRace";
import { PERSONAL_MOUNTS } from "@shared/personalMounts";
import { selectSelf, useGame } from "../store";
import { CloseIcon, CoinIcon } from "./icons";
import "./eventLeaderboard.css";

function PlayerPerformance({ player }: { player: EventStanding }) {
  return (
    <div className="event-performance">
      {EVENT_GAME_IDS.map((game) => {
        const record = player.games[game];
        if (!record) return null;
        return (
          <section className="event-game-record" key={game} aria-label={EVENT_GAMES[game]}>
            <div className="event-game-heading">
              <h4>{EVENT_GAMES[game]}</h4>
              <strong>{(record.prizeCoins ?? 0).toLocaleString()} prize coins</strong>
            </div>
            {record.rounds > 0 && (
              <p>{record.rounds} {record.rounds === 1 ? "round" : "rounds"} · {record.wins} {record.wins === 1 ? "win" : "wins"}
                {record.best !== null && ` · Best ${formatEventScore(game, record.best)}`}
              </p>
            )}
            {record.coins > (record.prizeCoins ?? 0) &&
              <p>{(record.coins - (record.prizeCoins ?? 0)).toLocaleString()} coins from earlier scoring</p>}
            {record.recent.length > 0 && (
              <ol className="event-recent" aria-label={`Recent ${EVENT_GAMES[game]} results`}>
                {record.recent.map((result, index) => (
                  <li key={`${result.endedAt}-${index}`}>
                    <span>
                      {result.place !== null && <strong>{rcPlace(result.place)} · </strong>}
                      {result.score !== null && <>{formatEventScore(game, result.score)} · </>}
                      {result.detail}{result.scored === false && " · Unscored"}
                      {result.prizeCoins !== undefined && ` · ${result.coins} coins originally awarded`}
                    </span>
                    <span>{result.prizeCoins === undefined ? `${result.coins ? "+" : ""}${result.coins} coins` : `+${result.prizeCoins} prize coins`}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        );
      })}
      {Object.keys(player.games).length === 0 && <p>No competitive rounds recorded yet.</p>}
    </div>
  );
}

export function EventScoringTable({ scoring, onScoreNext, busy }: {
  scoring?: EventScoring;
  onScoreNext?: (game: LocalScoredGame, enabled: boolean) => void;
  busy?: boolean;
}) {
  return <details className="event-scoring">
    <summary>Scoring and round limits</summary>
    <p>Each player can earn up to {EVENT_TOTAL_COIN_BUDGET} prize coins across the event. The placement ranges include the performance bonus for one scored round.</p>
    <p>Win a scored Operation Blackout race for a unicorn and one extra coin. Win a scored Dance-off hosted by an admin for a reindeer. Camel Crossing awards a camel for three crossings in one run.</p>
    <div className="event-board-scroll" tabIndex={0} role="region" aria-label="Multiplayer payout table">
      <table className="event-board event-scoring-table">
        <thead><tr><th scope="col">Game</th><th scope="col">Rounds scored</th><th scope="col">Game cap</th><th scope="col">1st</th>
          <th scope="col">2nd</th><th scope="col">3rd</th><th scope="col">4th+</th>{onScoreNext && <th scope="col">Next local round</th>}</tr></thead>
        <tbody>{EVENT_GAME_IDS.map((game) => {
          const used = scoring?.used[game] ?? 0;
          const limit = EVENT_SCORED_ROUNDS[game];
          const local = LOCAL_SCORED_GAMES.find((id) => id === game);
          const armed = local ? scoring?.armed.includes(local) : false;
          return <tr key={game}>
            <th scope="row">{EVENT_GAMES[game]}</th><td>{used} / {limit}</td><td>{eventGameCoinBudget(game)}</td>
            {game === "blackout-defense"
              ? <td colSpan={4}>Team progress · equal payout per operator</td>
              : [1, 2, 3, 4].map((place) => <td key={place}>{eventRoundCoinRange(game, place)}</td>)}
            {onScoreNext && <td>{local && (used >= limit ? "Complete" :
              <button type="button" className="secondary-button" disabled={busy} onClick={() => onScoreNext(local, !armed)}>
                {armed ? `Make next ${EVENT_GAMES[game]} practice` : `Score next ${EVENT_GAMES[game]}`}
              </button>)}</td>}
          </tr>;
        })}</tbody>
      </table>
    </div>
  </details>;
}

export function EventLeaderboard({ standings, self }: { standings: EventStanding[]; self?: string }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  if (!standings.length) return <p className="event-board-empty">Players appear here as they join the event.</p>;
  return (
    <div className="event-board-scroll">
      <table className="event-board" aria-label="Event coin standings">
        <thead>
          <tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Scored rounds</th><th scope="col">Prize coins</th></tr>
        </thead>
        <tbody>
          {standings.map((player) => (
            <Fragment key={player.id}>
              <tr data-leading={player.place === 1} data-self={player.id === self}>
                <td>{player.place ?? "—"}</td>
                <th scope="row">
                  <button type="button" aria-expanded={expanded === player.id}
                    onClick={() => setExpanded(expanded === player.id ? null : player.id)}>
                    {player.name}{player.id === self && <small> You</small>}
                  </button>
                  {player.trophies?.length ? (
                    <span className="event-trophies" aria-label={`Mounts owned: ${player.trophies.join(", ")}`}>
                      {player.trophies.map((kind) => (
                        <span key={kind} title={`Owns a ${kind}`} aria-label={`Owns a ${kind}`}>
                          {PERSONAL_MOUNTS[kind].icon}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </th>
                <td>{player.scoredRounds ?? 0}</td>
                <td>{(player.prizeCoins ?? 0).toLocaleString()}</td>
              </tr>
              {expanded === player.id && (
                <tr><td colSpan={4} className="event-board-details"><PlayerPerformance player={player} /></td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EventCoinBadge() {
  const coins = useGame((state) => selectSelf(state)?.eventCoins ?? 0);
  const setScoreboard = useGame((state) => state.setScoreboard);
  const count = coins.toLocaleString();
  return (
    <button type="button" className="event-coin-hud" aria-label={`Event leaderboard, ${count} coins`}
      onClick={() => setScoreboard("event")}>
      <CoinIcon size={17} />
      <span><strong>{count}</strong> coins</span>
    </button>
  );
}

export function EventLeaderboardDialog() {
  const open = useGame((state) => state.scoreboard === "event");
  const setScoreboard = useGame((state) => state.setScoreboard);
  const standings = useGame((state) => state.view?.eventStandings);
  const scoring = useGame((state) => state.view?.eventScoring);
  const self = useGame((state) => selectSelf(state)?.eventStandingId);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  if (!open) return null;
  return (
    <dialog ref={dialog} className="elevator-panel world-panel event-board-dialog" aria-labelledby="event-board-title"
      onCancel={(event) => { event.preventDefault(); setScoreboard(null); }}>
      <header className="elevator-header">
        <div><span className="eyebrow">This Dot HQ</span><h2 id="event-board-title">Event leaderboard</h2></div>
        <button type="button" className="icon-button ghost" aria-label="Close leaderboard" onClick={() => setScoreboard(null)}>
          <CloseIcon size={18} />
        </button>
      </header>
      <div className="event-board-content">
        <p>Ranked by prize coins from scored multiplayer rounds. Select a player to see their results.</p>
        <EventLeaderboard standings={standings ?? []} self={self} />
        <EventScoringTable scoring={scoring} />
      </div>
    </dialog>
  );
}
