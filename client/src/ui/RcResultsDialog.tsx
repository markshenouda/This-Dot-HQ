import { useEffect, useRef, type ReactNode } from "react";
import { BASKETBALL, SHOOTOUT_ID, type ShootoutResults } from "@shared/basketball";
import { formatRcTime, RC_BONUS_BUMP_LIMIT, RC_LAPS, rcPlace, type RcRaceResults } from "@shared/rcRace";
import { formatSwagAccuracy, type GroupSwagResults } from "@shared/swagSprint";
import { DANCE_OFF } from "@shared/danceOff";
import { CARD_EVENT_TITLE, type CardEventResults } from "@shared/cardGames";
import { GOLF_ID, GOLF_MAX_STROKES, GOLF_TITLE, type GroupGolfResults } from "@shared/deskGolf";
import { EVENT_PERFORMANCE_BONUS, EVENT_SCORED_ROUNDS, eventRoundCoinCap, eventRoundCoinRange, type EventGameId } from "@shared/eventStandings";
import { selectSelf, useGame } from "../store";
import { CloseIcon, CoinIcon } from "./icons";
import "./rcResults.css";

const resultLabels: Record<RcRaceResults["reason"], string> = {
  completed: "Race complete",
  "time-limit": "Time limit reached",
  "host-ended": "The host ended the race",
  abandoned: "All racers withdrew",
};

function MatchResultsDialog({ title, game, status, scored, headline, children }: {
  title: string;
  game: string;
  status?: string;
  scored?: boolean;
  headline: string;
  children: ReactNode;
}) {
  const setScoreboard = useGame((state) => state.setScoreboard);
  const coins = useGame((state) => selectSelf(state)?.eventCoins ?? 0);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="elevator-panel world-panel rc-results-panel" aria-labelledby="match-results-title"
      onCancel={(event) => { event.preventDefault(); setScoreboard(null); }}>
      <header className="elevator-header">
        <div>
          <span className="eyebrow">{game}</span>
          <h2 id="match-results-title">{title}</h2>
        </div>
        <button type="button" className="icon-button ghost" aria-label="Close leaderboard" onClick={() => setScoreboard(null)}>
          <CloseIcon size={18} />
        </button>
      </header>
      <div className="rc-results-content">
        <div className="rc-results-summary">
          <div>
            {status && <small>{status}{scored === undefined ? "" : scored ? " · Scored round" : " · Practice round"}</small>}
            <p>{headline}</p>
          </div>
          <div className="rc-coin-balance">
            <CoinIcon size={20} />
            <div><small>Event balance</small><strong>{coins.toLocaleString()} coins</strong></div>
          </div>
        </div>
        {children}
        <button type="button" className="secondary-button rc-event-link" onClick={() => setScoreboard("event")}>
          View event leaderboard
        </button>
      </div>
    </dialog>
  );
}

function PayoutRanges({ game }: { game: EventGameId }) {
  return <p>Prize coins per scored round. First {eventRoundCoinRange(game, 1)}, second {eventRoundCoinRange(game, 2)},
    third {eventRoundCoinRange(game, 3)}, and fourth or lower {eventRoundCoinRange(game, 4)}.</p>;
}

