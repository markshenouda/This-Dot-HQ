import { useEffect, useState } from "react";
import { PUBLIC_OFFICE_FLOOR_IDS, floorCode, floorLabel, type FloorId } from "@shared/constants";
import type { PlayerView } from "@shared/protocol";
import { OFFICE_LEVELS } from "@shared/world";
import { REDACTED } from "@shared/mainframe";
import { net } from "../../game/net";
import { useGame } from "../../store";
import { ClipboardIcon, UsersIcon } from "../icons";

type Page = "home" | "people" | "floors";

export function DotNet({ player, openNotes }: { player: PlayerView; openNotes: () => void }) {
  const view = useGame((state) => state.view);
  const [page, setPage] = useState<Page>("home");
  const [search, setSearch] = useState("");
  const [floor, setFloor] = useState<"all" | FloorId>("all");
  useEffect(() => { net.computer({ action: "dotnet", page }); }, [page]);

  if (!view?.dotNet) return <div className="dotnet"><p className="dotnet-empty" role="status">Connecting to DOT/OS…</p></div>;
  const { cachedAt, queued } = view.building;
  const cached = cachedAt !== null;
  const online = [...view.dotNet.people].sort((a, b) => a.name.localeCompare(b.name));
  const visible = online.filter((entry) => (floor === "all" || entry.floor === floor) && entry.name.toLowerCase().includes(search.trim().toLowerCase()));
  const board = [...view.board].reverse();
  const onFloor = (id: FloorId) => online.filter((entry) => entry.floor === id).length;

  return <div className={cached ? "dotnet is-cached" : "dotnet"}>
    <div className="dotnet-address"><span className="branch-online-dot" /><span>dotnet / {page}</span><small>DOT/OS · {cached ? "Cached" : "Live"}</small></div>
    <header className="dotnet-header"><strong><span className="dotnet-logo">d.</span> DotNet</strong><nav aria-label="DotNet pages">{(["home", "people", "floors"] as const).map((item) => <button type="button" key={item} aria-current={page === item ? "page" : undefined} onClick={() => setPage(item)}>{item === "home" ? "Home" : item === "people" ? "People" : "Floors"}</button>)}</nav></header>
    {cached && <div className="dotnet-cache" role="status">
      <strong>Offline</strong> Snapshot from {new Date(cachedAt).toISOString().slice(11, 19)} UTC · {queued} queued · Live updates resume after recovery.
    </div>}
    <div className="dotnet-page">
      {page === "home" && <>
        <section className="dotnet-welcome"><span className="dotnet-eyebrow">GOOD PEOPLE. SHARED SPACE.</span><h3>Hey, {player.name}.</h3><p>Pull up a chair. You’re in good company.</p><span className="dotnet-welcome-art" aria-hidden="true">✳</span></section>
        <div className="dotnet-quicklinks"><button type="button" onClick={() => { setFloor("all"); setSearch(""); setPage("people"); }}><UsersIcon size={19} /><span><strong>{online.length} {cached ? "at capture" : "online"}</strong><small>Find your people →</small></span></button><button type="button" onClick={() => setPage("floors")}><span className="dotnet-floor-icon" aria-hidden="true">4</span><span><strong>Four floors</strong><small>Explore the office →</small></span></button><button type="button" onClick={openNotes}><ClipboardIcon size={19} /><span><strong>Your notebook</strong><small>Catch an idea →</small></span></button></div>
        <section className="dotnet-board"><div className="dotnet-section-heading"><h3>On the office board</h3><span>{cached ? "Last synced board" : "Live from the whiteboard"}</span></div>
          {board.length ? <ul>{board.map((note) => <li key={note.id}><span className="dotnet-board-pin" aria-hidden="true" /><p>{note.text}</p><small>Posted by {note.author}</small></li>)}</ul>
            : <div className="dotnet-empty"><ClipboardIcon size={25} /><div><strong>A fresh board, full of possibilities.</strong><p>Leave a note on either conference room whiteboard on Floor 3. It’ll appear here for everyone.</p></div></div>}
        </section>
        {!!view.dotNet.awards.length && <section className="dotnet-awards"><h3>A little recognition</h3>{view.dotNet.awards.map((award, index) => <p key={`${award.title}-${index}`}><strong>{award.title}</strong> · {award.winner}<small>{award.detail}</small></p>)}</section>}
      </>}
      {page === "people" && <>
        <div className="dotnet-page-title"><span className="dotnet-eyebrow">THE OFFICE DIRECTORY</span><h3>Good company.</h3><p>{online.length} coworker{online.length === 1 ? "" : "s"} {cached ? "in this snapshot" : "online right now"}.</p></div>
        <div className="dotnet-filters"><input type="search" aria-label="Find a coworker" placeholder="Find a coworker…" value={search} onChange={(event) => setSearch(event.target.value)} /><select aria-label="Filter people by floor" value={floor} onChange={(event) => setFloor(event.target.value === "all" ? "all" : Number(event.target.value) as FloorId)}><option value="all">All floors</option>{PUBLIC_OFFICE_FLOOR_IDS.map((id) => <option key={id} value={id}>{floorLabel(id)}</option>)}</select></div>
        <ul className="dotnet-people" aria-label={cached ? "Cached coworkers" : "Online coworkers"}>{visible.map((entry) => <li key={entry.id}><span className="dotnet-initial" aria-hidden="true">{entry.name.trim().slice(0, 1).toUpperCase()}</span><div><strong>{entry.name}{entry.id === player.id && <small className="dotnet-you">YOU</small>}</strong><span>{entry.floor === null ? REDACTED : `${floorLabel(entry.floor)} · ${OFFICE_LEVELS[entry.floor].name}`}</span></div><small className="dotnet-presence"><span className="branch-online-dot" />{entry.usingComputer ? "At a computer" : entry.seated ? "Seated" : "Around the office"}</small></li>)}</ul>
        {!visible.length && <p className="dotnet-empty">No coworkers match. Try another name or floor.</p>}
      </>}
      {page === "floors" && <>
        <div className="dotnet-page-title"><span className="dotnet-eyebrow">MAKE YOURSELF AT HOME</span><h3>Around the office.</h3><p>Take the elevator when you’re ready to explore.</p></div>
        <div className="dotnet-floors">{PUBLIC_OFFICE_FLOOR_IDS.map((id) => <article key={id} className={player.floor === id ? "is-here" : ""}><span className="dotnet-floor-number">{floorCode(id)}{id !== 0 && <small>FLOOR</small>}</span><div><h4>{OFFICE_LEVELS[id].name}{player.floor === id && <span className="dotnet-here">YOU ARE HERE</span>}</h4><p>{OFFICE_LEVELS[id].description}</p><button type="button" aria-label={`See people on ${floorLabel(id)}`} onClick={() => { setFloor(id); setSearch(""); setPage("people"); }}>{onFloor(id)} {cached ? "at capture" : "online"} · View people →</button></div></article>)}</div>
      </>}
      <footer className="dotnet-footer"><span>This Dot HQ</span><span><span className="branch-online-dot" />{cached ? "Offline snapshot" : "Live office connection"}</span></footer>
    </div>
  </div>;
}
