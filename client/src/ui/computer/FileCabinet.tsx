import { useEffect, useState } from "react";
import { FILES_CHANGED, downloadFile, filesKey, notesKey, removeFile, useDesktopFiles, type DesktopFile } from "./desktopFiles";

interface NoteFile { id: string; title: string; body: string; kind: string; tasks: { text: string; done: boolean }[]; }
function readNotes(name: string): NoteFile[] {
  try { const saved = JSON.parse(localStorage.getItem(notesKey(name)) ?? "null"); return Array.isArray(saved?.notes) ? saved.notes.filter((note: NoteFile) => note && typeof note.id === "string" && typeof note.title === "string" && typeof note.body === "string" && Array.isArray(note.tasks) && note.tasks.every((task) => task && typeof task.text === "string" && typeof task.done === "boolean")) : []; }
  catch { return []; }
}
export function FileCabinet({ playerName, openDrawing, openNote }: { playerName: string; openDrawing: (file: DesktopFile) => void; openNote: (id: string) => void }) {
  const files = useDesktopFiles(playerName);
  const [notes, setNotes] = useState(() => readNotes(playerName)), [folder, setFolder] = useState("all"), [search, setSearch] = useState(""), [selected, setSelected] = useState<string | null>(null), [message, setMessage] = useState(() => { try { localStorage.getItem(filesKey(playerName)); return ""; } catch { return "Your files can’t be loaded · browser storage is unavailable."; } });
  useEffect(() => { const refresh = () => setNotes(readNotes(playerName)); window.addEventListener(FILES_CHANGED, refresh); window.addEventListener("storage", refresh); return () => { window.removeEventListener(FILES_CHANGED, refresh); window.removeEventListener("storage", refresh); }; }, [playerName]);
  const items = [...notes.map((note) => ({ ...note, kind: "note" as const, created: 0, image: "" })), ...files].filter((file) => (folder === "all" || file.kind === folder) && file.title.toLowerCase().includes(search.toLowerCase()));
  const current = items.find((file) => file.id === selected);
  const note = notes.find((file) => file.id === current?.id);
  return <div className="os-app cabinet-app">
    <div className="os-toolbar"><strong>My files</strong><input aria-label="Search files" type="search" placeholder="Find a file…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
    <nav className="cabinet-folders" aria-label="File folders">{[["all", "All files"], ["note", "Notes"], ["drawing", "Drawings"], ["photo", "Photos"]].map(([id, title]) => <button type="button" key={id} aria-pressed={folder === id} onClick={() => { setFolder(id); setSelected(null); }}>{title}</button>)}</nav>
    <div className="cabinet-body"><ul className="cabinet-files" aria-label="Saved files">{items.map((file) => <li key={file.id}><button type="button" aria-label={`${file.title || "Untitled"}, ${file.kind}`} aria-pressed={selected === file.id} onClick={() => { setSelected(file.id); setMessage(""); }}>
      {file.kind === "note" ? <span className="cabinet-note-icon" aria-hidden="true">▤</span> : <img src={file.image} alt="" />}<strong>{file.title || "Untitled"}</strong><small>{file.kind}</small></button></li>)}{!items.length && <li className="cabinet-empty">Nothing here yet. Your notes, drawings, and photo booth pictures will appear here.</li>}</ul>
      {current && <aside className="cabinet-preview" aria-label="File preview"><h3>{current.title || "Untitled"}</h3>{current.kind === "note" ? <div className="cabinet-note-preview">{note?.kind === "checklist" ? note.tasks.map((task, index) => <p key={index}>{task.done ? "☑" : "☐"} {task.text}</p>) : <p>{note?.body || "An empty note, ready for an idea."}</p>}</div> : <img src={current.image} alt={current.title} />}
        <div>{current.kind === "note" ? <button type="button" onClick={() => openNote(current.id)}>Open in Notepad</button> : <><button type="button" onClick={() => downloadFile(current.image, current.title)}>Download PNG</button>{current.kind === "drawing" && <button type="button" onClick={() => openDrawing(current as DesktopFile)}>Open in Dot Paint</button>}<button type="button" onClick={() => { try { removeFile(playerName, current.id); setSelected(null); setMessage("Picture deleted."); } catch { setMessage("Couldn’t delete · browser storage is unavailable."); } }}>Delete picture</button></>}</div></aside>}
    </div><p className="os-status" role="status">{message || `${notes.length} notes · ${files.length}/32 pictures · personal to this browser`}</p>
  </div>;
}
