import { useEffect, useState } from "react";
import {
  CARD_BACK_URL, CARD_BY_ID, CARD_CATALOG, FAMILY_LABELS, cardAssetUrl,
  type CardFamily, type CardId,
} from "@shared/cardCatalog";
import { LONG_TABLE_TITLE, type BluffReveal, type BluffView } from "@shared/cardGames";
import { net } from "../../game/net";
import { useGame } from "../../store";
import { EventCoinBadge } from "../EventLeaderboard";
import { Toasts } from "../Toasts";
import "./longTable.css";

const FAMILY_COLORS: Record<CardFamily, string> = {
  plant: "#a6cf85", fire: "#f19a73", water: "#8acfe3", electric: "#ead277",
};
const stageName = (stage: number) => stage === 0 ? "Basic" : `Stage ${stage}`;
function nameOf(players: BluffView["players"], id: string | null | undefined): string {
  return players.find((player) => player.id === id)?.name ?? "A player";
}
function orderByScore(players: BluffView["players"]) {
  return [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

function ClaimCard({ card, selected, onSelect }: {
  card: (typeof CARD_CATALOG)[number];
  selected: boolean;
  onSelect: () => void;
}) {
  return <button type="button" className="long-table-claim-card" data-selected={selected}
    aria-pressed={selected} onClick={onSelect}>
    <img src={cardAssetUrl(card.id)} alt="" loading="lazy" />
    <span>{card.name}</span>
    <small style={{ color: FAMILY_COLORS[card.family] }}>{FAMILY_LABELS[card.family]} · {stageName(card.stage)}</small>
  </button>;
}

function RevealPanel({ reveal, players }: { reveal: BluffReveal; players: BluffView["players"] }) {
  const actualCard = CARD_BY_ID[reveal.cardId];
  const claimCard = CARD_BY_ID[reveal.claimId];
  const wrong = reveal.votes.filter((entry) => entry.correct === false).length;
  return <section className="long-table-turn">
    <span className={`long-table-kicker ${reveal.truthful ? "is-truth" : "is-bluff"}`}>
      {reveal.truthful ? "THEY TOLD THE TRUTH" : "IT WAS A BLUFF"}
    </span>
    <h2>{actualCard.name}</h2>
    <p>{nameOf(players, reveal.speakerId)} claimed <strong>{claimCard.name}</strong>.{" "}
      {reveal.truthful
        ? wrong
          ? `${wrong} ${wrong === 1 ? "voter" : "voters"} called Bluff and missed the truth.`
          : "Everyone believed it."
        : wrong
          ? `${wrong} ${wrong === 1 ? "voter was" : "voters were"} fooled.`
          : "No one was fooled."}</p>
    <div className="long-table-reveal-cards">
      <figure className="long-table-card-art">
        <img src={cardAssetUrl(actualCard.id)} alt={actualCard.name} />
        <figcaption>Actual · {actualCard.name}</figcaption>
      </figure>
      <figure className="long-table-card-art" data-claim>
        <img src={cardAssetUrl(claimCard.id)} alt={claimCard.name} />
        <figcaption>Claimed · {claimCard.name}</figcaption>
      </figure>
    </div>
    <div className="long-table-vote-grid" aria-label="Every vote">
      {reveal.votes.map((entry) => <span key={entry.id} data-correct={entry.correct}>
        <strong>{nameOf(players, entry.id)}</strong>
        <em>{entry.vote === null ? "No vote" : entry.vote ? "Believe" : "Bluff"}</em>
        <small>{entry.correct === true ? "+1" : entry.correct === false ? reveal.truthful ? "Missed" : "Fooled" : "—"}</small>
      </span>)}
    </div>
  </section>;
}

export function LongTable() {
  const cards = useGame((state) => state.cards);
  const cardEvent = useGame((state) => state.view?.cardEvent);
  const selfId = useGame((state) => state.selfId);
  const setWorldPanel = useGame((state) => state.setWorldPanel);
  const bluff = cards?.mode === "long-table" ? cards.bluff : null;
  const [now, setNow] = useState(() => net.serverNow());
  const [claimId, setClaimId] = useState<CardId | null>(null);
  const roundKey = bluff?.roundKey;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(net.serverNow()), 250);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    setClaimId(bluff?.privateCardId ?? null);
  }, [roundKey, bluff?.privateCardId]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setWorldPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setWorldPanel]);

  if (!bluff) {
    return <div className="long-table is-loading" role="status">
      <div className="long-table-loading">
        <span className="long-table-eyebrow">THIS.CARDS · REMOTE EVENT</span>
        <h1>{LONG_TABLE_TITLE.replace("This.Cards · ", "")}</h1>
        <p>Connecting to the table…</p>
      </div>
    </div>;
  }

  const phase = bluff.phase;
  const players = bluff.players;
  const self = players.find((player) => player.id === selfId);
  const speakerPlayer = players.find((player) => player.id === bluff.speakerId);
  const speaker = bluff.speakerId === selfId;
  const voters = players.filter((player) => player.id !== bluff.speakerId);
  const voted = voters.filter((player) => player.ready).length;
  const seconds = Math.max(0, Math.ceil((bluff.deadline - now) / 1000));
  const actual = bluff.privateCardId ? CARD_BY_ID[bluff.privateCardId] : null;
  const claimed = bluff.claimId ? CARD_BY_ID[bluff.claimId] : null;
  const standings = orderByScore(players);
  const winnerNames = bluff.winners.map((id) => nameOf(players, id));
  const winnerLabel = winnerNames.length > 4
    ? `${winnerNames.slice(0, 3).join(", ")} + ${winnerNames.length - 3} more`
    : winnerNames.join(" & ");
  const turnLabel = phase === "finished" ? "Table complete" : `Turn ${bluff.round} of ${bluff.totalRounds}`;
  const deadlineLabel = phase === "claiming" ? "CLAIM IN" : phase === "voting" ? "VOTE IN" : phase === "reveal" ? "NEXT TURN" : "FINAL";

  const claim = (cardId: CardId) => {
    if (phase !== "claiming" || !speaker) return;
    net.cards({ game: "dot-bluff", action: "claim", roundKey: bluff.roundKey, cardId });
  };
  const vote = (believe: boolean) => {
    if (phase !== "voting" || speaker || bluff.myVote !== null) return;
    net.cards({ game: "dot-bluff", action: "vote", roundKey: bluff.roundKey, believe });
  };

  return <div className="long-table">
    <Toasts />
    <div className="long-table-shell">
      <header className="long-table-header">
        <div className="long-table-brand">
          <span className="long-table-eyebrow">THIS.CARDS · REMOTE EVENT</span>
          <h1>The Long Table</h1>
          <p>{turnLabel} · {players.length} players · {cardEvent?.format === "long-table" ? "One shared room" : "Live"}</p>
        </div>
        <div className="long-table-header-actions">
          <div className="long-table-clock" role="timer" aria-label={`${deadlineLabel.toLowerCase()} ${seconds} seconds`}>
            <small>{deadlineLabel}</small>
            <strong>{phase === "finished" ? "—" : `${seconds}s`}</strong>
          </div>
          <EventCoinBadge />
          <button type="button" className="secondary-button long-table-leave" onClick={() => setWorldPanel(null)}>
            Leave event
          </button>
        </div>
      </header>

      <div className="long-table-layout">
        <main className="long-table-stage">
          {phase === "lobby" && <section className="long-table-turn long-table-centered">
            <span className="long-table-eyebrow">THE LONG TABLE</span>
            <h2>Waiting for the table to begin.</h2>
            <p>The host is seating everyone. The first speaker will get a private card.</p>
          </section>}

          {phase === "claiming" && speaker && actual && <>
            <div className="long-table-turn-head">
              <span className="long-table-kicker">YOUR TURN TO SPEAK</span>
              <h2>You have a secret.</h2>
              <p>Only you can see this card. Claim the truth — or pick a different creature and sell it. Then confirm.</p>
            </div>
            <div className="long-table-speaker-grid">
              <div className="long-table-secret">
                <figure className="long-table-card-art long-table-card-art-large">
                  <img src={cardAssetUrl(actual.id)} alt={actual.name} />
                  <figcaption>{actual.name} · {FAMILY_LABELS[actual.family]} · {stageName(actual.stage)}</figcaption>
                </figure>
                <div className="long-table-secret-copy">
                  <span className="long-table-kicker">YOUR REAL CARD</span>
                  <h3>{actual.name}</h3>
                  <p>{actual.description}</p>
                  <ul>
                    <li><span>Family</span><strong style={{ color: FAMILY_COLORS[actual.family] }}>{FAMILY_LABELS[actual.family]}</strong></li>
                    <li><span>Stage</span><strong>{stageName(actual.stage)}</strong></li>
                    <li><span>Printed HP</span><strong>{actual.originalHp}</strong></li>
                  </ul>
                </div>
              </div>
              <div className="long-table-claim-panel">
                <div className="long-table-claim-heading">
                  <span className="long-table-kicker">CHOOSE WHAT YOU CLAIM</span>
                  <small>You may claim the card on the left or any other creature.</small>
                </div>
                <div className="long-table-claim-grid" role="group" aria-label="Choose a claim">
                  {CARD_CATALOG.map((card) => <ClaimCard key={card.id} card={card} selected={claimId === card.id}
                    onSelect={() => setClaimId(card.id)} />)}
                </div>
                <button type="button" className="primary-button long-table-commit" disabled={!claimId}
                  onClick={() => claimId && claim(claimId)}>
                  Claim “{claimId ? CARD_BY_ID[claimId].name : "…"}”
                </button>
              </div>
            </div>
          </>}

          {phase === "claiming" && !speaker && <section className="long-table-turn long-table-centered">
            <span className="long-table-kicker">{turnLabel.toUpperCase()}</span>
            <h2>{speakerPlayer?.name ?? "A player"} has a secret.</h2>
            <p>The speaker is choosing a card to claim. Watch the room, then get ready to vote.</p>
            <figure className="long-table-facedown">
              <img src={CARD_BACK_URL} alt="" />
              <figcaption>FACE DOWN</figcaption>
            </figure>
          </section>}

          {phase === "voting" && <section className="long-table-turn">
            <span className="long-table-kicker">{speakerPlayer?.name ?? "A player"} CLAIMS</span>
            <h2>“I have {claimed?.name ?? "a card"}.”</h2>
            {claimed && <p className="long-table-claim-meta">
              <span style={{ color: FAMILY_COLORS[claimed.family] }}>{FAMILY_LABELS[claimed.family]}</span>
              <span>{stageName(claimed.stage)}</span>
              <span>{claimed.originalHp} printed HP</span>
            </p>}
            {claimed && <figure className="long-table-card-art long-table-claim-display">
              <img src={cardAssetUrl(claimed.id)} alt={claimed.name} />
              <figcaption>The claimed card</figcaption>
            </figure>}
            {speaker ? <div className="long-table-waiting-card">
              <span className="long-table-kicker">KEEP YOUR POKER FACE</span>
              <p>{voted} of {voters.length} voters have locked a vote. Their choices stay secret until the reveal.</p>
            </div> : bluff.myVote !== null ? <div className="long-table-waiting-card">
              <span className="long-table-kicker">VOTE LOCKED</span>
              <p>You voted <strong>{bluff.myVote ? "Believe" : "Bluff"}</strong>. {voted} of {voters.length} votes are in.</p>
            </div> : <div className="long-table-vote-actions">
              <button type="button" className="primary-button" onClick={() => vote(true)}>
                <strong>Believe</strong><small>That is their real card</small>
              </button>
              <button type="button" className="secondary-button long-table-bluff" onClick={() => vote(false)}>
                <strong>Bluff</strong><small>They are making it up</small>
              </button>
            </div>}
            <div className="long-table-progress" aria-label={`${voted} of ${voters.length} voters locked in`}>
              <span style={{ width: `${voters.length ? voted / voters.length * 100 : 0}%` }} />
            </div>
            <p className="long-table-progress-label">{voted} of {voters.length} voters locked in</p>
          </section>}

          {phase === "reveal" && bluff.reveal && <RevealPanel reveal={bluff.reveal} players={players} />}

          {phase === "finished" && <section className="long-table-turn long-table-centered">
            <span className="long-table-kicker">TABLE COMPLETE</span>
            <h2>{winnerNames.length
              ? `${winnerLabel} ${winnerNames.length === 1 ? "wins" : "win"} The Long Table`
              : "The Long Table is complete."}</h2>
            <p>The final scores are in. Results and coin payouts appear when the host closes the table.</p>
            <div className="long-table-final-board">
              {standings.slice(0, 5).map((player, index) => <div key={player.id} data-self={player.id === selfId}>
                <span>{index + 1}</span><strong>{player.name}</strong><em>{player.score}</em>
              </div>)}
            </div>
          </section>}
        </main>

        <aside className="long-table-side">
          <section className="long-table-scoreboard" aria-label="Live standings">
            <header>
              <div>
                <span className="long-table-eyebrow">LIVE STANDINGS</span>
                <h2>{standings.length} players</h2>
              </div>
              <div className="long-table-self-score">
                <small>YOUR SCORE</small>
                <strong>{self?.score ?? 0}</strong>
              </div>
            </header>
            <ol className="long-table-standings">
              {standings.map((player, index) => <li key={player.id}
                data-self={player.id === selfId} data-speaker={player.id === bluff.speakerId} data-podium={index < 3}>
                <span className="long-table-rank">{index + 1}</span>
                <span className="long-table-name">
                  {player.name}
                  {player.id === selfId && <small>You</small>}
                  {player.id === bluff.speakerId && phase !== "finished" && <small>Speaking</small>}
                </span>
                <strong className="long-table-score">{player.score}</strong>
              </li>)}
            </ol>
          </section>
          <section className="long-table-rules">
            <span className="long-table-eyebrow">ONE TURN EACH</span>
            <p>One speaker at a time. They claim a card. Everyone else votes <strong>Believe</strong> or <strong>Bluff</strong>.
              Correct voters score. The speaker scores for every wrong vote. After each player has spoken once,
              the highest score wins coins.</p>
          </section>
        </aside>
      </div>
    </div>
  </div>;
}