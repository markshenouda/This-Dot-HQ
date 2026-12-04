import { lazy, Suspense, useEffect, useState } from "react";
import { GROUND_FLOOR, floorLabel } from "@shared/constants";
import { OFFICE_LEVELS } from "@shared/world";
import { isSoloGame } from "@shared/soloGames";
import { useGame } from "../store";
import { BasketballHud } from "./BasketballHud";
import { Elevator } from "./Elevator";
import { EmoteWheel } from "./EmoteWheel";
import { Joystick, TouchControls } from "./Joystick";
import { LoadingOverlay } from "./LoadingOverlay";
import { OffsitePanel } from "./OffsitePanel";
import { RosterPanel } from "./RosterPanel";
import { Toasts } from "./Toasts";
import { WorldPanel } from "./WorldPanel";
import { DoorIcon, MenuIcon, SparklesIcon } from "./icons";

const SoloGameHud = lazy(() =>
  import("./solo/SoloGameHud").then((module) => ({
    default: module.SoloGameHud,
  })),
);

export function Hud() {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const offsite = useGame((state) => state.offsite);
  const prompt = useGame((state) => state.prompt);
  const touch = useGame((state) => state.touchMode);
  const emoteWheel = useGame((state) => state.emoteWheel);
  const rosterOpen = useGame((state) => state.rosterOpen);
  const elevatorOpen = useGame((state) => state.elevatorOpen);
  const setElevatorOpen = useGame((state) => state.setElevatorOpen);
  const worldPanel = useGame((state) => state.worldPanel);
  const setWorldPanel = useGame((state) => state.setWorldPanel);
  const toggleEmoteWheel = useGame((state) => state.toggleEmoteWheel);
  const toggleRoster = useGame((state) => state.toggleRoster);
  const interact = useGame((state) => state.interact);
  const standUp = useGame((state) => state.standUp);
  const leave = useGame((state) => state.leave);
  const [leaveOpen, setLeaveOpen] = useState(false);

  const self = view?.players.find((player) => player.id === selfId);
  const floor = self?.floor ?? GROUND_FLOOR;
  const modalOpen = Boolean(
    emoteWheel || rosterOpen || elevatorOpen || worldPanel || leaveOpen,
  );
  const promptVisible = prompt && !modalOpen && !touch;
  const showHud = worldPanel !== "computer";

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) &&
        !(event.key === "Escape" && isSoloGame(worldPanel))
      )
        return;

      if (event.key === "Escape") {
        if (worldPanel) {
          event.preventDefault();
          setWorldPanel(null);
        } else if (elevatorOpen) {
          event.preventDefault();
          setElevatorOpen(false);
        } else if (leaveOpen) {
          setLeaveOpen(false);
        } else if (emoteWheel) {
          toggleEmoteWheel(false);
        } else if (rosterOpen) {
          toggleRoster(false);
        }
        return;
      }

      if (event.key.toLowerCase() === "q" && !modalOpen) {
        event.preventDefault();
        toggleEmoteWheel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    leaveOpen,
    emoteWheel,
    rosterOpen,
    elevatorOpen,
    setElevatorOpen,
    worldPanel,
    setWorldPanel,
    modalOpen,
    toggleEmoteWheel,
    toggleRoster,
  ]);

  if (worldPanel === "basketball") return <BasketballHud touch={touch} />;
  if (isSoloGame(worldPanel)) {
    return (
      <Suspense fallback={null}>
        <SoloGameHud id={worldPanel} touch={touch} />
      </Suspense>
    );
  }

  return (
    <div className={`hud${touch ? " is-touch" : ""}`}>
      {showHud && (
        <div className="hud-top">
          <section className="hud-status" aria-label="Player status">
            <div className="floor-status" role="status">
              {floorLabel(floor)} · {OFFICE_LEVELS[floor].name}
            </div>
          </section>

          <div className="hud-right">
            <button
              type="button"
              className="hud-chip hud-activity"
              onClick={() => setWorldPanel("offsite")}
            >
              <SparklesIcon size={17} />
              <span>Event games</span>
              {offsite?.endsAt ? (
                <i className="hud-live" aria-hidden="true" />
              ) : null}
            </button>
            <button
              type="button"
              className="icon-button"
              title="Game menu"
              aria-label="Game menu"
              onClick={() => setWorldPanel("menu")}
            >
              <MenuIcon size={18} />
            </button>
          </div>
        </div>
      )}

      {promptVisible && (
        <div className="prompt-actions">
          <button type="button" className="prompt-pill" onClick={interact}>
            <kbd>E</kbd>
            <span>{prompt.label}</span>
          </button>
          {prompt.id === "computer" && (
            <button type="button" className="prompt-pill" onClick={standUp}>
              Stand up
            </button>
          )}
        </div>
      )}

      <Toasts />
      <Joystick />
      <TouchControls />
      <RosterPanel />
      <Elevator currentFloor={floor} />
      <WorldPanel onLeave={() => setLeaveOpen(true)} />
      <OffsitePanel />
      <EmoteWheel />

      {leaveOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setLeaveOpen(false)}
        >
          <section
            className="confirm-card"
            role="dialog"
            aria-modal="true"
            aria-label={"Leave the office"}
            onClick={(event) => event.stopPropagation()}
          >
            <span className="confirm-icon">
              <DoorIcon size={26} />
            </span>
            <h2>{"Leave the office?"}</h2>
            <div className="confirm-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setLeaveOpen(false)}
              >
                Stay
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setLeaveOpen(false);
                  void leave();
                }}
              >
                {"Leave office"}
              </button>
            </div>
          </section>
        </div>
      )}

      {touch && (
        <div
          className="rotate-hint"
          role="dialog"
          aria-label="Rotate your device"
        >
          <span className="rotate-phone" aria-hidden="true">
            ⟳
          </span>
          <h2>Rotate to play</h2>
        </div>
      )}
      <LoadingOverlay />
    </div>
  );
}
