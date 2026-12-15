import { useEffect, useEffectEvent, useRef, useState } from "react";
import { inputState } from "../game/input";
import { useGame } from "../store";
import { net } from "../game/net";
import { mountForRider, personalMountLabel } from "@shared/personalMounts";

export function Joystick() {
  const touch = useGame((state) => state.touchMode);
  const elevatorOpen = useGame((state) => state.elevatorOpen);
  const worldPanel = useGame((state) => state.worldPanel);
  const emoteWheel = useGame((state) => state.emoteWheel);
  const rosterOpen = useGame((state) => state.rosterOpen);
  const scoreboard = useGame((state) => state.scoreboard);
  const blocked = Boolean(
    elevatorOpen || worldPanel || emoteWheel || rosterOpen || scoreboard,
  );

  useEffect(() => {
    inputState.touch = touch;
  }, [touch]);

  if (!touch) return null;

  return <JoystickPad label="Movement joystick" blocked={blocked} onChange={(x, y) => {
    inputState.joyX = x;
    inputState.joyY = y;
  }} />;
}

interface JoystickPadProps {
  label: string;
  blocked?: boolean;
  horizontal?: boolean;
  onChange: (x: number, y: number, active: boolean) => void;
}

export function JoystickPad({ label, blocked, horizontal, onChange }: JoystickPadProps) {
  const baseRef = useRef<HTMLDivElement>(null);
  const pointerId = useRef<number | null>(null);
  const [active, setActive] = useState(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const reset = () => {
    const id = pointerId.current;
    if (id === null) return;
    pointerId.current = null;
    const base = baseRef.current;
    if (base?.hasPointerCapture(id)) base.releasePointerCapture(id);
    setActive(false);
    setKnob({ x: 0, y: 0 });
    onChange(0, 0, false);
  };
  const resetFromEffect = useEffectEvent(reset);
  const releaseInput = useEffectEvent(() => {
    if (pointerId.current !== null) onChange(0, 0, false);
  });

  useEffect(() => {
    if (blocked) resetFromEffect();
  }, [blocked]);

  useEffect(() => {
    const blur = () => resetFromEffect();
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("blur", blur);
      releaseInput();
    };
  }, []);

  const setVector = (clientX: number, clientY: number) => {
    const rect = baseRef.current?.getBoundingClientRect();
    if (!rect) return;
    const dx = clientX - rect.left - rect.width / 2;
    const dy = horizontal ? 0 : clientY - rect.top - rect.height / 2;
    const travel = rect.width * 0.34;
    const distance = Math.hypot(dx, dy);
    const scale = Math.max(travel, distance);
    const x = dx / scale;
    const y = dy / scale;
    const dead = distance < travel * 0.14 ? 0 : 1;
    onChange(x * dead, y * dead, true);
    setKnob({ x: x * travel, y: y * travel });
  };

  return (
    <div
      ref={baseRef}
      className={`joystick${active ? " is-active" : ""}${blocked ? " is-blocked" : ""}`}
      role="application"
      aria-label={label}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (blocked || pointerId.current !== null || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        pointerId.current = event.pointerId;
        setActive(true);
        setVector(event.clientX, event.clientY);
      }}
      onPointerMove={(event) => {
        if (pointerId.current === event.pointerId) setVector(event.clientX, event.clientY);
      }}
      onPointerUp={(event) => { if (pointerId.current === event.pointerId) reset(); }}
      onPointerCancel={(event) => { if (pointerId.current === event.pointerId) reset(); }}
      onLostPointerCapture={(event) => { if (pointerId.current === event.pointerId) reset(); }}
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
    state.elevatorOpen || state.worldPanel || state.emoteWheel || state.rosterOpen || state.paperPlaneMode || state.scoreboard));
  const interact = useGame((state) => state.interact);
  const standUp = useGame((state) => state.standUp);
  const mount = useGame((state) => mountForRider(state.view, state.selfId));

  if (!touch || blocked || !prompt) return null;

  return (
    <div className="touch-controls">
      {prompt.id === "computer" && <button type="button" className="touch-prompt" onClick={standUp}>Stand up</button>}
      {mount && prompt.id === "elevator" && (
        <button type="button" className="touch-prompt" onClick={() => net.interact(`mount:${mount.kind}:${mount.ownerId}:dismount`)}>
          Hop off {personalMountLabel(mount.ownerName, mount.kind)}
        </button>
      )}
      <button type="button" className="touch-prompt touch-action" onClick={interact}>{prompt.label}</button>
    </div>
  );
}