export function RcResultsDialog() {
  const open = useGame((state) => state.scoreboard === "race");
  const results = useGame((state) => state.view?.rcResults);
  const selfId = useGame((state) => state.selfId);
  if (!open) return null;
  const winner = results?.standings.find((row) => row.place === 1);
  return (
    <MatchResultsDialog title="RC leaderboard" game="Group RC Grand Prix" status={results ? resultLabels[results.reason] : undefined} scored={results?.scored}
      headline={winner ? `${winner.name} wins!` : results ? "No finishers this race" : "No completed races yet"}>
      {results && (
        <div className="rc-result-table-wrap">
          <table className="rc-result-table" aria-label="Final race standings">
            <thead><tr><th scope="col">Place</th><th scope="col">Racer</th><th scope="col">Finish</th><th scope="col">Bumps</th><th scope="col">Coins</th></tr></thead>
            <tbody>
              {results.standings.map((row) => (
                <tr key={row.id} className={row.place === 1 ? "is-winner" : undefined}>
                  <td>{row.place ? rcPlace(row.place) : "—"}</td>
                  <th scope="row">{row.name}{row.id === selfId && <small> You</small>}</th>
                  <td>{row.timeMs === null
                    ? <>{row.withdrew ? "Withdrew" : "DNF"}<small>{row.laps} / {RC_LAPS} laps</small></>
                    : formatRcTime(row.timeMs / 1000)}</td>
                  <td>{row.bumps}</td>
                  <td>{row.coins ? `+${row.coins}` : "0"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {results?.competitive === false && <p className="rc-race-eligibility">Two racers must drive to earn event coins.</p>}
      <details className="rc-reward-rules">
        <summary>How race coins work</summary>
        <PayoutRanges game="rc-race" />
        <p>Finish all {RC_LAPS} laps to earn coins. A clean finish adds {EVENT_PERFORMANCE_BONUS} coins. Each of the first {RC_BONUS_BUMP_LIMIT} bumps takes {EVENT_PERFORMANCE_BONUS / RC_BONUS_BUMP_LIMIT} off that bonus.</p>
      </details>
    </MatchResultsDialog>
  );
}

const shootoutLabels: Record<ShootoutResults["reason"], string> = {
  complete: "All shots complete",
  "time-limit": "Time limit reached",
  "host-ended": "The host ended the shootout",
  abandoned: "All players withdrew",
};

export function ShootoutResultsDialog() {
  const open = useGame((state) => state.scoreboard === "shootout");
  const results = useGame((state) => state.view?.shootoutResults);
  const selfId = useGame((state) => state.selfId);
  if (!open) return null;
  const winners = results?.standings.filter((row) => row.place === 1).map((row) => row.name) ?? [];
  const headline = winners.length > 1 ? `${winners.join(" & ")} tie for first` : winners.length === 1 ?
    `${winners[0]} wins!` : results ? "No ranked baskets this round" : "No completed shootouts yet";
  return (
    <MatchResultsDialog title="Shootout results" game="Basketball Shootout" status={results ? shootoutLabels[results.reason] : undefined} scored={results?.scored}
      headline={headline}>
      {results && (
        <div className="rc-result-table-wrap">
          <table className="rc-result-table" aria-label="Final shootout standings">
            <thead><tr><th scope="col">Place</th><th scope="col">Player</th><th scope="col">Baskets</th><th scope="col">Last basket</th><th scope="col">Coins</th></tr></thead>
            <tbody>
              {results.standings.map((row) => (
                <tr key={row.id} className={row.place === 1 ? "is-winner" : undefined}>
                  <td>{row.place ? rcPlace(row.place) : "—"}</td>
                  <th scope="row">{row.name}{row.id === selfId && <small>You</small>}{row.withdrew && <small>Withdrew</small>}</th>
                  <td>{row.baskets} / {BASKETBALL.shots.length}<small>{row.attempts} taken</small></td>
                  <td>{row.lastBasketMs === null ? "—" : formatRcTime(row.lastBasketMs / 1000)}</td>
                  <td>{row.coins ? `+${row.coins}` : "0"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {results?.competitive === false && <p className="rc-race-eligibility">Two players must take a shot to earn event coins.</p>}
      <details className="rc-reward-rules">
        <summary>How shootout scores and coins work</summary>
        <p>The most baskets wins. If scores tie, the earlier last basket takes the higher place.</p>
        <PayoutRanges game={SHOOTOUT_ID} />
        <p>The performance bonus depends on baskets made. One scored shootout is worth up to {eventRoundCoinCap(SHOOTOUT_ID)} coins.</p>
      </details>
    </MatchResultsDialog>
  );
}

export function DanceResultsDialog() {
  const open = useGame(state => state.scoreboard === "dance-off");
  const results = useGame(state => state.view?.danceResults);
  const selfId = useGame(state => state.selfId);
  if (!open || !results) return null;
  const winner = results.standings.find(row => row.id === results.winnerId);
  return (
    <MatchResultsDialog title="Dance-off results" game="Floor 9" status="Round complete" scored={results.scored}
      headline={winner ? `${winner.name} wins the disco crown for 2 minutes${results.reindeerAwarded ? " and Santa’s reindeer to keep" : ""}!` : "No scored steps this round"}>
      <div className="rc-result-table-wrap">
        <table className="rc-result-table" aria-label="Final Dance-off standings">
          <thead><tr><th scope="col">Place</th><th scope="col">Dancer</th><th scope="col">Points</th>
            <th scope="col">Hits</th><th scope="col">Best combo</th><th scope="col">Coins</th></tr></thead>
          <tbody>{results.standings.map((row, index) => (
            <tr key={row.id} className={row.id === results.winnerId ? "is-winner" : undefined}>
              <td>{row.score && !row.forfeited ? rcPlace(index + 1) : "—"}</td>
              <th scope="row">{row.name}{row.id === selfId && <small>You</small>}{row.forfeited && <small>Withdrew</small>}</th>
              <td>{row.score}</td><td>{row.hits} / {DANCE_OFF.noteCount}</td><td>{row.bestCombo}</td>
              <td>{row.coins ? `+${row.coins}` : "0"}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </MatchResultsDialog>
  );
}

const swagLabels: Record<GroupSwagResults["reason"], string> = {
  complete: "Packing complete",
  "time-limit": "Time limit reached",
  "host-ended": "The host ended the sprint",
  abandoned: "All packers withdrew",
};

export function SwagResultsDialog() {
  const open = useGame((state) => state.scoreboard === "swag");
  const results = useGame((state) => state.view?.swagResults);
  const selfId = useGame((state) => state.selfId);
  if (!open) return null;
  const winners = results?.standings.filter((row) => row.place === 1).map((row) => row.name) ?? [];
  const headline = winners.length > 1 ? `${winners.join(" & ")} tie for first` :
    winners.length === 1 ? `${winners[0]} wins!` : results ? "No finishers this sprint" : "No completed sprints yet";
  return (
    <MatchResultsDialog title="Swag Sprint results" game="Swag Box Sprint" status={results ? swagLabels[results.reason] : undefined} scored={results?.scored}
      headline={headline}>
      {results && (
        <div className="rc-result-table-wrap">
          <table className="rc-result-table" aria-label="Final Swag Sprint standings">
            <thead><tr><th scope="col">Place</th><th scope="col">Player</th><th scope="col">Accuracy</th><th scope="col">Finish</th><th scope="col">Coins</th></tr></thead>
            <tbody>
              {results.standings.map((row) => (
                <tr key={row.id} className={row.place === 1 ? "is-winner" : undefined}>
                  <td>{row.place ? rcPlace(row.place) : "—"}</td>
                  <th scope="row">{row.name}{row.id === selfId && <small>You</small>}</th>
                  <td>{formatSwagAccuracy(row.accuracy)}</td>
                  <td>{row.timeMs === null
                    ? <>{row.withdrew ? "Withdrew" : "DNF"}<small>{row.shipped}/{results.totalOrders} shipped</small></>
                    : formatRcTime(row.timeMs / 1000)}</td>
                  <td>{row.coins ? `+${row.coins}` : "0"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {results?.competitive === false && <p className="rc-race-eligibility">Two players must ship items to earn event coins.</p>}
      <details className="rc-reward-rules">
        <summary>How sprint scores and coins work</summary>
        <p>Finish the batch to place. Accuracy ranks first, and the faster finish breaks a tie.</p>
        <PayoutRanges game="swag-sprint" />
        <p>Up to {EVENT_SCORED_ROUNDS["swag-sprint"]} sprints count, worth up to {eventRoundCoinCap("swag-sprint")} coins each. Packing accuracy determines the performance bonus.</p>
      </details>
    </MatchResultsDialog>
  );
}

const cardEventLabels: Record<CardEventResults["reason"], string> = {
  complete: "Event complete",
  "time-limit": "Time limit reached",
  "host-ended": "The host ended the event",
  "not-enough-players": "Dot Bluff needs three online players",
};

export function CardEventResultsDialog() {
  const open = useGame((state) => state.scoreboard === "card-event");
  const results = useGame((state) => state.view?.cardEventResults);
  const selfId = useGame((state) => state.selfId);
  if (!open) return null;
  const tables = results?.tables ?? [];
  const longTable = results?.format === "long-table";
  const title = results?.title ?? CARD_EVENT_TITLE;
  if (results?.format === "duel") {
    const rows = results.tables[0]?.standings ?? [];
    const winners = rows.filter(row => row.place === 1).map(row => row.name);
    const completed = results.duelRounds ?? 0;
    const status = results.reason === "not-enough-players" ? "Fewer than two players remain" : cardEventLabels[results.reason];
    return <MatchResultsDialog title="Dot Clash Duel results" game={title} status={status} scored={results.scored}
      headline={winners.length ? `${winners.join(" & ")} · 1st place` : "No ranked finishers"}>
      <section className="card-event-result">
        <h3>Final standings · {completed} completed {completed === 1 ? "round" : "rounds"}</h3>
        <div className="rc-result-table-wrap">
          <table className="rc-result-table" aria-label="Dot Clash Duel standings">
            <thead><tr><th>Place</th><th>Player</th><th>W–D–L</th><th>HP +/−</th><th>Pts</th><th>Coins</th></tr></thead>
            <tbody>{rows.map(({id,name,place,left,duel,score,coins}) => <tr key={id} className={place === 1 ? "is-winner" : undefined}>
              <td>{place ? rcPlace(place) : "—"}</td>
              <th scope="row">{name}{id === selfId && <small>You</small>}{left && <small>Left</small>}
                {!!duel?.rests && <small>Rest +{duel.rests}</small>}</th>
              <td>{duel && `${duel.wins}–${duel.draws}–${duel.losses}`}</td>
              <td>{duel?.margin}</td><td>{score}</td><td>{coins ? `+${coins}` : "0"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </section>
      <details className="rc-reward-rules">
        <summary>How tournament scoring works</summary>
        <p>Win 2 points, draw or rest 1, loss 0. Only completed rounds count. Ties use total HP difference, then wins. Exact ties share a place.</p>
        <PayoutRanges game="dot-clash" />
        <p>This tournament shares one prize slot with Dot Clash. Play a move to qualify. At least two active competitors are required.</p>
      </details>
    </MatchResultsDialog>;
  }
  const hasWinners = tables.some(({ standings }) => standings.some(({ place }) => place === 1));
  const longWinners = longTable ? (tables[0]?.standings ?? []).filter((row) => row.place === 1).map(({ name }) => name) : [];
  const longWinnerLabel = longWinners.length > 4
    ? `${longWinners.slice(0, 3).join(", ")} + ${longWinners.length - 3} more`
    : longWinners.join(" & ");
  const status = results
    ? results.reason === "not-enough-players" && longTable
      ? "The Long Table needs three online players"
      : cardEventLabels[results.reason]
    : undefined;
  return <MatchResultsDialog title={longTable ? "The Long Table results" : "Dot Bluff results"} game={title} status={status} scored={results?.scored}
    headline={hasWinners
      ? longTable
        ? `${longWinnerLabel} ${longWinners.length === 1 ? "wins" : "win"} The Long Table`
        : "Table winners"
      : "No ranked finishers"}>
    {longTable ? tables.map(({ finished, standings }) => {
      const winners = standings.filter((row) => row.place === 1).map(({ name }) => name);
      const winnerLabel = winners.length > 4
        ? `${winners.slice(0, 3).join(", ")} + ${winners.length - 3} more`
        : winners.join(" & ");
      return <section key="long-table" className="card-event-result" aria-label="The Long Table results">
        <h3>Final standings{winners.length ? ` · ${winnerLabel}` : finished ? " · No ranked finishers" : " · Time limit"}</h3>
        <div className="rc-result-table-wrap">
          <table className="rc-result-table" aria-label="The Long Table standings">
            <thead><tr><th scope="col">Place</th><th scope="col">Player</th><th scope="col">Points</th><th scope="col">Coins</th></tr></thead>
            <tbody>{standings.map(({ id, name, score, place, coins, left }) =>
              <tr key={id} className={place === 1 ? "is-winner" : undefined}>
                <td>{place ? rcPlace(place) : "—"}</td>
                <th scope="row">{name}{id === selfId && <small>You</small>}{left && <small>Left event</small>}</th>
                <td>{score}</td><td>{coins ? `+${coins}` : "0"}</td>
              </tr>)}</tbody>
          </table>
        </div>
      </section>;
    }) : tables.map(({ number, finished, standings }) => {
      const winners = standings.filter((row) => row.place === 1).map(({ name }) => name);
      return <section key={number} className="card-event-result" aria-label={`Table ${number} results`}>
        <h3>Table {number}{winners.length ? ` · ${winners.join(" & ")}` : finished ? " · No ranked finishers" : " · Ended early"}</h3>
        <div className="rc-result-table-wrap">
          <table className="rc-result-table" aria-label={`Dot Bluff table ${number} standings`}>
            <thead><tr><th scope="col">Place</th><th scope="col">Player</th><th scope="col">Points</th><th scope="col">Coins</th></tr></thead>
            <tbody>{standings.map(({ id, name, score, place, coins, left }) =>
              <tr key={id} className={place === 1 ? "is-winner" : undefined}>
                <td>{place ? rcPlace(place) : "—"}</td>
                <th scope="row">{name}{id === selfId && <small>You</small>}{left && <small>Left event</small>}</th>
                <td>{score}</td><td>{coins ? `+${coins}` : "0"}</td>
              </tr>)}</tbody>
          </table>
        </div>
      </section>;
    })}
    <details className="rc-reward-rules">
      <summary>How {longTable ? "The Long Table" : "Dot Bluff"} coins work</summary>
      <PayoutRanges game="dot-bluff" />
      <p>Up to {EVENT_SCORED_ROUNDS["dot-bluff"]} {longTable ? "Long Table rounds" : "matches"} count. The winner earns the full first-place award. Other bonuses depend on points relative to the winner.</p>
    </details>
  </MatchResultsDialog>;
}

const golfLabels: Record<GroupGolfResults["reason"], string> = {
  complete: "Tournament complete",
  "time-limit": "Time limit reached",
  "host-ended": "The host ended the tournament",
  abandoned: "All players withdrew",
};

export function GolfResultsDialog() {
  const open = useGame((state) => state.scoreboard === "golf");
  const results = useGame((state) => state.view?.golfResults);
  const selfId = useGame((state) => state.selfId);
  if (!open) return null;
  const winners = results?.standings.filter(({ place }) => place === 1).map(({ name }) => name) ?? [];
  const headline = winners.length ? `${winners.join(" & ")} ${winners.length === 1 ? "wins!" : "tie for first"}` : "No finishers";
  const holes = Array.from({ length: results?.holeCount ?? 0 }, (_, index) => index);
  return <MatchResultsDialog title="Desk Golf results" game={GOLF_TITLE} status={results ? golfLabels[results.reason] : undefined} scored={results?.scored} headline={headline}>
    {results && <div className="rc-result-table-wrap" tabIndex={0} role="region" aria-label="Tournament scorecards">
      <table className="rc-result-table golf-result-table">
        <thead><tr><th scope="col">Place</th><th scope="col">Player</th>
          {holes.map((index) => <th key={index} scope="col" aria-label={`Hole ${index + 1}`}>{index + 1}</th>)}
          <th scope="col">Strokes</th><th scope="col">Time</th><th scope="col">Coins</th>
        </tr></thead>
        <tbody>{results.standings.map((row) => <tr key={row.id} className={row.place === 1 ? "is-winner" : undefined}>
          <td>{row.place ? rcPlace(row.place) : "—"}</td>
          <th scope="row">{row.name}{row.id === selfId && <small>You</small>}</th>
          {holes.map((index) => {
            const hole = row.scorecard[index];
            return <td key={index}>{hole ? <>{hole.strokes}{!hole.sunk && <sup>*</sup>}</> : "—"}</td>;
          })}
          <td>{row.strokes}</td>
          <td>{row.timeMs === null ? <small>{row.withdrew ? "Withdrew" : "Did not finish"}</small> : `${(row.timeMs / 1000).toFixed(3)}s`}</td>
          <td>{row.coins ? `+${row.coins}` : "0"}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    {results?.standings.some(({ scorecard }) => scorecard.some(({ sunk }) => !sunk)) &&
      <p className="rc-race-eligibility">* Scored {GOLF_MAX_STROKES + 1} after the {GOLF_MAX_STROKES}-putt limit.</p>}
    {results?.competitive === false && <p className="rc-race-eligibility">Two players must putt to earn event coins.</p>}
    <details className="rc-reward-rules">
      <summary>How golf scores and coins work</summary>
      <p>Finish all holes to place. Fewest total strokes wins, with finish time breaking ties.</p>
      <PayoutRanges game={GOLF_ID} />
      <p>Sinking every hole earns the full {EVENT_PERFORMANCE_BONUS}-coin bonus.</p>
    </details>
  </MatchResultsDialog>;
}
