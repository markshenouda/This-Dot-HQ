import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isSoloGame } from "@shared/soloGames";
import { isKitchenStation } from "@shared/food";
import { PHOTO_BOOTH } from "@shared/photoBooth";
import { SHOOTOUT_ID } from "@shared/basketball";
import { GROUP_RC_PANEL } from "@shared/rcRace";
import { GROUP_SWAG_PANEL } from "@shared/swagSprint";
import { canAlignMonitor, COMPACT_DOT9, DOT9_CRT, OFFICE_CRT, rackView, subscribeMonitorViewport } from "../game/computerView";
import { canAlignCopier, COPIER_SCREEN_HEIGHT, COPIER_SCREEN_WIDTH, copierLayoutWidth, subscribeCopierViewport } from "../game/copierView";
import { CARD_EVENT_PANEL, CARD_LONG_TABLE_PANEL } from "@shared/cardGames";
import { DUEL_PANEL } from "@shared/duel";
import { GROUP_GOLF_PANEL } from "@shared/deskGolf";
import { useGame } from "../store";
import { ComputerDesktop } from "./ComputerDesktop";
import { CopierPanel } from "./CopierPanel";
import { DotBoard } from "./DotBoard";
import { KitchenPanel } from "./KitchenPanel";
import { CabinetDisplay } from "./EquipmentPanel";
import { ServerPanel } from "./ServerPanel";
import { TrainingTerminal } from "./SecurityHud";
import { CloseIcon, DoorIcon, SparklesIcon } from "./icons";
import "./reception.css";
import { Whiteboard } from "./Whiteboard";

const RECEPTION_TIPS = [
  "Try Coffee Corner on this floor. Turn right at reception and look for the coffee cart.",
  "Take the elevator to Floor 2. The Swag Store has Sticker Flick and Swag Box Sprint.",
  "Head to Floor 3 for Desk Golf. Look for the putting green by the lounge.",
  "Want a pin for your name tag? Look for The Dots outside Conference Room 2 on Floor 3.",
  "Try a dance emote here at reception. I’ve been practicing.",
];

function ReceptionGreeting({ name }: { name?: string }) {
  const [tip, setTip] = useState(-1);
  const close = useGame((state) => state.setWorldPanel);
  return (
    <>
      <div className="reception-message">
        <strong>DOT-01</strong>
        <p aria-live="polite">{RECEPTION_TIPS[tip] ?? `Welcome${name ? ", " + name : ""}! Need a game tip?`}</p>
      </div>
      <button type="button" className="secondary-button" onClick={() => setTip((tip + 1) % RECEPTION_TIPS.length)}>
        <SparklesIcon size={16} /> {tip < 0 ? "Game tip" : "Next tip"}
      </button>
      <button type="button" className="icon-button" aria-label="Close greeting" onClick={() => close(null)}>
        <CloseIcon size={17} />
      </button>
    </>
  );
}

