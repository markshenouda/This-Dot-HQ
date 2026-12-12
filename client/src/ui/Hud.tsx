import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { BASEMENT_FLOOR, GROUND_FLOOR, floorCode, floorLabel } from "@shared/constants";
import { OFFICE_LEVELS } from "@shared/world";
import { isSoloGame } from "@shared/soloGames";
import { PHOTO_BOOTH } from "@shared/photoBooth";
import { GROUP_RC_PANEL } from "@shared/rcRace";
import { SHOOTOUT_ID } from "@shared/basketball";
import { GROUP_SWAG_PANEL } from "@shared/swagSprint";
import { CARD_EVENT_PANEL, CARD_LONG_TABLE_PANEL } from "@shared/cardGames";
import { DUEL_PANEL } from "@shared/duel";
import { GOLF_ID, GROUP_GOLF_PANEL } from "@shared/deskGolf";
import { useGame } from "../store";
import { BasketballHud } from "./BasketballHud";
import { Elevator } from "./Elevator";
import { EmoteWheel } from "./EmoteWheel";
import { Joystick, TouchControls } from "./Joystick";
import { LoadingOverlay } from "./LoadingOverlay";
import { RosterPanel } from "./RosterPanel";
import { Toasts } from "./Toasts";
import { WorldPanel } from "./WorldPanel";
import { CarriedFood } from "./KitchenPanel";
import { DoorIcon, MenuIcon, MutedIcon, SoundIcon } from "./icons";
import { PresetPortrait } from "./Portrait";
import { net } from "../game/net";
import { ridingCreature } from "@shared/creatures";
import { personalMountLabel } from "@shared/personalMounts";
import { MountHud } from "./MountHud";
import { PaperPlaneHud, PaperPlaneHitFeedback } from "./PaperPlaneHud";
import { DanceOffHud } from "./DanceOffHud";
import { EventCoinBadge } from "./EventLeaderboard";
import { ServerDrillHud } from "./ServerDrillHud";
import { audioMuted, setAudioMuted, subscribeAudioMuted } from "../game/audio";

const SoloGameHud = lazy(() =>
  import("./solo/SoloGameHud").then((module) => ({
    default: module.SoloGameHud,
  })),
);
const CardTable = lazy(() => import("./cards/CardTable").then((module) => ({ default: module.CardTable })));
const LongTable = lazy(() => import("./cards/LongTable").then((module) => ({ default: module.LongTable })));
const DuelTournament = lazy(() => import("./cards/DuelTournament").then(module => ({ default: module.DuelTournament })));
const PhotoBoothPanel = lazy(() => import("./PhotoBoothPanel").then((module) => ({ default: module.PhotoBoothPanel })));

