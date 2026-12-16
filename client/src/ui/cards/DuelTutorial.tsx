import { useState } from "react";
import { CARD_FAMILIES, getFamilyCard } from "@shared/cardCatalog";
import {
  DUEL, DUEL_SPECIALS, DUEL_TITLE, duelMoveName, duelMoves, duelTurn,
  type DuelFighter, type DuelMove, type Pair,
} from "@shared/duel";
import "./duel.css";
import "./duelTutorial.css";

// Local examples use the tournament's move resolver. No practice choice is sent to the host.
const start: Pair<DuelFighter> = [
  { id: "you", family: "fire", hp: DUEL.hp, energy: 1 },
  { id: "rival", family: "plant", hp: DUEL.hp, energy: 1 },
];
const lesson: { moves: Pair<DuelMove>; title: string; tip: string }[] = [
  { moves: ["charge", "strike"], title: "Charge to evolve",
    tip: "Fill 3 energy slots to unlock your special." },
  { moves: ["feint", "guard"], title: "Break their guard",
    tip: "Think they’ll block? Feint hits for 5." },
  { moves: ["special", "strike"], title: "Finish with Inferno",
    tip: "Spend 3 energy to deal the last 7 damage." },
];
const hints: Record<DuelMove, string> = {
  strike: "3 damage · +1 energy",
  guard: "Block & deal 2",
  charge: "+2 energy",
  feint: "5 vs Guard, else 1",
  special: DUEL_SPECIALS.fire.effect,
};

function PracticeCard({ fighter, delta, lastMove }: { fighter: DuelFighter; delta: number; lastMove?: DuelMove }) {
  const evolved = fighter.hp > 0 && fighter.energy === DUEL.energy;
  const card = getFamilyCard(fighter.family, evolved ? 2 : 0);
  const label = fighter.id === "you" ? "You" : "Rival";
  return <section className="lesson-fighter" aria-label={label} data-evolved={evolved}>
    <div className="lesson-art" data-out={fighter.hp === 0}>
      <img key={card.id} src={card.image} alt={card.name} />
      {fighter.hp === 0 && <b>KO</b>}
    </div>
    <div className="lesson-vitals">
      <div className="lesson-name">{label} {evolved && <span>Evolved!</span>}
        {lastMove && <span>used {duelMoveName(lastMove, fighter.family)}</span>}
      </div>
      <div className="duel-meter">
        <b>HP</b><span>{delta < 0 && <em key={delta}>−{Math.abs(delta)}</em>}{fighter.hp} / {DUEL.hp}</span>
      </div>
      <div className="duel-hp"><div style={{ width: 100 * fighter.hp / DUEL.hp + "%" }} /></div>
      <div className="duel-meter"><b>Energy</b><span>{fighter.energy} / {DUEL.energy}</span></div>
      <div className="duel-energy">{[1, 2, 3].map(n => <i key={n} data-on={fighter.energy >= n} />)}</div>
    </div>
  </section>;
}

const initialRound = { step: 0, fighters: start, changes: [0, 0] };

export default function DuelTutorial({ onClose }: { onClose: () => void }) {
  const [{ step, fighters, changes }, setRound] = useState(initialRound);
  const [showStarters, setShowStarters] = useState(false);
  const current = lesson[step];
  function practice() {
    const result = duelTurn(fighters, current.moves);
    setRound({ step: step + 1, fighters: result.fighters, changes: result.last.hpChange });
  }

  return <div className="duel-screen duel-training">
    <main className="lesson" aria-labelledby="hosted-game-title" aria-describedby="hosted-game-status">
      <header>
        <h1 id="hosted-game-title">{DUEL_TITLE}</h1>
        <button type="button" className="lesson-skip" onClick={onClose}>
          {current ? "Skip tutorial" : "View matchup"}
        </button>
      </header>
      <div className="lesson-arena">
        <p className="lesson-goal">Reduce your rival’s health (HP) to zero or lead on HP after {DUEL.turns} turns.</p>
        {showStarters ? <div className="lesson-lineup">
          {CARD_FAMILIES.map(family => {
            const card = getFamilyCard(family, 0);
            return <div key={family}>
              <span className="duel-picture"><img src={card.image} alt="" /></span>
              <b>{card.name}</b>
              <small>{DUEL_SPECIALS[family].effect}</small>
            </div>;
          })}
        </div> : <div className="lesson-pair">
          {fighters.map((fighter, i) => <PracticeCard key={fighter.id} fighter={fighter} delta={changes[i]}
            lastMove={i === 1 ? lesson[step - 1]?.moves[1] : undefined} />)}
          <span className="duel-vs">VS</span>
        </div>}
        <div className="lesson-guide" aria-live="polite" aria-atomic="true">
          {current ? <>
            <small>Practice · {step + 1} / {lesson.length}</small>
            <h2>{current.title}</h2>
            <p>{current.tip}</p>
          </> : <>
            <small>{showStarters ? "Starters & their specials" : "Practice complete"}</small>
            <h2>{showStarters ? "Ready for the duel" : "Knockout! You win."}</h2>
            <p>You’ll have {DUEL.pickMs / 1000} seconds to pick a creature. Then each player locks in one secret move per turn.</p>
          </>}
        </div>
        {current ? <div className="duel-moves" role="group" aria-label="Practice moves" key={step}>
          {duelMoves(fighters[0]).map(move => {
            const active = current.moves[0] === move;
            return <button key={move} type="button" disabled={!active} autoFocus={active}
              onClick={practice}>
              <strong>{duelMoveName(move, fighters[0].family)}</strong>
              <span>{hints[move]}</span>
            </button>;
          })}
        </div> : <button type="button" className="lesson-replay" autoFocus
          onClick={() => { setShowStarters(false); setRound(initialRound); }}>
          Practice again
        </button>}
      </div>
      {!current && !showStarters && <button type="button" className="lesson-skip" onClick={() => setShowStarters(true)}>
        Meet the starters
      </button>}
      <p id="hosted-game-status">Waiting for the host to start the game.</p>
    </main>
  </div>;
}
