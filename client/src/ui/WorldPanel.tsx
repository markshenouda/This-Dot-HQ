import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { BOARD_NOTE_LIMIT } from "@shared/activities";
import { isSoloGame } from "@shared/soloGames";
import { isKitchenStation } from "@shared/food";
import { PHOTO_BOOTH } from "@shared/photoBooth";
import { SHOOTOUT_ID } from "@shared/basketball";
import { GROUP_RC_PANEL } from "@shared/rcRace";
import { GROUP_SWAG_PANEL } from "@shared/swagSprint";
import { canAlignMonitor, CRT_HEIGHT, CRT_WIDTH, monitorLayoutWidth, subscribeMonitorViewport } from "../game/computerView";
import { canAlignCopier, COPIER_SCREEN_HEIGHT, COPIER_SCREEN_WIDTH, copierLayoutWidth, subscribeCopierViewport } from "../game/copierView";
import { net } from "../game/net";
import { CARD_EVENT_PANEL, CARD_LONG_TABLE_PANEL } from "@shared/cardGames";
import { GROUP_GOLF_PANEL } from "@shared/deskGolf";
import { useGame } from "../store";
import { ComputerDesktop } from "./ComputerDesktop";
import { CopierPanel } from "./CopierPanel";
import { KitchenPanel } from "./KitchenPanel";
import { ServerPanel } from "./ServerPanel";
import { CloseIcon, CoinIcon, LogoutIcon, SparklesIcon, UsersIcon } from "./icons";

function GameMenu({ onLeave }: { onLeave: () => void }) {
  const close = useGame((state) => state.setWorldPanel);
  const touch = useGame((state) => state.touchMode);
  const toggleRoster = useGame((state) => state.toggleRoster);
  const toggleEmoteWheel = useGame((state) => state.toggleEmoteWheel);
  const setScoreboard = useGame((state) => state.setScoreboard);
  const shootoutResults = useGame((state) => state.view?.shootoutResults);
  const swagResults = useGame((state) => state.view?.swagResults);
  const huntResults = useGame((state) => state.view?.huntResults);
  const cardEventResults = useGame((state) => state.view?.cardEventResults);
  const golfResults = useGame((state) => state.view?.golfResults);
  const hunting = useGame((state) => Boolean(state.view?.hunt?.players.some((hunter) => hunter.id === state.selfId)));
  const actions = [
    { name: "People", detail: "Find your coworkers.", Icon: UsersIcon, action: () => toggleRoster(true) },
    ...(!hunting ? [
      { name: "Emotes", detail: "Send a little hello.", Icon: SparklesIcon, action: () => toggleEmoteWheel(true) },
      { name: "Card table", detail: "Take a seat on Floor 3. Play with coworkers or the computer.", Icon: SparklesIcon, action: () => net.interact("card-table") },
    ] : []),
    { name: "RC leaderboard", detail: "See the latest race results.", Icon: CoinIcon, action: () => setScoreboard("race") },
    ...(shootoutResults ? [{
      name: "Shootout results", detail: "See the latest basketball standings.", Icon: CoinIcon,
      action: () => setScoreboard("shootout"),
    }] : []),
    ...(swagResults ? [{
      name: "Swag Sprint results", detail: "See the latest packing standings.", Icon: CoinIcon,
      action: () => setScoreboard("swag"),
    }] : []),
    ...(huntResults ? [{
      name: "Scavenger Hunt results", detail: "See the latest hunt standings.", Icon: CoinIcon,
      action: () => setScoreboard("hunt"),
    }] : []),
    ...(cardEventResults ? [{
      name: "This.Cards results", detail: "See the latest table or Long Table standings.", Icon: CoinIcon,
      action: () => setScoreboard("card-event"),
    }] : []),
    ...(golfResults ? [{
      name: "Desk Golf results", detail: "See the latest tournament scorecards.", Icon: CoinIcon,
      action: () => setScoreboard("golf"),
    }] : []),
  ];

  return (
    <>
      <div className="game-menu-actions">
        {actions.map(({ name, detail, Icon, action }) => (
          <button type="button" className="secondary-button" aria-label={name} key={name} onClick={() => { close(null); action(); }}>
            <span className="game-menu-icon"><Icon size={20} /></span>
            <span><strong>{name}</strong><small>{detail}</small></span>
          </button>
        ))}
      </div>
      {!touch && (
        <details className="game-menu-controls">
          <summary>Controls</summary>
          <dl>
            <dt>Move</dt><dd><kbd>WASD</kbd></dd>
            <dt>Interact</dt><dd><kbd>E</kbd></dd>
            <dt>Emotes</dt><dd><kbd>Q</kbd></dd>
            <dt>Mute audio</dt><dd><kbd>M</kbd></dd>
          </dl>
        </details>
      )}
      <footer className="game-menu-footer">
        <span>Make yourself at home.</span>
        <button type="button" className="text-button" onClick={() => { close(null); onLeave(); }}>
          Leave office <LogoutIcon size={16} />
        </button>
      </footer>
    </>
  );
}

