import { useEffect, useRef, useState } from "react";
import {
  OFFSITE_GAME_IDS, OFFSITE_GAMES, PROMPT_PROPS, PROMPT_PROP_IDS, PROMPT_WORD_LIMIT,
  RAID_CARDS, RAID_FAMILIES, RAID_WAVES, WATER_QUESTIONS,
  type OffsiteRoundView, type OffsiteView, type PromptCell, type WaterReveal,
} from "@shared/offsite";
import { net } from "../game/net";
import { useGame } from "../store";
import { CloseIcon } from "./icons";

function Countdown({ endsAt }: { endsAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return <span className="offsite-timer" aria-label="Time remaining">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>;
}

function RaidRound({ round, stageId, team }: {
  round: Extract<OffsiteRoundView, { kind: "raid" }>;
  stageId: number;
  team: OffsiteView["team"];
}) {
  const wave = RAID_WAVES[round.wave];
  const card = RAID_CARDS[round.family];
  const power = 1 + round.level + Number(wave.bonus.includes(round.family));
  const favored = wave.bonus.map((family) => family[0].toUpperCase() + family.slice(1)).join(" and ");
  return (
    <>
      <div className="offsite-round-heading">
        <div><span className="eyebrow">WAVE {round.wave + 1} OF {RAID_WAVES.length}</span><h3>{wave.name}</h3></div>
        <span className="offsite-tag">Target · {round.target} power</span>
      </div>
      <p>{wave.description} {favored} creatures add 1 extra power this wave.</p>
      {round.history.length > 0 && (
        <ul className="offsite-wave-history" aria-label="Earlier waves">
          {round.history.map(({ power: previous, target }, index) => (
            <li className={previous >= target ? "cleared" : ""} key={RAID_WAVES[index].name}>Wave {index + 1} · {previous}/{target} power · {previous >= target ? "Cleared" : "Missed"}</li>
          ))}
        </ul>
      )}
      {round.wave === 0 && (
        <div className="offsite-choices" aria-label="Choose a starter">
          {RAID_FAMILIES.map((family) => (
            <button type="button" key={family} aria-pressed={round.family === family}
              onClick={() => net.offsite({ action: "raid:family", stageId, family })}>
              <span aria-hidden="true">{RAID_CARDS[family].icon}</span> {RAID_CARDS[family].stages[0]}
            </button>
          ))}
        </div>
      )}
      <div className="offsite-creature" data-family={round.family}>
        <span className="offsite-creature-icon" aria-hidden="true">{card.icon}</span>
        <div><span className="eyebrow">{round.level === 0 ? "STARTER" : `EVOLUTION ${round.level}`}</span><h3>{card.stages[round.level]}</h3></div>
      </div>
      <div className="offsite-choices offsite-actions">
        <button type="button" aria-pressed={round.move === "ability"}
          onClick={() => net.offsite({ action: "raid:move", stageId, move: "ability" })}>
          <strong>Use {card.moves[round.level]}</strong><span>Add {power} power this wave</span>
        </button>
        {round.level < 2 && round.wave < RAID_WAVES.length - 1 && (
          <button type="button" aria-pressed={round.move === "evolve"}
            onClick={() => net.offsite({ action: "raid:move", stageId, move: "evolve" })}>
            <strong>Evolve to {card.stages[round.level + 1]}</strong><span>Skip this wave and gain 1 power in later waves</span>
          </button>
        )}
      </div>
      <p className="offsite-status" role="status">{round.move ? "Choice saved. " : "Pick an action for this wave. "}{team?.submitted}/{team?.total} teammates ready.</p>
    </>
  );
}

function PropBoard({ board, label, place }: { board: PromptCell[]; label: string; place?: (index: number) => void }) {
  return (
    <div className="offsite-prop-board" role="group" aria-label={label}>
      {board.map((prop, index) => {
        const item = prop ? PROMPT_PROPS[prop] : null;
        const cell = <><span aria-hidden="true">{item?.icon ?? "·"}</span><small>{item?.name ?? "Empty"}</small></>;
        const cellLabel = `Row ${Math.floor(index / 3) + 1}, column ${index % 3 + 1}: ${item?.name ?? "empty"}`;
        return place ? (
          <button type="button" key={index} onClick={() => place(index)} aria-label={cellLabel}>{cell}</button>
        ) : (
          <div key={index} aria-label={cellLabel}>{cell}</div>
        );
      })}
    </div>
  );
}

function PromptRound({ round, stageId }: { round: Extract<OffsiteRoundView, { kind: "prompt" }>; stageId: number }) {
  const [description, setDescription] = useState(round.description);
  const [selected, setSelected] = useState<PromptCell>("pizza");
  const words = description.trim() ? description.trim().split(/\s+/).length : 0;
  if (round.phase === "describe") {
    if (!round.target) return <p className="offsite-waiting">{round.describer} is looking at the secret scene. You’ll get their prompt when the build begins.</p>;
    return (
      <>
        <h3>Describe the secret scene</h3>
        <p>Give your team the object names and positions in {PROMPT_WORD_LIMIT} words or fewer.</p>
        <PropBoard board={round.target} label="Secret scene" />
        <form className="offsite-prompt-form" onSubmit={(event) => {
          event.preventDefault();
          net.offsite({ action: "prompt:describe", stageId, text: description });
        }}>
          <label className="field"><span className="field-label">Your prompt</span>
            <input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={160} />
          </label>
          <button type="submit" className="primary-button compact" disabled={words === 0 || words > PROMPT_WORD_LIMIT}>Save prompt</button>
        </form>
        <p className="offsite-status" role="status">{words}/{PROMPT_WORD_LIMIT} words{round.description === description.trim().replace(/\s+/g, " ") && words > 0 ? " · Prompt saved" : ""}</p>
      </>
    );
  }
  const place = round.role === "describe" ? undefined : (index: number) =>
    net.offsite({ action: "prompt:place", stageId, index, prop: selected });
  return (
    <>
      <h3>Rebuild the scene</h3>
      <blockquote className="offsite-quote">{round.description || "Your team reached the build without a prompt."}</blockquote>
      {place && (
        <>
          <p>Pick an object and tap a square. Changes appear on your team’s board as you play.</p>
          <div className="offsite-choices" aria-label="Available objects">
            {PROMPT_PROP_IDS.map((prop) => (
              <button type="button" key={prop} aria-pressed={selected === prop} onClick={() => setSelected(prop)}>
                <span aria-hidden="true">{PROMPT_PROPS[prop].icon}</span> {PROMPT_PROPS[prop].name}
              </button>
            ))}
            <button type="button" aria-pressed={selected === null} onClick={() => setSelected(null)}>Erase</button>
          </div>
        </>
      )}
      <PropBoard board={round.board} label="Team scene" place={place} />
    </>
  );
}

function WaterResult({ reveal }: { reveal: WaterReveal }) {
  const question = WATER_QUESTIONS[reveal.index];
  return (
    <div className="offsite-water-result">
      <strong>{question.text}</strong>
      <ul>{question.options.map((option, index) => (
        <li key={option} className={reveal.majority.includes(index) ? "is-majority" : ""}><span>{option}</span><b>{reveal.counts[index]}</b></li>
      ))}</ul>
    </div>
  );
}

function WaterRound({ round, stageId, team }: {
  round: Extract<OffsiteRoundView, { kind: "water" }>;
  stageId: number;
  team: OffsiteView["team"];
}) {
  const question = WATER_QUESTIONS[round.index];
  return (
    <>
      <span className="eyebrow">QUESTION {round.index + 1} OF {WATER_QUESTIONS.length} · {round.phase === "vote" ? "VOTE" : "PREDICT"}</span>
      <h3>{question.text}</h3>
      <p>{round.phase === "vote" ? "Pick your own answer. Your vote stays private." : "What did most people pick? The most popular guess on your team counts."}</p>
      <div className="offsite-choices offsite-water-choices">
        {question.options.map((option, choice) => (
          <button type="button" key={option} aria-pressed={round.choice === choice}
            onClick={() => net.offsite({ action: "water:choose", stageId, choice })}>{option}</button>
        ))}
      </div>
      <p className="offsite-status" role="status">{round.choice !== null ? "Choice saved. " : ""}{team?.submitted}/{team?.total} teammates responded.</p>
      {round.previous && <WaterResult reveal={round.previous} />}
    </>
  );
}

function Results({ view }: { view: OffsiteView }) {
  const results = view.results!;
  const [active, setActive] = useState(0);
  const reveal = results.prompts[active];
  return (
    <section className="offsite-results" aria-label="Game results">
      <h3>Results</h3>
      <ul className="offsite-scores">
        {results.scores.map((score) => (
          <li key={score.team}>
            <div><strong>{score.team}{score.winner && <span className="offsite-dot">Dot winner</span>}</strong><small>{score.members.join(" · ")}</small></div>
            <span>{score.detail}</span>
          </li>
        ))}
      </ul>
      {reveal && (
        <>
          <div className="offsite-choices" aria-label="Rebuilds to reveal">
            {results.prompts.map((entry, index) => (
              <button type="button" key={entry.team} aria-pressed={active === index} onClick={() => setActive(index)}>{entry.team}</button>
            ))}
          </div>
          {reveal.description && <blockquote className="offsite-quote">{reveal.description}</blockquote>}
          <div className="offsite-reveal-boards">
            <div><h4>Original scene</h4><PropBoard board={reveal.target} label="Original scene" /></div>
            <div><h4>{reveal.team}’s rebuild</h4><PropBoard board={reveal.board} label="Rebuilt scene" /></div>
          </div>
        </>
      )}
      {results.water.map((entry) => <WaterResult key={entry.index} reveal={entry} />)}
    </section>
  );
}

export function OffsitePanel() {
  const open = useGame((state) => state.worldPanel === "offsite");
  const close = useGame((state) => state.setWorldPanel);
  const view = useGame((state) => state.offsite);
  const office = useGame((state) => state.view);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [open]);
  if (!open) return null;

  const active = Boolean(view?.endsAt);
  const round = view?.round;
  const title = view?.game ? OFFSITE_GAMES[view.game].name : "Offsite games";
  return (
    <dialog ref={dialog} className="offsite-panel" aria-labelledby="offsite-title" onCancel={(event) => {
      event.preventDefault();
      close(null);
    }}>
      <header className="offsite-header">
        <div><span className="eyebrow">THIS DOT HQ</span><h2 id="offsite-title">{title}</h2></div>
        <div className="offsite-header-actions">
          {active && view && <Countdown endsAt={view.endsAt} />}
          <button type="button" className="icon-button ghost" aria-label="Close offsite games" onClick={() => close(null)}><CloseIcon size={18} /></button>
        </div>
      </header>

      <div className="offsite-body">
        {!view && <p role="status">Connecting to the offsite…</p>}
        {view && (
          <>
            {active && view.team && <p className="offsite-team"><strong>{view.team.name}</strong><span>{view.team.members.join(" · ")}</span></p>}
            {round?.kind === "raid" && <RaidRound round={round} stageId={view.stageId} team={view.team} />}
            {round?.kind === "prompt" && <PromptRound key={view.stageId} round={round} stageId={view.stageId} />}
            {round?.kind === "water" && <WaterRound round={round} stageId={view.stageId} team={view.team} />}
            {active && !round && <p className="offsite-waiting">This game is already in progress. You can see the results here and join the next game.</p>}
            {active && view.host && (
              <footer className="offsite-footer">
                {view.progress && round?.kind !== "water" && (
                  <span className="offsite-status">{view.progress.done}/{view.progress.total} {view.progress.label}</span>
                )}
                <button type="button" className="secondary-button" onClick={() => net.offsite({ action: "advance", stageId: view.stageId })}>End stage early</button>
              </footer>
            )}
            {view.results && <Results key={view.gameId} view={view} />}
            {!active && (
              <>
                <div className="offsite-menu">
                  {view.host && <p>Share the room link in Meet. Start a game when everyone is here.</p>}
                  {!view.host && <p>Waiting for the host to start a game.</p>}
                  {OFFSITE_GAME_IDS.map((game) => {
                    const { name, location, summary } = OFFSITE_GAMES[game];
                    return (
                      <article key={game} className="offsite-game">
                        <div><span className="eyebrow">{location}</span><h3>{name}</h3><p>{summary}</p></div>
                        {view.host && <button type="button" className="primary-button compact" onClick={() => net.offsite({ action: "start", game, stageId: view.stageId })}>Start {name}</button>}
                      </article>
                    );
                  })}
                </div>
                {Boolean(office?.dots.length) && <button type="button" className="text-button" onClick={() => close("dots")}>See all Dot awards</button>}
              </>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