export function Hud() {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const prompt = useGame((state) => state.prompt);
  const touch = useGame((state) => state.touchMode);
  const paperPlaneMode = useGame((state) => state.paperPlaneMode);
  const emoteWheel = useGame((state) => state.emoteWheel);
  const rosterOpen = useGame((state) => state.rosterOpen);
  const elevatorOpen = useGame((state) => state.elevatorOpen);
  const setElevatorOpen = useGame((state) => state.setElevatorOpen);
  const worldPanel = useGame((state) => state.worldPanel);
  const scoreboard = useGame((state) => state.scoreboard);
  const setWorldPanel = useGame((state) => state.setWorldPanel);
  const toggleEmoteWheel = useGame((state) => state.toggleEmoteWheel);
  const toggleRoster = useGame((state) => state.toggleRoster);
  const interact = useGame((state) => state.interact);
  const standUp = useGame((state) => state.standUp);
  const leave = useGame((state) => state.leave);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const muted = useSyncExternalStore(subscribeAudioMuted, audioMuted, audioMuted);

  const self = view?.players.find((player) => player.id === selfId);
  const mount = ridingCreature(view, selfId);
  const personalMount = view?.personalMounts?.find((mount) => mount.riderId === selfId);
  const dancePlaying = view?.danceOff?.phase === "dancing" && Boolean(view.danceOff.participants.some((player) => player.id === selfId && !player.forfeited));
  const floor = self?.floor ?? GROUND_FLOOR;
  const location = `${floorLabel(floor)} · ${OFFICE_LEVELS[floor].name}`;
  const locationName = floor === GROUND_FLOOR ? "Reception" : OFFICE_LEVELS[floor].name;
  const drillShowing = Boolean(view?.serverDrill && view.serverDrill.phase !== "idle");
  const modalOpen = Boolean(
    emoteWheel || rosterOpen || elevatorOpen || worldPanel || leaveOpen || scoreboard,
  );
  const promptVisible = prompt && !modalOpen && !touch && !paperPlaneMode && !dancePlaying;
  const showHud = worldPanel !== "computer" && !elevatorOpen;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || scoreboard) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) &&
        !(event.key === "Escape" && (isSoloGame(worldPanel) || worldPanel === GROUP_RC_PANEL ||
          worldPanel === SHOOTOUT_ID || worldPanel === GROUP_SWAG_PANEL || worldPanel === GROUP_GOLF_PANEL))
      )
        return;

      if (event.key === "Escape") {
        if (worldPanel === DUEL_PANEL) return;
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

      if (event.key.toLowerCase() === "m" && !modalOpen && !paperPlaneMode && !event.repeat) {
        event.preventDefault();
        setAudioMuted(!audioMuted());
        return;
      }

      if (event.key.toLowerCase() === "q" && !modalOpen && !paperPlaneMode && !event.repeat) {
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
    scoreboard,
    setWorldPanel,
    modalOpen,
    paperPlaneMode,
    toggleEmoteWheel,
    toggleRoster,
  ]);

  if (worldPanel === "basketball") return <><BasketballHud touch={touch} /><PaperPlaneHitFeedback /></>;
  if (worldPanel === SHOOTOUT_ID) return <><BasketballHud touch={touch} group /><Toasts /><PaperPlaneHitFeedback /></>;
  if (worldPanel === "card-table" || worldPanel === CARD_EVENT_PANEL) return (
    <>
      <Suspense fallback={null}>
        <CardTable />
      </Suspense>
      <PaperPlaneHitFeedback />
    </>
  );
  if (worldPanel === DUEL_PANEL) return <Suspense fallback={null}><DuelTournament /><Toasts /></Suspense>;
  if (worldPanel === CARD_LONG_TABLE_PANEL) return (
    <>
      <Suspense fallback={null}>
        <LongTable />
      </Suspense>
      <PaperPlaneHitFeedback />
    </>
  );
  if (isSoloGame(worldPanel) || worldPanel === GROUP_RC_PANEL || worldPanel === GROUP_SWAG_PANEL || worldPanel === GROUP_GOLF_PANEL) {
    return (
      <>
        <Suspense fallback={null}>
          <SoloGameHud id={worldPanel === GROUP_RC_PANEL ? "rc-race" : worldPanel === GROUP_SWAG_PANEL ? "swag-sprint" :
            worldPanel === GROUP_GOLF_PANEL ? GOLF_ID : worldPanel}
            touch={touch} group={worldPanel === GROUP_RC_PANEL || worldPanel === GROUP_SWAG_PANEL || worldPanel === GROUP_GOLF_PANEL} />
        </Suspense>
        {(worldPanel === GROUP_RC_PANEL || worldPanel === GROUP_SWAG_PANEL || worldPanel === GROUP_GOLF_PANEL) && <Toasts />}
        <PaperPlaneHitFeedback />
      </>
    );
  }

  return (
    <div className={`hud${touch ? " is-touch" : ""}`}>
      {showHud && (
        <>
          {!dancePlaying && !drillShowing && <section className="hud-status" aria-label="Player status">
            {self && <PresetPortrait preset={self.preset} appearance={self.appearance} name={self.name} className="hud-avatar" />}
            <div className="hud-identity">
              <strong className="hud-player-name">{self?.name ?? "Your office"}</strong>
              <div className="floor-status" role="status" aria-label={location}>
                <span className="floor-code">{floor === BASEMENT_FLOOR ? floorCode(floor) : `${floorCode(floor)}F`}</span>{" "}
                <span className="floor-name">{locationName}</span>
              </div>
              <MountHud />
            </div>
          </section>}

          <div className="hud-top" role="toolbar" aria-label="Office controls">
            <div className="hud-right">
              <button
                type="button"
                className="icon-button hud-audio"
                aria-label={muted ? "Unmute game audio" : "Mute game audio"}
                aria-pressed={muted}
                title={`${muted ? "Unmute" : "Mute"} game audio (M)`}
                onClick={() => setAudioMuted(!muted)}
              >
                {muted ? <MutedIcon size={18} /> : <SoundIcon size={18} />}
              </button>
              <EventCoinBadge />
              <button
                type="button"
                className="icon-button hud-menu"
                aria-label="Game menu"
                onClick={() => setWorldPanel("menu")}
              >
                <MenuIcon size={18} />
                <span>Menu</span>
              </button>
            </div>
          </div>
        </>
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
          {mount && prompt.id !== `${mount}:dismount` && (
            <button type="button" className="prompt-pill" onClick={() => net.interact(`${mount}:dismount`)}>
              Hop off the {mount}
            </button>
          )}
          {personalMount && prompt.id !== `mount:${personalMount.kind}:${personalMount.ownerId}:dismount` && (
            <button type="button" className="prompt-pill" onClick={() => net.interact(`mount:${personalMount.kind}:${personalMount.ownerId}:dismount`)}>
              Hop off {personalMountLabel(personalMount.ownerName, personalMount.kind)}
            </button>
          )}
        </div>
      )}

      <Toasts />
      <PaperPlaneHitFeedback />
      <ServerDrillHud />
      <DanceOffHud blocked={modalOpen} />
      {showHud && !modalOpen && !dancePlaying && <PaperPlaneHud />}
      {showHud && !modalOpen && !paperPlaneMode && !dancePlaying && <CarriedFood />}
      {!dancePlaying && <Joystick />}
      {!dancePlaying && <TouchControls />}
      <RosterPanel />
      <Elevator currentFloor={floor} />
      <WorldPanel onLeave={() => setLeaveOpen(true)} />
      {worldPanel === PHOTO_BOOTH.id && <Suspense fallback={null}><PhotoBoothPanel /></Suspense>}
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
            <header className="confirm-header"><h2>Leave the office?</h2></header>
            <span className="confirm-icon">
              <DoorIcon size={26} />
            </span>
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

      <LoadingOverlay />
    </div>
  );
}
