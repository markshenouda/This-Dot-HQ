import { useEffect, useState } from "react";
import { floorLabel } from "@shared/constants";
import { HUNT_CLUES, HUNT_TITLE, type HuntPlayer, type HuntView } from "@shared/scavengerHunt";
import { net } from "../game/net";
import "./scavengerHunt.css";

export function ScavengerHuntHud({ hunt, player }: { hunt: HuntView; player: HuntPlayer }) {
  const [now, setNow] = useState(net.serverNow());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(net.serverNow()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const countdown = Math.max(0, Math.ceil((hunt.startsAt - now) / 1000));
  const seconds = Math.max(0, Math.ceil((hunt.endsAt - Math.max(hunt.startsAt, now)) / 1000));
  const remaining = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const clue = HUNT_CLUES[player.solved];
  const found = HUNT_CLUES[player.solved - 1];
  return (
    <section className="hunt-hud" aria-labelledby="hunt-hud-title">
      <header>
        <h2 id="hunt-hud-title">{HUNT_TITLE}</h2>
        <span aria-label={`${remaining} remaining`} data-low={seconds <= 30}>{remaining}</span>
      </header>
      {countdown > 0 && <p className="hunt-countdown">Starts in {countdown}</p>}
      <p className="hunt-trophy">🦌 First place in a scored hunt earns a reindeer.</p>
      {clue ? (
        <div className="hunt-clue">
          <div><strong>Clue {player.solved + 1} of {HUNT_CLUES.length}</strong><span>{floorLabel(clue.floor)}</span></div>
          <p>{clue.text}</p>
        </div>
      ) : <p className="hunt-complete">All clues found. Waiting for the final standings.</p>}
      <footer>
        <span role="status">{found ? `Found ${found.name} · ${player.solved}/${HUNT_CLUES.length}` : "Collect the gold token at each stop."}</span>
        <button type="button" onClick={() => net.scavengerHunt({ action: "leave", huntId: hunt.id })}>Leave hunt</button>
      </footer>
    </section>
  );
}
