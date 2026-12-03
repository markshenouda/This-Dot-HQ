import { useEffect, useRef } from "react";
import { OFFICE_FLOOR_IDS, floorCode, floorLabel, type FloorId } from "@shared/constants";
import { OFFICE_LEVELS } from "@shared/world";
import { OFFSITE_FLOORS } from "@shared/offsite";
import { useGame } from "../store";
import { CloseIcon } from "./icons";

export function Elevator({ currentFloor }: { currentFloor: FloorId }) {
  const open = useGame((state) => state.elevatorOpen);
  const setOpen = useGame((state) => state.setElevatorOpen);
  const travel = useGame((state) => state.takeElevator);
  const isOffsite = useGame((state) => state.isOffsite);
  const dialog = useRef<HTMLDialogElement>(null);
  const firstDestination = OFFICE_FLOOR_IDS.find((floor) => floor !== currentFloor);

  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [open]);

  if (!open) return null;
  return (
    <dialog
      ref={dialog}
      className="elevator-panel"
      aria-labelledby="elevator-title"
      onCancel={(event) => {
        event.preventDefault();
        setOpen(false);
      }}
    >
      <header className="elevator-header">
        <h2 id="elevator-title">Elevator</h2>
        <button
          type="button"
          className="icon-button ghost"
          aria-label="Close elevator"
          onClick={() => setOpen(false)}
        >
          <CloseIcon size={18} />
        </button>
      </header>
      <div className="elevator-destinations">
        {OFFICE_FLOOR_IDS.map((floor) => {
          const level = (isOffsite ? OFFSITE_FLOORS : OFFICE_LEVELS)[floor];
          const here = floor === currentFloor;
          return (
            <button
              key={floor}
              className="elevator-destination"
              type="button"
              aria-label={`${floorLabel(floor)} · ${level.name}${here ? " · Current floor" : ""}`}
              disabled={here}
              autoFocus={floor === firstDestination}
              onClick={() => travel(floor)}
            >
              <span className="elevator-number">{floorCode(floor)}</span>
              <span className="elevator-description">
                <strong>{level.name}</strong>
                <small>{level.description}</small>
              </span>
              {here && <span className="elevator-here">Here</span>}
            </button>
          );
        })}
      </div>
    </dialog>
  );
}
