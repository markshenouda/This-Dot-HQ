import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { BOARD_NOTE_LIMIT, SWAG_ITEMS } from "@shared/activities";
import { isSoloGame } from "@shared/soloGames";
import { canAlignMonitor, CRT_HEIGHT, CRT_WIDTH, monitorLayoutWidth, subscribeMonitorViewport } from "../game/computerView";
import { net } from "../game/net";
import { useGame } from "../store";
import { ComputerDesktop } from "./ComputerDesktop";
import { CloseIcon, LinkIcon, LogoutIcon, SparklesIcon, UsersIcon } from "./icons";

function GameMenu({ onLeave }: { onLeave: () => void }) {
  const close = useGame((state) => state.setWorldPanel);
  const isOffsite = useGame((state) => state.isOffsite);
  const touch = useGame((state) => state.touchMode);
  const toggleRoster = useGame((state) => state.toggleRoster);
  const toggleInvite = useGame((state) => state.toggleInvite);
  const toggleEmoteWheel = useGame((state) => state.toggleEmoteWheel);
  const actions = [
    { name: "People", Icon: UsersIcon, action: () => toggleRoster(true) },
    { name: "Invite a coworker", Icon: LinkIcon, action: () => toggleInvite(true) },
    { name: "Emotes", Icon: SparklesIcon, action: () => toggleEmoteWheel(true) },
    { name: isOffsite ? "Leave offsite" : "Leave office", Icon: LogoutIcon, action: onLeave },
  ];

  return (
    <>
      <div className="game-menu-actions">
        {actions.map(({ name, Icon, action }) => (
          <button type="button" className="secondary-button" key={name} onClick={() => { close(null); action(); }}>
            <Icon size={17} /> {name}
          </button>
        ))}
      </div>
      {!touch && (
        <details className="game-menu-controls">
          <summary>Controls</summary>
          <dl>
            <dt><kbd>WASD</kbd></dt><dd>Move</dd>
            <dt><kbd>E</kbd></dt><dd>Interact</dd>
            <dt><kbd>Q</kbd></dt><dd>Emotes</dd>
          </dl>
        </details>
      )}
    </>
  );
}

export function WorldPanel({ onLeave }: { onLeave: () => void }) {
  const panel = useGame((state) => state.worldPanel);
  const close = useGame((state) => state.setWorldPanel);
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const cameraReady = useGame((state) => state.computerViewReady);
  const fitsMonitor = useSyncExternalStore(subscribeMonitorViewport, canAlignMonitor);
  const [note, setNote] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (panel && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [panel]);

  if (!panel || panel === "offsite" || panel === "basketball" || isSoloGame(panel)) return null;
  const whiteboard = panel === "whiteboard";
  const computer = panel === "computer";
  const swagStore = panel === "swag-store";
  const titles = { whiteboard: "Office whiteboard", dots: "The Dots", computer: "Office computer", "swag-store": "Swag Store", menu: "Game menu" };
  const aligned = computer && fitsMonitor;
  const ready = !computer || cameraReady;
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
      className={`elevator-panel world-panel${computer ? " computer-monitor" : ""}${aligned ? " is-aligned" : ""}`}
      style={aligned ? { width: monitorLayoutWidth, aspectRatio: CRT_WIDTH / CRT_HEIGHT } : undefined}
      aria-busy={!ready || undefined}
      aria-label={computer ? "Office computer" : undefined}
      aria-labelledby={computer ? undefined : "world-panel-title"}
      onCancel={(event) => {
        event.preventDefault();
        close(null);
      }}
    >
      {!computer && (
        <header className="elevator-header">
          <h2 id="world-panel-title">{titles[panel]}</h2>
          <button type="button" className="icon-button ghost" aria-label="Close panel" onClick={() => close(null)}>
            <CloseIcon size={18} />
          </button>
        </header>
      )}
      {computer ? (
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
      ) : swagStore ? (
        <ul className="world-panel-list swag-list" aria-label="This Dot swag">
          {SWAG_ITEMS.map((item) => (
            <li key={item.id}>
              <span className="swag-item-icon" aria-hidden="true">{item.icon}</span>
              <div><strong>{item.name}</strong><span>{item.description}</span></div>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="world-panel-list" aria-label="Award winners">
          {!view?.dots.length && <li>Game winners appear here after each offsite round.</li>}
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