export function WorldPanel() {
  const leave = useGame((state) => state.leave);
  const panel = useGame((state) => state.worldPanel);
  const close = useGame((state) => state.setWorldPanel);
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const inspected = useGame((state) => state.inspectedRackId);
  const cameraReady = useGame((state) => state.computerViewReady);
  const copierCameraReady = useGame((state) => state.copierViewReady);
  const fitsMonitor = useSyncExternalStore(subscribeMonitorViewport, canAlignMonitor);
  const fitsCopier = useSyncExternalStore(subscribeCopierViewport, canAlignCopier);
  // Keep an unsent draft when the player steps away and returns to any board.
  const [note, setNote] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (panel && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [panel]);

  if (!panel || panel === "basketball" || panel === SHOOTOUT_ID || panel === GROUP_RC_PANEL || panel === GROUP_SWAG_PANEL || panel === "card-table" ||
    panel === CARD_EVENT_PANEL || panel === CARD_LONG_TABLE_PANEL || panel === DUEL_PANEL || panel === "dance-off" ||
    panel === GROUP_GOLF_PANEL || panel === PHOTO_BOOTH.id || isSoloGame(panel)) return null;
  if (panel === "exit") {
    return (
      <dialog ref={dialog} className="confirm-card" aria-label="Leave the office" closedby="any"
        onKeyDown={(event) => event.stopPropagation()} onClose={() => close(null)}>
        <header className="confirm-header"><h2>Leave the office?</h2></header>
        <span className="confirm-icon"><DoorIcon size={26} /></span>
        <form method="dialog" className="confirm-actions">
          <button type="submit" className="secondary-button">Stay</button>
          <button type="button" className="primary-button" onClick={() => void leave()}>Leave office</button>
        </form>
      </dialog>
    );
  }
  if (panel === "reception") {
    return (
      <dialog ref={dialog} className="world-panel reception-greeting" aria-label="DOT-01 at reception"
        onCancel={(event) => { event.preventDefault(); close(null); }}>
        <ReceptionGreeting name={view?.players.find((player) => player.id === selfId)?.name} />
      </dialog>
    );
  }
  if (panel === "dots") {
    return <DotBoard current={view?.players.find((player) => player.id === selfId)?.dotPin}
      awards={view?.dots ?? []} close={() => close(null)} />;
  }
  if (panel === "whiteboard") {
    return <Whiteboard note={note} setNote={setNote} close={() => close(null)} />;
  }
  const computer = panel === "computer";
  const copier = panel === "copier";
  const kitchen = isKitchenStation(panel);
  const titles = { computer: "Office computer", copier: "Copier · Paper Jam", vending: "Vending machine", fridge: "Break-room fridge", microwave: "Microwave", "server-console": "DOT-9 console", "rack-inspection": "Cabinet display" };
  const conduct = panel === "conduct";
  const consoleScreen = panel === "server-console" || conduct;
  const rack = panel === "rack-inspection" && inspected;
  const monitor = computer || consoleScreen || !!rack;
  const crt = rack ? rackView(rack) : consoleScreen ? (fitsMonitor ? DOT9_CRT : COMPACT_DOT9) : OFFICE_CRT;
  const aligned = !!rack || consoleScreen || (computer && fitsMonitor);
  const copierAligned = copier && fitsCopier;
  const ready = monitor ? cameraReady : copierAligned ? copierCameraReady : true;
  const player = computer || conduct ? view?.players.find((entry) => entry.id === selfId) : undefined;
  return (
    <dialog
      ref={dialog}
      className={`elevator-panel world-panel${monitor ? " computer-monitor" : ""}${consoleScreen || rack ? " server-monitor" : ""}${copier ? " copier-panel" : ""}${aligned || copierAligned ? " is-aligned" : ""}${kitchen ? " kitchen-panel" : ""}`}
      style={aligned
        ? crt.layout
        : copierAligned
          ? { width: copierLayoutWidth, aspectRatio: COPIER_SCREEN_WIDTH / COPIER_SCREEN_HEIGHT }
          : undefined}
      aria-busy={!ready || undefined}
      aria-label={computer ? "Office computer" : copierAligned ? "Copier · Paper Jam" : undefined}
      aria-labelledby={computer || copierAligned ? undefined : "world-panel-title"}
      onCancel={(event) => {
        event.preventDefault();
        close(null);
      }}
    >
      {!monitor && !copierAligned && (
        <header className="elevator-header">
          <div><span className="eyebrow">This Dot HQ</span><h2 id="world-panel-title">{titles[panel]}</h2></div>
          <button type="button" className="icon-button ghost" aria-label="Close panel" onClick={() => close(null)}>
            <CloseIcon size={18} />
          </button>
        </header>
      )}
      {conduct ? (
        ready && player?.security && <TrainingTerminal visit={player.security} name={player.name} close={() => close(null)} />
      ) : panel === "server-console" ? (
        <ServerPanel close={() => close(null)} />
      ) : rack ? (
        <CabinetDisplay id={rack} close={() => close(null)} />
      ) : copier ? (
        <CopierPanel close={() => close(null)} aligned={copierAligned} ready={ready} />
      ) : kitchen ? (
        <KitchenPanel station={panel} close={() => close(null)} />
      ) : (
        view && player && <ComputerDesktop player={player} close={() => close(null)} />
      )}
    </dialog>
  );
}
