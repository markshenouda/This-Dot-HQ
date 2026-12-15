import { useEffect, useRef, useState } from "react";
import { BASEMENT_FLOOR, DISCO_FLOOR, PUBLIC_OFFICE_FLOOR_IDS, floorCode, floorLabel, type FloorId } from "@shared/constants";
import { OFFICE_LEVELS } from "@shared/world";
import { REDACTED } from "@shared/mainframe";
import { elevatorViewLayout } from "../game/elevatorView";
import { useGame } from "../store";
import { CloseIcon } from "./icons";
import "./elevator.css";

const BUTTON_FLOORS = [...PUBLIC_OFFICE_FLOOR_IDS].sort((a, b) => b - a);

export function Elevator({ currentFloor }: { currentFloor: FloorId }) {
  const open = useGame((state) => state.elevatorOpen);
  const trip = useGame((state) => state.elevatorTrip);
  const error = useGame((state) => state.elevatorError);
  const setOpen = useGame((state) => state.setElevatorOpen);
  const travel = useGame((state) => state.takeElevator);
  const [unlock, setUnlock] = useState(false);
  useEffect(() => setUnlock(false), [open]);
  const showPassword = (show: boolean) => {
    setUnlock(show);
    useGame.setState({ elevatorError: null });
  };
  const dialog = useRef<HTMLDialogElement>(null);
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const firstDestination = BUTTON_FLOORS.find((floor) => floor !== currentFloor);

  useEffect(() => {
    if (!open) return;
    const resize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [open]);

  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [open]);

  if (!open) return null;
  const layout = elevatorViewLayout(viewport.width, viewport.height);
  const location = currentFloor === DISCO_FLOOR ? REDACTED : floorLabel(currentFloor);
  const displayFloor = trip?.to ?? (unlock ? BASEMENT_FLOOR : currentFloor);
  const displayLabel = trip
    ? `Traveling to ${displayFloor === DISCO_FLOOR ? REDACTED : floorLabel(displayFloor)}`
    : `Current floor: ${location}`;
  return (
    <dialog
      ref={dialog}
      className="elevator-pov"
      aria-labelledby="elevator-title"
      aria-describedby={trip ? undefined : "elevator-instructions"}
      onKeyDown={(event) => {
        if (trip || unlock) return;
        if (event.key === "9" && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && currentFloor !== DISCO_FLOOR) {
          event.preventDefault();
          travel(DISCO_FLOOR);
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        setOpen(false);
      }}
    >
      <header className="elevator-pov-heading">
        <div>
          <h2 id="elevator-title">Elevator</h2>
          {!trip && <p id="elevator-instructions">Press a floor button to travel.</p>}
        </div>
        <button
          type="button"
          className="elevator-exit"
          aria-label="Close elevator"
          disabled={!!trip}
          onClick={() => setOpen(false)}
        >
          <CloseIcon size={18} />
          <span>Step out</span>
        </button>
      </header>
      <div
        className="elevator-wall-panel"
        style={{
          left: layout.left, top: layout.top, width: layout.width, height: layout.height,
          padding: `${layout.width * 0.08}px ${layout.width * 0.07}px`,
        }}
      >
        <div className="elevator-floor-display" role="status" aria-label={displayLabel}>
          <span className="elevator-display-label">{unlock && !trip ? "ACCESS CONTROL" : "DOT/OS · LIFT"}</span>
          <strong>{displayFloor === DISCO_FLOOR ? "––" : floorCode(displayFloor)}</strong>
          <span className="elevator-display-status">{trip ? "TRAVELING" : unlock ? "SERVER ROOM" : "YOU ARE HERE"}</span>
        </div>
        {unlock ? (
          <form className="elevator-access" onSubmit={e => {
            e.preventDefault();
            const input = e.currentTarget.elements.namedItem("password") as HTMLInputElement;
            travel(BASEMENT_FLOOR, input.value);
            input.value = "";
          }}>
            <label>B1 password<input autoFocus name="password" type="password" autoComplete="off" maxLength={64} required disabled={!!trip} /></label>
            {error && <p role="alert">{error}</p>}
            <button type="submit" disabled={!!trip}>Unlock B1</button>
            <button type="button" disabled={!!trip} onClick={() => showPassword(false)}>Back to floors</button>
          </form>
        ) : (
          <div className="elevator-floor-buttons" role="group" aria-label="Choose a floor">
            {BUTTON_FLOORS.map((floor) => {
              const level = OFFICE_LEVELS[floor];
              const here = floor === currentFloor;
              const lit = trip ? trip.to === floor : here;
              return (
                <button
                  key={floor}
                  type="button"
                  className={"elevator-floor-button" + (lit ? " is-lit" : "")}
                  aria-label={floorLabel(floor) + " · " + level.name + (here ? " · Current floor" : "")}
                  disabled={here || !!trip}
                  autoFocus={floor === firstDestination}
                  onClick={() => floor === BASEMENT_FLOOR ? showPassword(true) : travel(floor)}
                >
                  <span className="elevator-button-disc" aria-hidden="true">{floorCode(floor)}</span>
                  <span className="elevator-button-label">
                    <strong>{level.name}</strong>
                    <small>{here ? "Current floor" : floorLabel(floor)}</small>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <div className="elevator-panel-plaque" aria-hidden="true">CAPACITY 8 PERSONS · 630 KG</div>
      </div>
      {!unlock && error && <p className="elevator-pov-hint" role="alert">{error}</p>}
      {!trip && (unlock || !error) && <p className="elevator-pov-hint"><kbd>Esc</kbd> Step out of the elevator</p>}
    </dialog>
  );
}
