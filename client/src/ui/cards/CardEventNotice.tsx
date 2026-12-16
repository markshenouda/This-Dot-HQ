import { useEffect, useState } from "react";
import { CARD_EVENT_PANEL, CARD_LONG_TABLE_PANEL, LONG_TABLE_TITLE } from "@shared/cardGames";
import { net } from "../../game/net";
import { DUEL_PANEL, DUEL_TITLE } from "@shared/duel";
import { useGame } from "../../store";
import "./cardGames.css";

export function CardEventNotice() {
  const event = useGame((state) => state.view?.cardEvent);
  const seated = useGame((state) => state.worldPanel === CARD_EVENT_PANEL || state.worldPanel === CARD_LONG_TABLE_PANEL || state.worldPanel === DUEL_PANEL);
  if (!event || seated || event.phase !== "playing") return null;
  const longTable = event.format === "long-table";
  const title = event.duel ? DUEL_TITLE : longTable ? LONG_TABLE_TITLE.replace("This.Cards · ", "") : "Dot Bluff";
  return <section className="card-event-notice" aria-label="This.Cards event">
    <strong>{title} is underway</strong>
    <span role="status">{event.duel ? `Round ${event.duel.round} of ${event.duel.rounds}` : longTable ? `Turn ${event.turn} of ${event.turns}` :
      `${event.finishedTables} of ${event.tableCount} tables finished`}</span>
  </section>;
}

export function CardCountdown({ startsAt }: { startsAt: number }) {
  const [now, setNow] = useState(() => net.serverNow());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(net.serverNow()), 150);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((startsAt - now) / 1000));
  return <span role="timer">{seconds ? `Dealing in ${seconds}s` : "Dealing…"}</span>;
}
