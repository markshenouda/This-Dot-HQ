import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { CheckIcon, ClipboardIcon, CloseIcon } from "../icons";
import { notifyFiles } from "./desktopFiles";

interface Task { id: string; text: string; done: boolean; }
interface Note { id: string; title: string; body: string; kind: "note" | "checklist"; tasks: Task[]; }
interface Notebook { notes: Note[]; selected: string; }
const MAX_NOTES = 50;
const MAX_TASKS = 80;
const makeNote = (kind: Note["kind"]): Note => ({ id: crypto.randomUUID(), title: kind === "note" ? "Untitled note" : "Untitled checklist", body: "", kind, tasks: [] });

function loadNotebook(key: string, legacyKey: string): { notebook: Notebook; saved: boolean } {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (saved && Array.isArray(saved.notes)) {
      const notes: Note[] = saved.notes.slice(0, MAX_NOTES).filter((note: Note, index: number, all: Note[]) =>
        note && typeof note.id === "string" && all.findIndex((entry) => entry?.id === note.id) === index &&
        typeof note.title === "string" && typeof note.body === "string" && ["note", "checklist"].includes(note.kind) &&
        Array.isArray(note.tasks) && note.tasks.every((task) => task && typeof task.id === "string" && typeof task.text === "string" && typeof task.done === "boolean"));
      if (notes.length) return { notebook: { notes, selected: notes.some((note) => note.id === saved.selected) ? saved.selected : notes[0].id }, saved: true };
    }
    const note = makeNote("note");
    const legacy = localStorage.getItem(legacyKey);
    if (legacy) { note.title = "My notes"; note.body = legacy; }
    else note.title = "A fresh page";
    return { notebook: { notes: [note], selected: note.id }, saved: true };
  } catch {
    const note = makeNote("note");
    // A malformed newer notebook must not prevent recovery of the original note.
    try { note.body = localStorage.getItem(legacyKey) ?? ""; } catch { /* Keep edits available in memory. */ }
    return { notebook: { notes: [note], selected: note.id }, saved: false };
  }
}

