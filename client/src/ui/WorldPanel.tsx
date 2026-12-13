import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { BOARD_CAPACITY, BOARD_NOTE_LIMIT } from "@shared/activities";
import { isSoloGame } from "@shared/soloGames";
import { isKitchenStation } from "@shared/food";
import { PHOTO_BOOTH } from "@shared/photoBooth";
import { SHOOTOUT_ID } from "@shared/basketball";
import { GROUP_RC_PANEL } from "@shared/rcRace";
import { GROUP_SWAG_PANEL } from "@shared/swagSprint";
import { canAlignMonitor, COMPACT_DOT9, DOT9_CRT, OFFICE_CRT, rackView, subscribeMonitorViewport } from "../game/computerView";
import { canAlignCopier, COPIER_SCREEN_HEIGHT, COPIER_SCREEN_WIDTH, copierLayoutWidth, subscribeCopierViewport } from "../game/copierView";
import { net } from "../game/net";
import { bus } from "../game/bus";
import { CARD_EVENT_PANEL, CARD_LONG_TABLE_PANEL } from "@shared/cardGames";
import { DUEL_PANEL } from "@shared/duel";
import { GROUP_GOLF_PANEL } from "@shared/deskGolf";
import { useGame } from "../store";
import { ComputerDesktop } from "./ComputerDesktop";
import { CopierPanel } from "./CopierPanel";
import { KitchenPanel } from "./KitchenPanel";
import { CabinetDisplay } from "./EquipmentPanel";
import { ServerPanel } from "./ServerPanel";
import { CloseIcon, DoorIcon, SparklesIcon, UsersIcon } from "./icons";
import "./reception.css";

const RECEPTION_TIPS = [
  "Try Coffee Corner on this floor. Turn right at reception and look for the coffee cart.",
  "Take the elevator to Floor 2. The Swag Store has Sticker Flick and Swag Box Sprint.",
  "Head to Floor 3 for Desk Golf. Look for the putting green by the lounge.",
  "Try a dance emote here at reception. I’ve been practicing.",
];

function ReceptionGreeting({ name }: { name?: string }) {
  const [tip, setTip] = useState(-1);
  const close = useGame((state) => state.setWorldPanel);
  const toggleRoster = useGame((state) => state.toggleRoster);
  return (
    <>
      <div className="reception-message">
        <strong>DOT-01</strong>
        <p aria-live="polite">{RECEPTION_TIPS[tip] ?? `Welcome${name ? ", " + name : ""}! Looking for someone or something to play?`}</p>
      </div>
      <div className="reception-actions">
        <button type="button" className="secondary-button" onClick={() => { close(null); toggleRoster(true); }}>
          <UsersIcon size={16} /> Find coworkers
        </button>
        <button type="button" className="secondary-button" onClick={() => setTip((tip + 1) % RECEPTION_TIPS.length)}>
          <SparklesIcon size={16} /> {tip < 0 ? "Game tip" : "Next tip"}
        </button>
      </div>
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
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState("");
  const building = view?.building;
  const queued = building?.queued ?? 0;
  const full = queued >= BOARD_CAPACITY;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    setFeedback("");
    if (panel !== "whiteboard") return;
    return bus.on("board:reply", (receipt) => {
      if ("error" in receipt) return setFeedback(receipt.error);
      setNote((draft) => draft.trim().replace(/\s+/g, " ") === receipt.text ? "" : draft);
      setFeedback(receipt.queued ? "Your note is queued." : "Note posted to DotNet.");
    });
  }, [panel, building?.cachedAt]);

  useEffect(() => {
    if (panel && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [panel]);

  if (!panel || panel === "basketball" || panel === SHOOTOUT_ID || panel === GROUP_RC_PANEL || panel === GROUP_SWAG_PANEL || panel === "card-table" ||
    panel === CARD_EVENT_PANEL || panel === CARD_LONG_TABLE_PANEL || panel === DUEL_PANEL ||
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
  const whiteboard = panel === "whiteboard";
  const computer = panel === "computer";
  const copier = panel === "copier";
  const kitchen = isKitchenStation(panel);
  const titles = { whiteboard: "Office whiteboard", dots: "The Dots", computer: "Office computer", copier: "Copier · Paper Jam", vending: "Vending machine", fridge: "Break-room fridge", microwave: "Microwave", "server-console": "DOT-9 console", "rack-inspection": "Cabinet display" };
  const server = panel === "server-console";
  const rack = panel === "rack-inspection" && inspected;
  const monitor = computer || server || !!rack;
  const crt = rack ? rackView(rack) : server ? (fitsMonitor ? DOT9_CRT : COMPACT_DOT9) : OFFICE_CRT;
  const aligned = !!rack || server || (computer && fitsMonitor);
  const copierAligned = copier && fitsCopier;
  const ready = monitor ? cameraReady : copierAligned ? copierCameraReady : true;
  const player = computer ? view?.players.find((entry) => entry.id === selfId) : undefined;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = note.trim();
    if (!text || full) return;
    if (!net.connected) return setFeedback("Reconnecting. Try again when the office is back online.");
    net.writeBoard(text);
  };

  return (
    <dialog
      ref={dialog}
      className={`elevator-panel world-panel${monitor ? " computer-monitor" : ""}${server || rack ? " server-monitor" : ""}${copier ? " copier-panel" : ""}${aligned || copierAligned ? " is-aligned" : ""}${kitchen ? " kitchen-panel" : ""}`}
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
      {server ? (
        <ServerPanel close={() => close(null)} />
      ) : rack ? (
        <CabinetDisplay id={rack} close={() => close(null)} />
      ) : copier ? (
        <CopierPanel close={() => close(null)} aligned={copierAligned} ready={ready} />
      ) : kitchen ? (
        <KitchenPanel station={panel} close={() => close(null)} />
      ) : computer ? (
        view && player && <ComputerDesktop player={player} close={() => close(null)} />
      ) : whiteboard ? (
        <>
          <div className={`board-service${building?.cachedAt != null ? " is-cached" : ""}`} role="status">
            <strong>{building?.cachedAt != null ? `Emergency power · ${queued}/${BOARD_CAPACITY} queued` : "DOT/OS · Live"}</strong>
            <span>{feedback || (full ? "Queue full. Keep your draft until service returns."
              : building?.cachedAt != null ? "Notes publish to DotNet when service returns."
              : "Shared with every whiteboard and DotNet.")}</span>
          </div>
          <ul className="world-panel-list" aria-label="Notes">
            {!view?.board.length && <li>The board is empty.</li>}
            {view?.board.map((item) => (
              <li key={item.id}><strong>{item.author}</strong><span>{item.text}</span></li>
            ))}
          </ul>
          <form className="world-panel-form" onSubmit={submit}>
            <label className="field">
              <span className="field-label">Leave a note</span>
              <input autoFocus value={note} onChange={(event) => { setNote(event.target.value); setFeedback(""); }}
                placeholder="What should the office know?" maxLength={BOARD_NOTE_LIMIT} />
            </label>
            <button type="submit" className="primary-button compact" disabled={!note.trim() || full}>
              {building?.cachedAt != null ? "Queue note" : "Post note"}
            </button>
          </form>
        </>
      ) : (
        <ul className="world-panel-list" aria-label="Award winners">
          {!view?.dots.length && <li>No awards have been announced.</li>}
          {view?.dots.map((award, index) => (
            <li key={`${award.title}-${index}`}>
              <strong>{award.title}</strong>
              <span>{award.winner} · {award.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </dialog>
  );
}
