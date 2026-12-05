import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { EMOTES } from "@shared/constants";
import { EMOTE_EMOJI, EMOTE_LABELS } from "../game/emotes";
import { useGame } from "../store";
import "./emoteWheel.css";

// Leave a small gap between wedges and keep the center open to the office.
function wedge(index: number): { path: string; style: CSSProperties } {
  const angle = index * 45 - 90;
  const point = (degrees: number, radius: number) => {
    const radians = degrees * Math.PI / 180;
    return `${50 + Math.cos(radians) * radius} ${50 + Math.sin(radians) * radius}`;
  };
  return {
    path: `M ${point(angle - 21, 49)} A 49 49 0 0 1 ${point(angle + 21, 49)} L ${point(angle + 21, 24)} A 24 24 0 0 0 ${point(angle - 21, 24)} Z`,
    style: { "--emote-x": `${50 + Math.cos(angle * Math.PI / 180) * 36.5}%`, "--emote-y": `${50 + Math.sin(angle * Math.PI / 180) * 36.5}%` } as CSSProperties,
  };
}
const WEDGES = EMOTES.map((_, index) => wedge(index));

function emoteAt(x: number, y: number, element: HTMLElement): number | null {
  const bounds = element.getBoundingClientRect();
  const dx = (x - bounds.left) / bounds.width * 100 - 50;
  const dy = (y - bounds.top) / bounds.height * 100 - 50;
  const distance = Math.hypot(dx, dy);
  if (distance < 24 || distance > 49) return null;
  return Math.round((Math.atan2(dy, dx) * 180 / Math.PI + 450) % 360 / 45) % EMOTES.length;
}

export function EmoteWheel() {
  const open = useGame((state) => state.emoteWheel);
  const sendEmote = useGame((state) => state.sendEmote);
  const toggle = useGame((state) => state.toggleEmoteWheel);
  const [selected, setSelected] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  useLayoutEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    setSelected(0);
    buttons.current[0]?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);
  if (!open) return null;

  function onKey(event: KeyboardEvent<HTMLElement>) {
    const key = event.key.toLowerCase();
    if (key === "q" || key === "escape") {
      event.preventDefault(); event.stopPropagation();
      if (!event.repeat) toggle(false);
    } else if (["arrowright", "arrowdown", "arrowleft", "arrowup", "home", "end"].includes(key)) {
      event.preventDefault(); event.stopPropagation();
      const next = key === "home" ? 0 : key === "end" ? EMOTES.length - 1
        : (selected + (key === "arrowright" || key === "arrowdown" ? 1 : -1) + EMOTES.length) % EMOTES.length;
      setSelected(next); buttons.current[next]?.focus();
    } else if (/^[1-8]$/.test(key)) {
      event.preventDefault(); event.stopPropagation();
      if (!event.repeat) sendEmote(EMOTES[Number(key) - 1]);
    } else if (key === "tab") {
      event.preventDefault();
      const next = (selected + (event.shiftKey ? -1 : 1) + EMOTES.length) % EMOTES.length;
      setSelected(next); buttons.current[next]?.focus();
    }
  }

  return <div className="modal-backdrop emote-backdrop" role="presentation" onClick={() => toggle(false)}>
    <section className="emote-panel emote-radial-panel" role="dialog" aria-modal="true" aria-label="Office emotes" aria-describedby="emote-wheel-help" onKeyDown={onKey} onClick={(event) => event.stopPropagation()}>
      <div className="emote-orbit" role="group" aria-label="Choose an emote"
        onPointerMove={(event) => { const index = emoteAt(event.clientX, event.clientY, event.currentTarget); if (index !== null) setSelected(index); }}
        onClick={(event) => { if ((event.target as Element).closest("button")) return; const index = emoteAt(event.clientX, event.clientY, event.currentTarget); if (index === null) toggle(false); else sendEmote(EMOTES[index]); }}>
        <svg className="emote-segments" viewBox="0 0 100 100" aria-hidden="true">{WEDGES.map((entry, index) => <path key={index} d={entry.path} className={selected === index ? "is-selected" : ""} />)}</svg>
        {EMOTES.map((emote, index) => <button key={emote} ref={(element) => { buttons.current[index] = element; }} type="button" className={`emote-button emote-wedge${selected === index ? " is-selected" : ""}`} style={WEDGES[index].style}
          aria-label={EMOTE_LABELS[emote]} aria-keyshortcuts={String(index + 1)} tabIndex={selected === index ? 0 : -1}
          onPointerEnter={() => setSelected(index)} onFocus={() => setSelected(index)} onClick={() => sendEmote(emote)}>
          <span className="emote-glyph" aria-hidden="true">{EMOTE_EMOJI[emote]}</span>
        </button>)}
      </div>
      <p className="emote-wheel-sr-help" id="emote-wheel-help">Choose an emote. Use arrow keys or Tab to browse, Enter or keys 1 through 8 to send. Press Q or Escape, or click outside the wheel, to close.</p>
    </section>
  </div>;
}
