import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { BOARD_CAPACITY, BOARD_NOTE_LIMIT } from "@shared/activities";
import { bus } from "../game/bus";
import { net } from "../game/net";
import { useGame } from "../store";
import { ArrowLeftIcon, CloseIcon } from "./icons";
import "./whiteboard.css";

interface WhiteboardProps {
  note: string;
  setNote: Dispatch<SetStateAction<string>>;
  close(): void;
}

export function Whiteboard({ note, setNote, close }: WhiteboardProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const board = useGame((state) => state.whiteboardView);
  const touch = useGame((state) => state.touchMode);
  const view = useGame((state) => state.view);
  const [feedback, setFeedback] = useState("");
  const building = view?.building;
  const queued = building?.queued ?? 0;
  const full = queued >= BOARD_CAPACITY;

  useLayoutEffect(() => { dialog.current?.showModal(); }, []);

  useEffect(() => {
    setFeedback("");
    return bus.on("board:reply", (receipt) => {
      if ("error" in receipt) return setFeedback(receipt.error);
      setNote((draft) => draft.trim().replace(/\s+/g, " ") === receipt.text ? "" : draft);
      const current = useGame.getState().whiteboardView;
      if (current?.page && !receipt.queued) useGame.setState({ whiteboardView: { ...current, page: 0 } });
      setFeedback(receipt.queued ? "Your note is queued." : "Note posted to DotNet.");
    });
  }, [building?.cachedAt, setNote]);

  const cached = building?.cachedAt != null;
  const notes = view?.board ?? [];
  const pages = board ? Math.ceil(notes.length / (board.columns * board.rows)) : 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = note.trim();
    if (!text || full) return;
    if (!net.connected) return setFeedback("Reconnecting. Try again when the office is back online.");
    net.writeBoard(text);
  };
  return (
    <dialog ref={dialog} className="whiteboard" aria-label="Office whiteboard" aria-busy={!board?.ready || undefined}
      style={board ? { width: board.width, height: board.height } : undefined}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => { event.preventDefault(); close(); }}>
      {board?.ready && <>
        {/* The notes are painted on the wall. Keep a transcript for screen readers. */}
        <ul className="visually-hidden" aria-label="Notes" aria-live="polite">
          {!notes.length && <li>The board is empty.</li>}
          {notes.slice().reverse().map(item => <li key={item.id}>{item.author} — {item.text}</li>)}
        </ul>
        <div className="whiteboard-tools" style={{ height: board.header }}>
          {pages > 1 && <>
            <button type="button" aria-label="Newer notes" disabled={!board.page}
              onClick={() => useGame.setState({ whiteboardView: { ...board, page: board.page - 1 } })}>
              <ArrowLeftIcon />
            </button>
            <span aria-live="polite">{board.page + 1} / {pages}</span>
            <button type="button" aria-label="Older notes" disabled={board.page + 1 >= pages}
              onClick={() => useGame.setState({ whiteboardView: { ...board, page: board.page + 1 } })}>
              <ArrowLeftIcon className="arrow-right" />
            </button>
          </>}
          <button type="button" className="whiteboard-close" aria-label="Close panel" title="Close whiteboard (Esc)" onClick={close}>
            <CloseIcon size={28} />
          </button>
        </div>
        <form style={{ height: board.footer }} onSubmit={submit}>
          <label>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 15 17 3q1-1 2 0l2 2q1 1 0 2L9 19l-6 2zM14 6l4 4M5 15l4 4" />
            </svg>
            <input aria-label="Leave a note" autoFocus={!touch} value={note} onChange={(event) => { setNote(event.target.value); setFeedback(""); }}
              placeholder="Leave a note…" maxLength={BOARD_NOTE_LIMIT} />
            {note && <small>{note.length}/{BOARD_NOTE_LIMIT}</small>}
          </label>
          <button type="submit" disabled={!note.trim() || full}>{cached ? "Queue note" : "Post note"}</button>
          <div className={`board-service${cached ? " is-cached" : ""}`} role="status">
            {cached && <strong>Emergency power · {queued}/{BOARD_CAPACITY} queued </strong>}
            {feedback || (full ? "Queue full. Keep your draft until service returns."
              : cached ? "Notes publish when service returns." : "Shared with every whiteboard and DotNet.")}
          </div>
        </form>
      </>}
    </dialog>
  );
}
