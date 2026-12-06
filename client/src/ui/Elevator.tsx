import { useEffect, useRef, useState } from "react";
import { DISCO_FLOOR, PUBLIC_OFFICE_FLOOR_IDS, floorCode, floorLabel, type FloorId } from "@shared/constants";
import { OFFICE_LEVELS } from "@shared/world";
import { elevatorViewLayout } from "../game/elevatorView";
import { useGame } from "../store";
import { CloseIcon } from "./icons";
import "./elevator.css";

const BUTTON_FLOORS = [...PUBLIC_OFFICE_FLOOR_IDS].sort((a, b) => b - a);

export function Elevator({ currentFloor }: { currentFloor: FloorId }) {
  const open = useGame((state) => state.elevatorOpen);
  const setOpen = useGame((state) => state.setElevatorOpen);
  const travel = useGame((state) => state.takeElevator);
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
  return (
    <dialog
      ref={dialog}
      className="elevator-pov"
      aria-labelledby="elevator-title"
      aria-describedby="elevator-instructions"
      onKeyDown={(event) => {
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
          <p id="elevator-instructions">Press a floor button to travel.</p>
        </div>
        <button
          type="button"
          className="elevator-exit"
          aria-label="Close elevator"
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
        <div className="elevator-floor-display" role="status" aria-label={`Current floor: ${floorLabel(currentFloor)}`}>
          <span className="elevator-display-label">THIS DOT HQ</span>
          <strong>{floorCode(currentFloor)}</strong>
          <span className="elevator-display-status">YOU ARE HERE</span>
        </div>
        <div className="elevator-floor-buttons" role="group" aria-label="Choose a floor">
          {BUTTON_FLOORS.map((floor) => {
            const level = OFFICE_LEVELS[floor];
            const here = floor === currentFloor;
            return (
              <button
                key={floor}
                className={`elevator-floor-button${here ? " is-current" : ""}`}
                type="button"
                aria-label={`${floorLabel(floor)} · ${level.name}${here ? " · Current floor" : ""}`}
                disabled={here}
                autoFocus={floor === firstDestination}
                onClick={() => travel(floor)}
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
        <div className="elevator-panel-footer">
          <div className="elevator-panel-plaque" aria-hidden="true">CAPACITY 8 PERSONS · 630 KG</div>
          <button
            className={`elevator-floor-button elevator-unmarked-button${currentFloor === DISCO_FLOOR ? " is-current" : ""}`}
            type="button"
            aria-label={`${floorLabel(DISCO_FLOOR)}${currentFloor === DISCO_FLOOR ? " · Current floor" : ""}`}
            disabled={currentFloor === DISCO_FLOOR}
            onClick={() => travel(DISCO_FLOOR)}
          >
            <span className="elevator-button-disc" aria-hidden="true">9</span>
          </button>
        </div>
      </div>
      <p className="elevator-pov-hint"><kbd>Esc</kbd> Step out of the elevator</p>
    </dialog>
  );
}
