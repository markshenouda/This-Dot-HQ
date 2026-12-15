import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { DOT_BADGES, type DotId } from "@shared/dots";
import type { DotAward } from "@shared/protocol";
import { dotArtwork } from "../game/dotArtwork";
import { net } from "../game/net";
import { CheckIcon, CloseIcon } from "./icons";
import "./dotBoard.css";

const categories = [...new Set(DOT_BADGES.map((dot) => dot.category))].sort();

interface Props {
  current?: DotId | null;
  awards: DotAward[];
  close: () => void;
}

export function DotBoard({ current, awards, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [choice, setChoice] = useState<DotId>(current ?? DOT_BADGES[0].id);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const term = query.trim().toLowerCase();
  const matches = DOT_BADGES.filter((dot) => (!category || category === dot.category) &&
    (dot.name + " " + dot.description).toLowerCase().includes(term));
  const selected = matches.find((dot) => dot.id === choice) ?? matches[0];
  const wearing = selected && selected.id === current;

  useLayoutEffect(() => { dialog.current?.showModal(); }, []);
  useLayoutEffect(() => {
    grid.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selected, category, term]);

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const columns = Number(getComputedStyle(event.currentTarget).getPropertyValue("--columns"));
    const index = matches.indexOf(selected);
    const next = {
      ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: index - columns,
      ArrowDown: index + columns, Home: 0, End: matches.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (!matches[next]) return;
    setChoice(matches[next].id);
    grid.current?.querySelectorAll("button")[next].focus({ preventScroll: true });
  }

  return (
    <dialog className="dot-board" ref={dialog} aria-labelledby="dot-title"
      onCancel={(event) => { event.preventDefault(); close(); }}
      onKeyDown={(event) => event.stopPropagation()}>
      <header className="dot-header">
        <h2 id="dot-title">The Dots</h2>
        <span className="dot-count" role="status">{matches.length} {matches.length === 1 ? "badge" : "badges"}</span>
        <button type="button" className="dot-close" aria-label="Close pinboard" onClick={close}>
          <CloseIcon size={20} />
        </button>
        <div className="dot-filters">
          <label>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="10" cy="10" r="6.7" /><path d="m15 15 6 6" />
            </svg>
            <input type="search" value={query} placeholder="Search Dots" aria-label="Search Dots"
              onChange={(event) => setQuery(event.target.value)} />
          </label>
          <select value={category} aria-label="Badge category" onChange={(event) => setCategory(event.target.value)}>
            <option value="">All categories</option>
            {categories.map((name) => <option key={name}>{name}</option>)}
          </select>
        </div>
      </header>

      {selected ? <>
        <div className="dot-collection">
          {awards.length > 0 && (
            <details className="dot-awards">
              <summary>Award winners</summary>
              <ul aria-label="Award winners">
                {awards.map((award, index) => <li key={index}>
                  <strong>{award.title}</strong> · {award.winner} · {award.detail}
                </li>)}
              </ul>
            </details>
          )}
          <div className="dot-grid" role="group" aria-label="Dot badges" ref={grid} onKeyDown={navigate}>
            {matches.map((dot) => (
              <button type="button" key={dot.id} aria-pressed={dot === selected} title={dot.name}
                tabIndex={dot === selected ? 0 : -1} onClick={() => setChoice(dot.id)}>
                <img src={dotArtwork(dot.id)} alt={dot.name} loading="lazy" draggable={false} />
                {dot.id === current && <span className="dot-check" role="img" aria-label="Pinned"><CheckIcon size={16} /></span>}
              </button>
            ))}
          </div>
        </div>
        <section className="dot-detail" aria-label="Badge details">
          <div className="dot-hero" aria-hidden="true">
            <img key={selected.id} alt="" src={dotArtwork(selected.id)} draggable={false} />
          </div>
          <div className="dot-caption" aria-live="polite" aria-atomic="true">
            <span>{selected.category}</span>
            <h3>{selected.name}</h3>
            <p>{selected.description}</p>
            <small>{selected.awards} {selected.awards === 1 ? "award" : "awards"} through Q2 2026</small>
          </div>
          <div className="dot-action">
            <button type="button" onClick={() => net.pinDot(wearing ? null : selected.id)} disabled={!net.connected}>
              {wearing ? <CheckIcon size={18} /> : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
                  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m14 3 7 7-3 1-4 5v4L4 10h4l5-4zM9 15l-6 6" />
                </svg>
              )}
              {!net.connected ? "Reconnecting…" : wearing ? "Unpin from my name" : current ? "Swap my pin" : "Pin to my name"}
            </button>
            <small>Everyone in the office can see your pin.</small>
          </div>
        </section>
      </> : (
        <div className="dot-empty">
          <p>No Dots match that search.</p>
          <button type="button" onClick={() => { setQuery(""); setCategory(""); }}>Clear filters</button>
        </div>
      )}
    </dialog>
  );
}