export function WorldPanel({ onLeave }: { onLeave: () => void }) {
  const panel = useGame((state) => state.worldPanel);
  const close = useGame((state) => state.setWorldPanel);
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const cameraReady = useGame((state) => state.computerViewReady);
  const copierCameraReady = useGame((state) => state.copierViewReady);
  const fitsMonitor = useSyncExternalStore(subscribeMonitorViewport, canAlignMonitor);
  const fitsCopier = useSyncExternalStore(subscribeCopierViewport, canAlignCopier);
  const [note, setNote] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (panel && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [panel]);

  if (!panel || panel === "basketball" || panel === SHOOTOUT_ID || panel === GROUP_RC_PANEL || panel === GROUP_SWAG_PANEL || panel === "card-table" ||
    panel === CARD_EVENT_PANEL || panel === CARD_LONG_TABLE_PANEL ||
    panel === GROUP_GOLF_PANEL || panel === PHOTO_BOOTH.id || isSoloGame(panel)) return null;
  const whiteboard = panel === "whiteboard";
  const computer = panel === "computer";
  const copier = panel === "copier";
  const kitchen = isKitchenStation(panel);
  const titles = { whiteboard: "Office whiteboard", dots: "The Dots", computer: "Office computer", copier: "Copier · Paper Jam", menu: "Take a breather.", vending: "Vending machine", fridge: "Break-room fridge", microwave: "Microwave", "server-console": "On-call terminal" };
  const aligned = computer && fitsMonitor;
  const copierAligned = copier && fitsCopier;
  const ready = computer ? cameraReady : copierAligned ? copierCameraReady : true;
  const player = computer ? view?.players.find((entry) => entry.id === selfId) : undefined;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = note.trim();
    if (!text) return;
    net.writeBoard(text);
    setNote("");
  };

  return (
    <dialog
      ref={dialog}
      className={`elevator-panel world-panel${computer ? " computer-monitor" : ""}${copier ? " copier-panel" : ""}${aligned || copierAligned ? " is-aligned" : ""}${kitchen ? " kitchen-panel" : ""}`}
      style={aligned
        ? { width: monitorLayoutWidth, aspectRatio: CRT_WIDTH / CRT_HEIGHT }
        : copierAligned
          ? { width: copierLayoutWidth, aspectRatio: COPIER_SCREEN_WIDTH / COPIER_SCREEN_HEIGHT }
          : undefined}
      aria-busy={!ready || undefined}
      aria-label={computer ? "Office computer" : panel === "menu" ? "Game menu" : copierAligned ? "Copier · Paper Jam" : undefined}
      aria-labelledby={computer || panel === "menu" || copierAligned ? undefined : "world-panel-title"}
      onCancel={(event) => {
        event.preventDefault();
        close(null);
      }}
    >
      {!computer && !copierAligned && (
        <header className="elevator-header">
          <div><span className="eyebrow">This Dot HQ</span><h2 id="world-panel-title">{titles[panel]}</h2></div>
          <button type="button" className="icon-button ghost" aria-label="Close panel" onClick={() => close(null)}>
            <CloseIcon size={18} />
          </button>
        </header>
      )}
      {panel === "server-console" ? (
        <ServerPanel />
      ) : copier ? (
        <CopierPanel close={() => close(null)} aligned={copierAligned} ready={ready} />
      ) : kitchen ? (
        <KitchenPanel station={panel} close={() => close(null)} />
      ) : computer ? (
        view && player && <ComputerDesktop player={player} close={() => close(null)} />
      ) : whiteboard ? (
        <>
          <ul className="world-panel-list" aria-label="Notes">
            {!view?.board.length && <li>The board is empty.</li>}
            {view?.board.map((item) => (
              <li key={item.id}><strong>{item.author}</strong><span>{item.text}</span></li>
            ))}
          </ul>
          <form className="world-panel-form" onSubmit={submit}>
            <label className="field">
              <span className="field-label">Leave a note</span>
              <input autoFocus value={note} onChange={(event) => setNote(event.target.value)}
                placeholder="What should the office know?" maxLength={BOARD_NOTE_LIMIT} />
            </label>
            <button type="submit" className="primary-button compact" disabled={!note.trim()}>Post note</button>
          </form>
        </>
      ) : panel === "menu" ? (
        <GameMenu onLeave={onLeave} />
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
