import { useEffect, useState } from "react";
import { CARD_EVENT_PANEL, CARD_LONG_TABLE_PANEL, LONG_TABLE_TITLE } from "@shared/cardGames";
import { net } from "../../game/net";
import { DUEL_PANEL, DUEL_TITLE } from "@shared/duel";
import { useGame } from "../../store";
import "./cardGames.css";

export function CardEventNotice() {
  const event = useGame((state) => state.view?.cardEvent);
  const seated = useGame((state) => state.worldPanel === CARD_EVENT_PANEL || state.worldPanel === CARD_LONG_TABLE_PANEL || state.worldPanel === DUEL_PANEL);
  const countdown = event?.phase === "countdown";
  const [now, setNow] = useState(net.serverNow());
  useEffect(() => {
    if (!countdown) return;
    setNow(net.serverNow());
    const timer = window.setInterval(() => setNow(net.serverNow()), 200);
    return () => window.clearInterval(timer);
  }, [countdown]);

  if (!event || seated) return null;
  const seconds = Math.max(0, Math.ceil((event.startsAt - now) / 1000));
  const longTable = event.format === "long-table";
  const title = event.duel ? DUEL_TITLE : longTable ? LONG_TABLE_TITLE.replace("This.Cards · ", "") : "Dot Bluff";
  if (countdown) return <div className="hosted-game-waiting">
    <section className="hosted-game-waiting-panel" aria-label="This.Cards event">
      <h1>{title} is starting</h1>
      <p role="timer">{seconds ? `Taking seats in ${seconds}s` : "Taking seats…"}</p>
    </section>
  </div>;
  return <section className="card-event-notice" aria-label="This.Cards event">
    <strong>{title} is underway</strong>
    <span role="status">{event.duel ? `Round ${event.duel.round} of ${event.duel.rounds}` : longTable ? `Turn ${event.turn} of ${event.turns}` :
      `${event.finishedTables} of ${event.tableCount} tables finished`}</span>
  </section>;
}
