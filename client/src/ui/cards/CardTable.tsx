import { bus } from "../../game/bus";
import { CARD_EVENT_PANEL } from "@shared/cardGames";
import { cardTableForSeat } from "@shared/world";
import { selectSelf, useGame } from "../../store";
import { Toasts } from "../Toasts";
import { EventCoinBadge } from "../EventLeaderboard";
import "./cardGames.css";

/** The game lives on Three.js meshes. Only exit/status and keyboard access live here. */
export function CardTable() {
  const status = useGame((state) => state.cardTableStatus);
  const controls = useGame((state) => state.cardTableControls);
  const cards = useGame((state) => state.cards);
  const cardEvent = useGame((state) => state.view?.cardEvent);
  const selfId = useGame((state) => state.selfId);
  const hosted = useGame((state) => state.worldPanel === CARD_EVENT_PANEL);
  const table = useGame(state => cardTableForSeat(selectSelf(state)?.seatId ?? ""));
  const close = useGame((state) => state.setWorldPanel);
  const reading = controls.some((control) => control.id === "close-folio");
  const seat = hosted ? cardEvent?.seats.find(({ id }) => id === selfId) : undefined;
  return <div className={`card-seat-hud${reading ? " card-seat-hud-reading" : ""}`}>
    <header className="card-seat-header">
      <div className="card-seat-location"><span>{seat ? "THIS.CARDS EVENT" : table ? `CONFERENCE ROOM ${table.room}` : "THIS DOT HQ · FLOOR 3"}</span>
        <strong>{reading ? "Card reference" : seat ? "Dot Bluff" : table?.title ?? "The card table"}</strong>
        {!reading && <small>{seat ? `Table ${seat.table} of ${cardEvent?.tableCount}` :
          cards?.mode === "solo" ? "Private game · computer opponents" : "Shared office table"}</small>}</div>
      <div className="event-coin-actions">
        <EventCoinBadge />
        {(!hosted || reading) && <button type="button" className="card-seat-exit" onClick={() => reading ? bus.emit("cards:control", "close-folio") : close(null)}>
          {reading ? "Back to table" : "Stand up"} <kbd>Esc</kbd>
        </button>}
      </div>
    </header>
    <footer className="card-seat-footer">
      <p role="status" aria-live="polite">{status}</p>
      <span>{reading ? "← / → turn pages · Esc returns to the table · Tab for controls" : "Click the cards and pieces on the table · Hover to inspect · Tab for keyboard controls"}</span>
    </footer>
    <nav className="card-seat-keyboard" aria-label="Tabletop keyboard controls">
      {controls.map((control) => <button key={control.id} type="button" disabled={control.disabled}
        onClick={() => bus.emit("cards:control", control.id)}>{control.label}</button>)}
    </nav>
    <Toasts />
  </div>;
}
