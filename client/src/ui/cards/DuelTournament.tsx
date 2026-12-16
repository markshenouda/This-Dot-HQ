import { useEffect, useState } from "react";
import { CARD_FAMILIES, getFamilyCard, type CardFamily } from "@shared/cardCatalog";
import {
  DUEL, DUEL_SPECIALS, DUEL_TITLE, duelMoveName, duelMoves, type DuelFighter, type DuelLock,
  type DuelMatch, type DuelMove, type DuelStanding, type DuelView,
} from "@shared/duel";
import { net } from "../../game/net";
import { useGame } from "../../store";
import "./duel.css";
import DuelTutorial from "./DuelTutorial";

function DuelClock({ duel }: { duel: DuelView }) {
  const [now, setNow] = useState(net.serverNow());
  useEffect(() => {
    if (duel.pausedAt !== null) return;
    setNow(net.serverNow());
    const timer = window.setInterval(() => setNow(net.serverNow()), 150);
    return () => window.clearInterval(timer);
  }, [duel.pausedAt, duel.deadline]);
  const remaining = Math.max(0, Math.ceil((duel.deadline - (duel.pausedAt ?? now)) / 1000));
  const phase = duel.phase === "picking" ? "Pick" : duel.phase === "choosing" ? "Move" : "Reveal";
  return <span role="timer" className="duel-clock" data-urgent={remaining <= 3 && duel.pausedAt === null}>
    {duel.pausedAt === null ? phase : "Paused"} <b>{remaining}s</b>
  </span>;
}

function Starters({ locked, disabled, onPick }: {
  locked?: DuelLock["choice"]; disabled: boolean; onPick: (family: CardFamily) => void;
}) {
  return <div className="duel-starters" role="group" aria-label="Choose your creature">
    {CARD_FAMILIES.map(family => {
      const basic = getFamilyCard(family, 0), special = DUEL_SPECIALS[family];
      return <button type="button" key={family} disabled={disabled} aria-pressed={locked === family}
        onClick={() => onPick(family)}>
        <span className="duel-picture"><img src={basic.image} alt="" /></span>
        <strong>{basic.name}</strong>
        <small>→ {getFamilyCard(family, 2).name}</small>
        <b>{special.name}</b>
        <span>{special.effect}</span>
      </button>;
    })}
  </div>;
}

function Fighter({ player, name }: { player: DuelFighter; name: string }) {
  const full = player.energy === DUEL.energy;
  const card = getFamilyCard(player.family, full ? 2 : 0);
  const special = DUEL_SPECIALS[player.family];
  return <section className="duel-fighter" data-full={full} aria-label={name}>
    <small>{name}</small>
    <h3>{card.name}</h3>
    <img key={card.id} src={card.image} alt="" />
    <div className="duel-meter"><b>HP</b><span>{player.hp} / {DUEL.hp}</span></div>
    <div className="duel-hp"><div style={{width: 100 * player.hp / DUEL.hp + "%"}} /></div>
    <div className="duel-meter"><b>Energy</b><span>{player.energy} / {DUEL.energy}</span></div>
    <div className="duel-energy">{[1,2,3].map(n => <i key={n} data-on={player.energy >= n} />)}</div>
    <div className="duel-special"><b>{special.name} {full ? "ready" : "at 3 energy"}</b>{special.effect}</div>
  </section>;
}

function moveDetail(m: DuelMove, me: DuelFighter, them: DuelFighter) {
  switch (m) {
    case "strike": return <>3 damage<br />+1 energy</>;
    case "charge": return <>+2 energy<br />No damage</>;
    case "guard": return <>Block &amp; return 2<br />{them.energy === DUEL.energy ? "Take 5 vs Feint" : "If attacked"}</>;
    case "special": return <>{DUEL_SPECIALS[me.family].effect}<br />Spend 3 energy</>;
    case "feint": return <>5 vs Guard, else 1<br />Keep energy</>;
  }
}

function TurnResult({ match, index, rival }: { match: DuelMatch; index: number; rival: string }) {
  const { fighters, last } = match;
  if (!fighters || !last) return <span>Choose secretly. Both moves resolve together.</span>;
  const summary = (i: number) => {
    const delta = last.hpChange[i];
    const move = duelMoveName(last.moves[i], fighters[i].family);
    return <span key={i}>
      <b>{i === index ? "You" : rival}</b> · {move}{last.automatic[i] && " (auto)"}
      {delta !== 0 && ` · ${delta > 0 ? "+" : ""}${delta} HP`}
      {last.evolved[i] && " · Evolved!"}
      {last.drained[i] > 0 && ` · −${last.drained[i]} energy`}
    </span>;
  };
  return <>{summary(index)}{summary(1-index)}</>;
}

function resultTitle(match: DuelMatch, id: string) {
  if (match.outcome === "idle") return "No moves played · No points";
  if (match.outcome === "forfeit")
    return match.winner === id ? "Opponent forfeited · +2 points" : "You forfeited · 0 points";
  if (!match.winner) return "Draw · +1 point";
  return match.winner === id ? "You win · +2 points" : "Defeat · 0 points";
}

function Standings({ rows, id }: { rows: DuelStanding[]; id: string }) {
  return <aside className="duel-leaders">
    <h2>Live standings</h2>
    <div className="duel-scroll">
      <table aria-label="Duel standings">
        <thead><tr><th>#</th><th>Player</th><th>W–D–L</th><th>Pts</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id} data-self={id === row.id}>
          <td>{row.place ?? "—"}</td><th scope="row">{row.name}{row.id === id && " (you)"}{row.left && " · Left"}</th>
          <td>{row.wins}–{row.draws}–{row.losses}</td><td>{row.score}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p>Win +2 · Draw or rest +1 · Loss 0</p>
    <p>Points update after each round. Ties go to the higher total HP difference, then more wins.</p>
  </aside>;
}