export function ComputerNotepad({ playerName, request }: { playerName: string; request?: { id: string } | null }) {
  const legacyKey = `clocked-in:branch-os:notes:${playerName.toLowerCase()}`;
  const storageKey = `${legacyKey}:v2`;
  const [initial] = useState(() => loadNotebook(storageKey, legacyKey));
  const [notebook, setNotebook] = useState(initial.notebook);
  const [saved, setSaved] = useState(initial.saved);
  const [taskText, setTaskText] = useState("");
  const [deleted, setDeleted] = useState<{ note: Note; index: number } | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const noteList = useRef<HTMLElement>(null);
  const focusNewTitle = useRef(false);
  const note = notebook.notes.find((entry) => entry.id === notebook.selected)!;

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(notebook)); setSaved(true); notifyFiles(); }
    catch { setSaved(false); }
  }, [notebook, storageKey]);
  useEffect(() => {
    if (request) setNotebook((state) => state.notes.some((entry) => entry.id === request.id) ? { ...state, selected: request.id } : state);
  }, [request]);
  useLayoutEffect(() => {
    noteList.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (!focusNewTitle.current) return;
    focusNewTitle.current = false;
    titleInput.current?.focus();
    titleInput.current?.select();
  }, [notebook.selected]);
  useEffect(() => {
    const list = noteList.current;
    if (!list) return;
    const observer = new ResizeObserver(() => {
      if (list.getClientRects().length) list.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  function updateNote(update: Partial<Note>) {
    setNotebook((state) => ({ ...state, notes: state.notes.map((entry) => entry.id === state.selected ? { ...entry, ...update } : entry) }));
  }
  function create(kind: Note["kind"]) {
    if (notebook.notes.length >= MAX_NOTES) return;
    const next = makeNote(kind);
    focusNewTitle.current = true;
    setNotebook((state) => ({ notes: [...state.notes, next], selected: next.id }));
    setTaskText("");
  }
  function deleteNote() {
    const index = notebook.notes.findIndex((entry) => entry.id === note.id);
    setDeleted({ note, index });
    const remaining = notebook.notes.filter((entry) => entry.id !== note.id);
    if (!remaining.length) remaining.push(makeNote("note"));
    setNotebook({ notes: remaining, selected: remaining[Math.min(index, remaining.length - 1)].id });
    setTaskText("");
  }
  function undoDelete() {
    if (!deleted || notebook.notes.length >= MAX_NOTES) return;
    const notes = [...notebook.notes];
    notes.splice(deleted.index, 0, deleted.note);
    setNotebook({ notes, selected: deleted.note.id });
    setDeleted(null);
    setTaskText("");
  }
  function addTask(event: FormEvent) {
    event.preventDefault();
    if (!taskText.trim() || note.tasks.length >= MAX_TASKS) return;
    updateNote({ tasks: [...note.tasks, { id: crypto.randomUUID(), text: taskText.trim(), done: false }] });
    setTaskText("");
  }

  return <div className="branch-notepad">
    <div className="branch-notes-toolbar"><span><ClipboardIcon size={15} /> Your notebook</span><div>
      <button type="button" disabled={notebook.notes.length >= MAX_NOTES} onClick={() => create("note")}>+ Note</button>
      <button type="button" disabled={notebook.notes.length >= MAX_NOTES} onClick={() => create("checklist")}>+ Checklist</button>
    </div></div>
    <div className="branch-notes-body">
      <nav ref={noteList} className="branch-note-list" aria-label="Your notes">{notebook.notes.map((entry) => <button type="button" key={entry.id} aria-current={note.id === entry.id ? "page" : undefined}
        onClick={() => { setNotebook((state) => ({ ...state, selected: entry.id })); setTaskText(""); }}>
        <span className="branch-note-type">{entry.kind === "checklist" ? "CHECKLIST" : "NOTE"}</span>
        <strong>{entry.title.trim() || "Untitled"}</strong><small>{entry.kind === "checklist" ? `${entry.tasks.filter((task) => task.done).length}/${entry.tasks.length} complete` : entry.body.trim().slice(0, 44) || "A little space to think…"}</small>
      </button>)}</nav>
      <div className="branch-note-editor">
        <div className="branch-note-heading"><input ref={titleInput} aria-label="Note title" placeholder="Untitled" value={note.title} maxLength={80} onChange={(event) => updateNote({ title: event.target.value })} />
          <button type="button" className="branch-delete-note" aria-label="Delete note" title="Delete note" onClick={deleteNote}><CloseIcon size={15} /></button></div>
        {note.kind === "note" ? <textarea aria-label="Notes" placeholder="An idea, a reminder, the next great thing…" value={note.body} maxLength={4000} onChange={(event) => updateNote({ body: event.target.value })} />
          : <div className="branch-checklist"><div className="branch-checklist-progress">{note.tasks.filter((task) => task.done).length} of {note.tasks.length} complete</div>
            <ul aria-label="Checklist">{note.tasks.map((task) => <li key={task.id} className={task.done ? "is-done" : ""}>
              <input type="checkbox" aria-label={`Complete ${task.text}`} checked={task.done} onChange={(event) => updateNote({ tasks: note.tasks.map((entry) => entry.id === task.id ? { ...entry, done: event.target.checked } : entry) })} />
              <input aria-label="Task text" value={task.text} maxLength={160} onChange={(event) => updateNote({ tasks: note.tasks.map((entry) => entry.id === task.id ? { ...entry, text: event.target.value } : entry) })} />
              <button type="button" aria-label={`Remove ${task.text}`} onClick={() => updateNote({ tasks: note.tasks.filter((entry) => entry.id !== task.id) })}><CloseIcon size={12} /></button>
            </li>)}</ul>
            <form onSubmit={addTask}><input aria-label="New task" placeholder="Add something to do…" value={taskText} maxLength={160} disabled={note.tasks.length >= MAX_TASKS} onChange={(event) => setTaskText(event.target.value)} /><button type="submit" disabled={!taskText.trim() || note.tasks.length >= MAX_TASKS}>Add</button></form>
            {note.tasks.length >= MAX_TASKS && <p className="branch-note-limit">Checklist full · start another checklist.</p>}
          </div>}
      </div>
    </div>
    {deleted && <div className="branch-note-undo" role="status">Note deleted.<button type="button" disabled={notebook.notes.length >= MAX_NOTES} onClick={undoDelete}>Undo</button><button type="button" aria-label="Dismiss undo" onClick={() => setDeleted(null)}><CloseIcon size={12} /></button></div>}
    <footer className="branch-notes-status"><span role="status" className={saved ? "" : "is-warning"}>{saved && <CheckIcon size={12} />}{saved ? "Saved in this browser" : "Not saved · browser storage unavailable"}</span><span>{notebook.notes.length}/{MAX_NOTES} notes{note.kind === "note" ? ` · ${note.body.length}/4000` : ""}</span></footer>
  </div>;
}
