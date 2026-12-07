import { useEffect, useState } from "react";
import { CARD_EVENT_PANEL } from "@shared/cardGames";
import { net } from "../../game/net";
import { useGame } from "../../store";
import "./cardGames.css";

export function CardEventNotice() {
  const event = useGame((state) => state.view?.cardEvent);
  const seated = useGame((state) => state.worldPanel === CARD_EVENT_PANEL);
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
  return <section className="card-event-notice" aria-label="This.Cards event">
    <strong>{countdown ? "Dot Bluff is starting" : "Dot Bluff is underway"}</strong>
    <span role={countdown ? "timer" : "status"}>{countdown ? seconds ? `Taking seats in ${seconds}s` : "Taking seats…" :
      `${event.finishedTables} of ${event.tableCount} tables finished`}</span>
  </section>;
}
