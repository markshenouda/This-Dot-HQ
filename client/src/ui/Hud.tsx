import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";
import { BASEMENT_FLOOR, GROUND_FLOOR, floorCode, floorLabel } from "@shared/constants";
import { OFFICE_LEVELS, seatById } from "@shared/world";
import { isSoloGame } from "@shared/soloGames";
import { isDancing } from "@shared/danceOff";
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
import { SecurityHud } from "./SecurityHud";
import { Joystick, TouchControls } from "./Joystick";
import { LoadingOverlay } from "./LoadingOverlay";
import { Toasts } from "./Toasts";
import { WorldPanel } from "./WorldPanel";
import { CarriedFood } from "./KitchenPanel";
import { LogoutIcon, MutedIcon, SoundIcon } from "./icons";
import { PresetPortrait } from "./Portrait";
import { net } from "../game/net";
import { mountForRider, personalMountLabel } from "@shared/personalMounts";
import { MountHud } from "./MountHud";
import { PaperPlaneHud, PaperPlaneHitFeedback } from "./PaperPlaneHud";
import { DanceOffHud } from "./DanceOffHud";
import { EventCoinBadge } from "./EventLeaderboard";
import { BlackoutHud } from "./BlackoutHud";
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
  const elevatorOpen = useGame((state) => state.elevatorOpen);
  const setElevatorOpen = useGame((state) => state.setElevatorOpen);
  const worldPanel = useGame((state) => state.worldPanel);
  const scoreboard = useGame((state) => state.scoreboard);
  const setWorldPanel = useGame((state) => state.setWorldPanel);
  const toggleEmoteWheel = useGame((state) => state.toggleEmoteWheel);
  const interact = useGame((state) => state.interact);
  const standUp = useGame((state) => state.standUp);
  const muted = useSyncExternalStore(subscribeAudioMuted, audioMuted, audioMuted);

  const self = view?.players.find((player) => player.id === selfId);
  const personalMount = mountForRider(view, selfId);
  const hostedDance = worldPanel === "dance-off";
  const dancePlaying = hostedDance || (selfId !== null && isDancing(view?.danceOff, selfId));
  const floor = self?.floor ?? GROUND_FLOOR;
  const location = `${floorLabel(floor)} · ${OFFICE_LEVELS[floor].name}`;
  const locationName = floor === GROUND_FLOOR ? "Reception" : OFFICE_LEVELS[floor].name;
  const modalOpen = Boolean(
    emoteWheel || elevatorOpen || worldPanel || scoreboard,
  );
  const promptVisible = prompt && !modalOpen && !touch && !paperPlaneMode && !dancePlaying;
  const atComputer = prompt?.id === "computer";
  const showHud = worldPanel !== "reception" && worldPanel !== "whiteboard" && worldPanel !== "computer" &&
    worldPanel !== "server-console" && worldPanel !== "rack-inspection" && worldPanel !== "conduct" && !elevatorOpen;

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
        } else if (emoteWheel) {
          toggleEmoteWheel(false);
        } else if (atComputer && !event.repeat) {
          event.preventDefault();
          standUp();
        }
        return;
      }

      if (event.key.toLowerCase() === "m" && (!modalOpen || hostedDance) && !paperPlaneMode && !event.repeat) {
        event.preventDefault();
        setAudioMuted(!audioMuted());
        return;
      }

      if (!self?.security && event.key.toLowerCase() === "q" && !modalOpen && !paperPlaneMode && !event.repeat) {
        event.preventDefault();
        toggleEmoteWheel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    self?.security,
    emoteWheel,
    elevatorOpen,
    setElevatorOpen,
    worldPanel,
    scoreboard,
    setWorldPanel,
    modalOpen,
    hostedDance,
    paperPlaneMode,
    toggleEmoteWheel,
    atComputer,
    standUp,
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
          {!self?.security && !dancePlaying && <section className="hud-status" aria-label="Player status">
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
              {!self?.security && !hostedDance && <EventCoinBadge />}
              {!hostedDance && <button
                type="button"
                className="icon-button hud-exit"
                aria-haspopup="dialog"
                onClick={() => setWorldPanel("exit")}
              >
                <LogoutIcon size={18} />
                <span>Exit</span>
              </button>}
            </div>
          </div>
        </>
      )}

      {self?.security ? <>
        <SecurityHud key={self.security.startedAt} visit={self.security} />
      </> : <>
        {promptVisible && (
          <div className="prompt-actions">
            <button type="button" className="prompt-pill" onClick={interact}>
              <kbd>E</kbd>
              <span>{prompt.label}</span>
            </button>
            {atComputer && (
              <button type="button" className="prompt-pill" aria-keyshortcuts="Escape" onClick={standUp}>
                <kbd>Esc</kbd>
                <span>Stand up</span>
              </button>
            )}
            {personalMount && prompt.id === "elevator" && (
              <button type="button" className="prompt-pill" onClick={() => net.interact(`mount:${personalMount.kind}:${personalMount.ownerId}:dismount`)}>
                Hop off {personalMountLabel(personalMount.ownerName, personalMount.kind)}
              </button>
            )}
          </div>
        )}

        <Toasts />
        <PaperPlaneHitFeedback />
        <BlackoutHud />
        <DanceOffHud blocked={(modalOpen && !hostedDance) || view?.building.mode === "blackout"} />
        {showHud && !modalOpen && !dancePlaying && <PaperPlaneHud />}
        {showHud && !modalOpen && !paperPlaneMode && !dancePlaying && self && seatById(self.seatId, floor)?.kind !== "capsule" && <CarriedFood />}
        {!dancePlaying && worldPanel !== "reception" && worldPanel !== "whiteboard" && <Joystick />}
        {!dancePlaying && <TouchControls />}
        <Elevator currentFloor={floor} />
        {worldPanel === PHOTO_BOOTH.id && <Suspense fallback={null}><PhotoBoothPanel /></Suspense>}
        <EmoteWheel />
      </>}
      <WorldPanel />
      <LoadingOverlay />
    </div>
  );
}