export function DuelTournament() {
  const selfId = useGame(s => s.selfId);
  const event = useGame(s => s.view?.cardEvent);
  const lock = useGame(s => s.cards?.duelLock);
  const [pending, setPending] = useState<DuelLock | null>(null);
  const duel = event?.duel;
  const prepared = event?.phase === "prepared";
  const [dismissedTutorialId, setDismissedTutorialId] = useState<string | null>(null);
  useEffect(() => setPending(null), [event?.id, duel?.round, event?.turn, duel?.phase, duel?.pausedAt]);
  if (!selfId || !event || !duel) return null;
  const match = duel.matches.find(m => m.ids.includes(selfId));
  const index = match?.ids.indexOf(selfId) ?? 0;
  const me = match?.fighters?.[index], them = match?.fighters?.[1-index];
  const rival = duel.standings.find(p => p.id === match?.ids[1-index])?.name ?? "Opponent";
  const self = duel.standings.find(p => p.id === selfId);
  const locked = duel.phase !== "reveal" ? [lock, pending].find(entry =>
    entry?.eventId === event.id && entry.round === duel.round && entry.turn === event.turn)?.choice : undefined;
  const paused = duel.pausedAt !== null;
  const disabled = prepared || paused || !!locked || duel.phase === "reveal" || !!match?.outcome;
  function pick(choice: DuelLock["choice"]) {
    if (!event || !duel || disabled) return;
    const selection = { eventId: event.id, round: duel.round, turn: event.turn, choice };
    if (net.connected) setPending(selection);
    net.cards({ game: "dot-clash", action: "duel", ...selection });
  }
  if (prepared && dismissedTutorialId !== event.id) {
    return <DuelTutorial key={event.id} onClose={() => setDismissedTutorialId(event.id)} />;
  }
  const title = prepared ? "Waiting for the host to start the game." : paused ? "The host paused the tournament" :
    !match ? "Rest round · +1 point" : match.outcome ? resultTitle(match, selfId) :
    locked ? "Locked in · Waiting for the other players" :
    duel.phase === "picking" ? "Choose your creature" : duel.phase === "reveal" ? "Moves revealed" : "Choose your move";
  return <div className="duel-screen">
    <div className="duel-shell">
      <header className="duel-header">
        <div><small>THIS.CARDS · {duel.scored ? "COMPETITION" : "PRACTICE"}</small>
          <h1>{DUEL_TITLE}</h1></div>
        <div className="duel-status">
          <strong>{duel.rounds ? `Round ${duel.round} / ${duel.rounds}` : "Waiting for players"}</strong>
          <span>#{self?.place} · {self?.score} pts</span>
        </div>
        <div className="duel-actions">
          {prepared ? <button type="button" className="secondary-button" onClick={() => setDismissedTutorialId(null)}>
            Try the tutorial
          </button> : <DuelClock duel={duel} />}
        </div>
      </header>
      <div className="duel-layout">
        <main className="duel-stage">
          <div className="duel-matchup">{match ? <>
            <span>You vs {rival}</span><span>{event.turn ? `Turn ${event.turn} / ${DUEL.turns}` : "1v1"}</span>
          </> : <span>{prepared && !duel.rounds ? "Waiting for an opponent" : "Watching this round"}</span>}</div>
          {me && them && <div className="duel-pair">
            <Fighter player={me} name="You" />
            <span className="duel-vs">VS</span>
            <Fighter player={them} name={rival} />
          </div>}
          <div className="duel-report" aria-live="polite">
            <h2>{title}</h2>
            {match && me && <TurnResult match={match} index={index} rival={rival} />}
            {match && !me && !match.outcome && <span>{locked ? "Both creatures start with 12 health (HP)." :
              "Pick once to lock in. Fill 3 energy to evolve and unlock your special."}</span>}
            {!match && duel.rounds > 0 && <span>Follow the matches below. Your point is added when this round ends.</span>}
          </div>
          {match && !match.outcome && !me && <Starters locked={locked} disabled={disabled} onPick={pick} />}
          {me && them && !match?.outcome && <div className="duel-moves" role="group" aria-label="Battle moves">
            {duelMoves(me).map(m => <button key={m} type="button" disabled={disabled} aria-pressed={locked === m}
              onClick={() => pick(m)}>
              <strong>{duelMoveName(m, me.family)}</strong><span>{moveDetail(m,me,them)}</span>
            </button>)}
          </div>}
          {(!match || match.outcome) && <div className="duel-watch">
            <b>Matches · {event.finishedTables} / {event.tableCount} finished</b>
            {duel.matches.map(m => <div key={m.ids[0]}>
              <span>{duel.standings.find(p => p.id === m.ids[0])?.name}</span>
              <strong>{m.outcome === "forfeit" ? "Forfeit" : m.fighters ? `${m.fighters[0].hp} – ${m.fighters[1].hp}` : "vs"}</strong>
              <span>{duel.standings.find(p => p.id === m.ids[1])?.name}</span>
            </div>)}
          </div>}
          {match && !match.outcome && <p className="duel-help">Knockout or most HP after 5 turns wins. Miss a turn and you guard automatically. Skip every move and you forfeit.</p>}
        </main>
        <Standings rows={duel.standings} id={selfId} />
      </div>
    </div>
  </div>;
}
