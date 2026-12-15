import { useEffect, useRef, useState } from "react";
import { useGame } from "../../store";
import { JoystickPad } from "../Joystick";

interface Point { x: number; y: number; }
interface Round { snake: Point[]; food: Point; direction: Point; score: number; status: "ready" | "playing" | "paused" | "over" | "won"; }
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
function foodFor(snake: Point[]): Point {
  const empty = Array.from({ length: 324 }, (_, index) => ({ x: index % 18, y: Math.floor(index / 18) })).filter((point) => !snake.some((part) => same(point, part)));
  return empty[Math.floor(Math.random() * empty.length)] ?? { x: -1, y: -1 };
}
function fresh(): Round { const snake = [{ x: 8, y: 9 }, { x: 7, y: 9 }, { x: 6, y: 9 }]; return { snake, food: foodFor(snake), direction: { x: 1, y: 0 }, score: 0, status: "ready" }; }

export function SnakeGame({ playerName, foreground }: { playerName: string; foreground: boolean }) {
  const touch = useGame((state) => state.touchMode);
  const key = `clocked-in:branch-os:snake:${playerName.toLowerCase()}`;
  const [round, setRound] = useState<Round>(fresh), [best, setBest] = useState(() => { try { return Math.max(0, Number(localStorage.getItem(key)) || 0); } catch { return 0; } }), [saved, setSaved] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null), game = useRef<HTMLDivElement>(null), queued = useRef<Point | null>(null), current = useRef(round);
  current.current = round;
  useEffect(() => {
    const pause = () => setRound((state) => state.status === "playing" ? { ...state, status: "paused" } : state);
    if (!foreground) pause();
    const hidden = () => { if (document.hidden) pause(); };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, [foreground]);
  useEffect(() => {
    if (round.status !== "playing") return;
    const timer = window.setInterval(() => setRound((state) => {
      if (state.status !== "playing") return state;
      const direction = queued.current ?? state.direction; queued.current = null;
      const head = { x: state.snake[0].x + direction.x, y: state.snake[0].y + direction.y }, eating = same(head, state.food);
      if (head.x < 0 || head.x >= 18 || head.y < 0 || head.y >= 18 || state.snake.slice(0, eating ? undefined : -1).some((part) => same(head, part))) return { ...state, status: "over" };
      const snake = [head, ...state.snake]; if (!eating) snake.pop();
      return { snake, direction, score: state.score + (eating ? 10 : 0), food: eating ? foodFor(snake) : state.food, status: snake.length === 324 ? "won" : "playing" };
    }), 150);
    return () => window.clearInterval(timer);
  }, [round.status]);
  useEffect(() => {
    if (round.score <= best) return;
    setBest(round.score);
    try { localStorage.setItem(key, String(round.score)); setSaved(true); } catch { setSaved(false); }
  }, [round.score, best, key]);
  useEffect(() => {
    const context = canvas.current?.getContext("2d"); if (!context) return;
    context.fillStyle = "#d6dfb4"; context.fillRect(0, 0, 288, 288);
    context.fillStyle = "#9fba7e"; for (let index = 0; index < 324; index++) context.fillRect(index % 18 * 16 + 7, Math.floor(index / 18) * 16 + 7, 2, 2);
    context.fillStyle = "#9c5a42"; context.fillRect(round.food.x * 16 + 3, round.food.y * 16 + 3, 10, 10);
    round.snake.forEach((part, index) => { context.fillStyle = index === 0 ? "#314b31" : "#577747"; context.fillRect(part.x * 16 + 1, part.y * 16 + 1, 14, 14); });
  }, [round]);
  function turn(direction: Point) {
    const { direction: heading } = current.current;
    if (!queued.current && !same(direction, heading) && !same(direction, { x: -heading.x, y: -heading.y })) {
      queued.current = direction;
    }
  }
  function start() { queued.current = null; setRound({ ...fresh(), status: "playing" }); game.current?.focus(); }
  function pause() { setRound((state) => ({ ...state, status: state.status === "playing" ? "paused" : "playing" })); game.current?.focus(); }
  return <div className="os-app arcade-app" ref={game} tabIndex={0} aria-label="Snake arcade" onKeyDown={(event) => {
    const directions: Record<string, Point> = { ArrowUp: { x: 0, y: -1 }, w: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, s: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, a: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, d: { x: 1, y: 0 } };
    if (directions[event.key]) { event.preventDefault(); turn(directions[event.key]); }
    if (event.code === "Space" && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); if (event.repeat) return; if (round.status === "playing" || round.status === "paused") pause(); else start(); }
  }}>
    <div className="arcade-heading"><div><small>DOT ARCADE · 01</small><h3>Snake</h3></div><span>Score <strong aria-label="Snake score">{round.score}</strong></span><span>Best <strong aria-label="Snake high score">{best}</strong></span></div>
    <div className="arcade-board"><canvas ref={canvas} width={288} height={288} aria-label="Snake game board" />{round.status !== "playing" && <div className="arcade-overlay"><strong>{round.status === "ready" ? "One more little round?" : round.status === "paused" ? "Paused" : round.status === "won" ? "You filled the board!" : "Game over"}</strong><button type="button" className="os-primary" onClick={() => round.status === "paused" ? pause() : start()}>{round.status === "paused" ? "Resume game" : round.status === "ready" ? "Start game" : "Play again"}</button></div>}</div>
    <div className="arcade-controls">
      {!touch && <span>Arrows / WASD · Space to pause</span>}
      <button type="button" disabled={round.status !== "playing" && round.status !== "paused"} onClick={pause}>{round.status === "paused" ? "Resume" : "Pause game"}</button>
      {touch ? <JoystickPad label="Snake joystick" blocked={!foreground || round.status !== "playing"}
        onChange={(x, y) => {
          if (Math.max(Math.abs(x), Math.abs(y)) < 0.4) return;
          turn(Math.abs(x) >= Math.abs(y) ? { x: Math.sign(x), y: 0 } : { x: 0, y: Math.sign(y) });
        }} /> : <div className="arcade-dpad" role="group" aria-label="Snake direction">
        {[["Up", 0, -1, "↑"], ["Left", -1, 0, "←"], ["Down", 0, 1, "↓"], ["Right", 1, 0, "→"]].map(([name, x, y, arrow]) => (
          <button key={name} type="button" aria-label={`Snake ${name}`} onClick={() => turn({ x: Number(x), y: Number(y) })}>{arrow}</button>
        ))}
      </div>}
    </div>
    <p className="os-status" role="status">{!saved ? "High score isn’t saved · browser storage is unavailable." : "Collect the dots. Mind the walls. Pauses when you switch apps."}</p>
  </div>;
}
