import { useEffect, useRef, useState } from "react";
import { inputState } from "../game/input";
import { useGame } from "../store";
import { net } from "../game/net";
import { ridingCreature } from "@shared/creatures";

const MAX_OFFSET = 42;

export function Joystick() {
  const touch = useGame((state) => state.touchMode);
  const elevatorOpen = useGame((state) => state.elevatorOpen);
  const worldPanel = useGame((state) => state.worldPanel);
  const emoteWheel = useGame((state) => state.emoteWheel);
  const rosterOpen = useGame((state) => state.rosterOpen);
  const blocked = Boolean(
    elevatorOpen || worldPanel || emoteWheel || rosterOpen,
  );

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
      className={`joystick${active ? " is-active" : ""}${blocked ? " is-blocked" : ""}`}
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
    </div>
  );
}

export function TouchControls() {
  const touch = useGame((state) => state.touchMode);
  const prompt = useGame((state) => state.prompt);
  const blocked = useGame((state) => Boolean(
    state.elevatorOpen || state.worldPanel || state.emoteWheel || state.rosterOpen || state.paperPlaneMode));
  const interact = useGame((state) => state.interact);
  const standUp = useGame((state) => state.standUp);
  const mount = useGame((state) => ridingCreature(state.view, state.selfId));

  if (!touch || blocked || !prompt) return null;

  return (
    <div className="touch-controls">
      {prompt.id === "computer" && <button type="button" className="touch-prompt" onClick={standUp}>Stand up</button>}
      {mount && prompt.id !== `${mount}:dismount` && <button type="button" className="touch-prompt" onClick={() => net.interact(`${mount}:dismount`)}>Hop off the {mount}</button>}
      <button type="button" className="touch-prompt touch-action" onClick={interact}>{prompt.label}</button>
    </div>
  );
}
