import { useEffect, useRef, useState } from "react";
import { inputState } from "../game/input";
import { useGame } from "../store";
import { PROMPT_ICONS } from "./icons";

const MAX_OFFSET = 42;

export function Joystick() {
  const touch = useGame((state) => state.touchMode);
  const typing = useGame((state) => state.typing);
  const payday = useGame((state) => state.payday);
  const inviteOpen = useGame((state) => state.inviteOpen);
  const elevatorOpen = useGame((state) => state.elevatorOpen);
  const emoteWheel = useGame((state) => state.emoteWheel);
  const rosterOpen = useGame((state) => state.rosterOpen);
  const chatOpen = useGame((state) => state.chatOpen);
  const working = useGame((state) => state.working);
  const blocked = Boolean(
    typing || payday || inviteOpen || elevatorOpen || emoteWheel || rosterOpen || chatOpen || working,
  );
  const hidden = Boolean(chatOpen || working);

  const baseRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(false);
  const [active, setActive] = useState(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const reset = () => {
    activeRef.current = false;
    setActive(false);
    setKnob({ x: 0, y: 0 });
    inputState.joyX = 0;
    inputState.joyY = 0;
  };

  useEffect(() => {
    inputState.touch = touch;
  }, [touch]);

  useEffect(() => {
    if (blocked) reset();
  }, [blocked]);

  useEffect(() => () => reset(), []);

  if (!touch) return null;

  const setVector = (clientX: number, clientY: number) => {
    const rect = baseRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const distance = Math.hypot(dx, dy);
    const strength = Math.min(1, distance / MAX_OFFSET);
    const nx = distance > 0 ? (dx / distance) * strength : 0;
    const ny = distance > 0 ? (dy / distance) * strength : 0;
    const dead = strength < 0.14 ? 0 : 1;
    inputState.joyX = nx * dead;
    inputState.joyY = ny * dead;
    setKnob({ x: nx * MAX_OFFSET, y: ny * MAX_OFFSET });
  };

  return (
    <div
      ref={baseRef}
      className={`joystick${active ? " is-active" : ""}${blocked ? " is-blocked" : ""}${
        hidden ? " is-hidden" : ""
      }`}
      role="application"
      aria-label="Movement joystick"
      onPointerDown={(event) => {
        if (blocked) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        activeRef.current = true;
        setActive(true);
        setVector(event.clientX, event.clientY);
      }}
      onPointerMove={(event) => {
        if (!activeRef.current) return;
        setVector(event.clientX, event.clientY);
      }}
      onPointerUp={reset}
      onPointerCancel={reset}
      onLostPointerCapture={reset}
    >
      <span className="joystick-ring" aria-hidden="true" />
      <span
        className="joystick-knob"
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        aria-hidden="true"
      />
      <span className="joystick-hint" aria-hidden="true">
        MOVE
      </span>
    </div>
  );
}

export function TouchControls() {
  const touch = useGame((state) => state.touchMode);
  const prompt = useGame((state) => state.prompt);
  const working = useGame((state) => state.working);
  const payday = useGame((state) => state.payday);
  const inviteOpen = useGame((state) => state.inviteOpen);
  const elevatorOpen = useGame((state) => state.elevatorOpen);
  const emoteWheel = useGame((state) => state.emoteWheel);
  const typing = useGame((state) => state.typing);
  const chatOpen = useGame((state) => state.chatOpen);
  const setChatOpen = useGame((state) => state.setChatOpen);
  const toggleEmoteWheel = useGame((state) => state.toggleEmoteWheel);
  const interact = useGame((state) => state.interact);

  if (!touch) return null;
  const blocked = Boolean(payday || inviteOpen || elevatorOpen || emoteWheel || typing || chatOpen || working);
  const hidden = Boolean(chatOpen || working);
  const actionDisabled = !prompt || Boolean(working) || blocked;

  return (
    <div
      className={`touch-controls${blocked ? " is-blocked" : ""}${
        hidden ? " is-hidden" : ""
      }`}
    >
      {prompt && !working && !blocked && (
        <span className="touch-prompt">{prompt.label}</span>
      )}
      <div className="touch-button-row">
        <button
          type="button"
          className={`touch-button small${chatOpen ? " is-on" : ""}`}
          aria-label="Toggle chat"
          onClick={() => setChatOpen(!chatOpen)}
        >
          <span aria-hidden="true">💬</span>
        </button>
        <button
          type="button"
          className="touch-button small"
          aria-label="Open emotes"
          onClick={() => toggleEmoteWheel(true)}
        >
          <span aria-hidden="true">☺</span>
        </button>
        <button
          type="button"
          className="touch-button action"
          aria-label={prompt?.label ?? "Interact"}
          disabled={actionDisabled}
          onClick={interact}
        >
          <span aria-hidden="true">
            {prompt ? PROMPT_ICONS[prompt.icon] ?? "✋" : "—"}
          </span>
        </button>
      </div>
    </div>
  );
}
