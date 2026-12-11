import { useEffect, useState } from "react";
import { floorLabel } from "@shared/constants";
import {
  HUNT_CLUE_STAGES, HUNT_FINALE_ID, HUNT_TITLE, huntOrderFor, huntStageById,
  type HuntPlayer, type HuntView,
} from "@shared/scavengerHunt";
import { net } from "../game/net";
import { useHunt } from "./huntStore";
import "./scavengerHunt.css";

export function ScavengerHuntHud({ hunt, player }: { hunt: HuntView; player: HuntPlayer }) {
  const [now, setNow] = useState(net.serverNow());
  const chips = useHunt((state) => state.chips);
  const letters = useHunt((state) => state.letters);
  const hintVisible = useHunt((state) => state.hintVisible);
  const pending = useHunt((state) => state.pending);
  const wrongUntil = useHunt((state) => state.wrongUntil);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(net.serverNow()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const countdown = Math.max(0, Math.ceil((hunt.startsAt - now) / 1000));
  const seconds = Math.max(0, Math.ceil((hunt.endsAt - Math.max(hunt.startsAt, now)) / 1000));
  const remaining = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const order = huntOrderFor(hunt.id, player.id);
  const stage = huntStageById(order[player.solved] ?? "");
  const finale = stage?.id === HUNT_FINALE_ID;
  const solvedAll = player.solved >= HUNT_CLUE_STAGES.length + 1;
  const status = !hunt.scored
    ? "Practice round — no prize coins this round."
    : hunt.players.length === 1
      ? "Solo hunt — finish all 13 stops to earn coins and the reindeer."
      : "Scored hunt — coins and the reindeer for first place.";
  const chipsFound = stage?.chips ? stage.chips.filter((chip) => chips.includes(chip.id)).length : 0;
  const lockedFor = Math.max(0, Math.ceil((wrongUntil - now) / 1000));
  return (
    <section className="hunt-hud" aria-labelledby="hunt-hud-title">
      <header>
        <h2 id="hunt-hud-title">{HUNT_TITLE}</h2>
        <span aria-label={`${remaining} remaining`} data-low={seconds <= 30}>{remaining}</span>
      </header>
      {countdown > 0 && <p className="hunt-countdown">Starts in {countdown}</p>}
      <p className="hunt-status" data-tone={hunt.scored ? "scored" : "practice"}>{status}</p>
      {solvedAll ? (
        <p className="hunt-complete">All stops clear. Waiting for the final standings.</p>
      ) : stage ? (
        <>
          <div className="hunt-progress">
            <strong>{finale ? "Finale" : `Clue ${player.solved + 1} of ${HUNT_CLUE_STAGES.length}`}</strong>
            <span>{floorLabel(stage.floor)}</span>
          </div>
          <p className="hunt-riddle">{stage.text}</p>
          <p className="hunt-objective">{stage.puzzle.prompt}</p>
          {stage.chips && (
            <p className="hunt-chips">
              Clue chips {chipsFound}/{stage.chips.length}
              <span className="hunt-chip-dots" aria-hidden="true">
                {stage.chips.map((chip) => <i key={chip.id} data-found={chips.includes(chip.id)} />)}
              </span>
            </p>
          )}
          {finale && (
            <p className="hunt-phrase" aria-live="polite">
              {letters.length ? letters.join(" ") : "Press the letter tiles at reception."}
            </p>
          )}
          {pending && <p className="hunt-pending" role="status">Checking your setting…</p>}
          {lockedFor > 0 && <p className="hunt-locked" role="status">Controls locked for {lockedFor}s.</p>}
          {hintVisible && <p className="hunt-hint">Hint: {stage.puzzle.hint}</p>}
        </>
      ) : (
        <p className="hunt-complete">Waiting for the final standings.</p>
      )}
      <div className="hunt-seals" aria-label={`${player.seals.length} of 12 seals found`}>
        <span>Seals</span>
        {player.seals.length ? player.seals.map((seal, index) => (
          <b key={`${seal}-${index}`}>{seal}</b>
        )) : <em>12 to find</em>}
        <small>{player.seals.length}/12</small>
      </div>
      <footer>
        <span role="status">
          {!stage
            ? "Waiting for the final standings."
            : stage.chips && chipsFound < stage.chips.length
              ? "Find both glowing clue chips. Click them or press E."
              : finale
                ? "Return to reception and click the letter tiles in order."
                : "Click a control or press E on the nearest one. The gold beacon marks the stop."}
        </span>
        <button type="button" onClick={() => net.scavengerHunt({ action: "leave", huntId: hunt.id })}>Leave hunt</button>
      </footer>
    </section>
  );
}
