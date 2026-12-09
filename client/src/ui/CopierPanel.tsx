import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useGame } from "../store";
import "./copier.css";

const WIDTH = 768;
const HEIGHT = 400;
const PAPER = { x: 150, halfW: 17, halfH: 22 };
const RAIL = 30;
const GRAVITY = 1180;
const FLAP = -405;
const MAX_FALL = 580;
const BASE_SPEED = 178;
const MAX_SPEED = 315;
const ROLLER_WIDTH = 62;
const SPAWN_DISTANCE = 300;
const START_GAP = 252;
const MIN_GAP = 168;

type Phase = "ready" | "playing" | "paused" | "over";

interface Roller {
  x: number;
  gapY: number;
  gapH: number;
  passed: boolean;
}

interface Puff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface Run {
  phase: Phase;
  y: number;
  vy: number;
  rollers: Roller[];
  score: number;
  speed: number;
  time: number;
  flash: number;
  shake: number;
  puffs: Puff[];
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function makeRoller(x: number, score: number, previousY?: number): Roller {
  const gapH = Math.max(MIN_GAP, START_GAP - score * 3.4);
  const minCenter = RAIL + 46 + gapH / 2;
  const maxCenter = HEIGHT - RAIL - 46 - gapH / 2;
  const previous = previousY ?? (minCenter + maxCenter) / 2;
  const minY = Math.max(minCenter, previous - 108);
  const maxY = Math.min(maxCenter, previous + 108);
  const gapY = maxY > minY ? minY + Math.random() * (maxY - minY) : (minCenter + maxCenter) / 2;
  return { x, gapY, gapH, passed: false };
}

function freshRun(phase: Phase = "ready"): Run {
  return {
    phase,
    y: HEIGHT / 2,
    vy: 0,
    rollers: phase === "ready" ? [makeRoller(WIDTH * 0.72, 0, HEIGHT / 2)] : [],
    score: 0,
    speed: BASE_SPEED,
    time: 0,
    flash: 0,
    shake: 0,
    puffs: [],
  };
}

function readBest(key: string): number {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  } catch {
    return 0;
  }
}

function roundRect(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.min(radius, w / 2, h / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + w, y, x + w, y + h, r);
  context.arcTo(x + w, y + h, x, y + h, r);
  context.arcTo(x, y + h, x, y, r);
  context.arcTo(x, y, x + w, y, r);
  context.closePath();
}

function circle(context: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
}

function drawMachine(context: CanvasRenderingContext2D, run: Run, time: number) {
  const background = context.createLinearGradient(0, 0, 0, HEIGHT);
  background.addColorStop(0, "#1b3329");
  background.addColorStop(0.55, "#13251e");
  background.addColorStop(1, "#0b1712");
  context.fillStyle = background;
  context.fillRect(0, 0, WIDTH, HEIGHT);

  // Back-panel seams and circuit traces.
  context.strokeStyle = "rgba(126, 186, 151, 0.15)";
  context.lineWidth = 2;
  for (const x of [180, 360, 540]) {
    context.beginPath();
    context.moveTo(x, RAIL);
    context.lineTo(x, HEIGHT - RAIL);
    context.stroke();
  }
  context.strokeStyle = "rgba(126, 186, 151, 0.19)";
  context.lineWidth = 1.5;
  for (const [x, y, length] of [[232, 70, 70], [466, 94, 84], [596, 340, 74], [286, 354, 52]] as const) {
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + length, y);
    context.lineTo(x + length, y + 14);
    context.stroke();
    context.fillStyle = "rgba(142, 208, 166, 0.36)";
    circle(context, x + length, y + 14, 2.2);
  }
  context.strokeStyle = "rgba(142, 208, 166, 0.08)";
  context.lineWidth = 1;
  for (let y = RAIL + 20; y < HEIGHT - RAIL; y += 28) {
    context.beginPath();
    context.moveTo(20, y);
    context.lineTo(WIDTH - 20, y);
    context.stroke();
  }

  // The scanner bar gives the inside of the machine its little heartbeat.
  const glow = context.createLinearGradient(54, 0, 138, 0);
  glow.addColorStop(0, "rgba(112, 243, 167, 0)");
  glow.addColorStop(0.5, `rgba(129, 255, 183, ${0.18 + Math.sin(time * 3.4) * 0.05})`);
  glow.addColorStop(1, "rgba(112, 243, 167, 0)");
  context.fillStyle = glow;
  context.fillRect(54, RAIL, 84, HEIGHT - RAIL * 2);
  context.fillStyle = "rgba(189, 255, 211, 0.62)";
  context.fillRect(95, RAIL, 2, HEIGHT - RAIL * 2);
  context.fillStyle = "#20332a";
  context.fillRect(82, RAIL, 28, 9);
  context.fillStyle = "#8cc9a4";
  context.fillRect(92, RAIL + 3, 8, 2);

  // Warm fuser glow behind the far end of the paper path.
  const fuser = context.createLinearGradient(WIDTH - 160, 0, WIDTH, 0);
  fuser.addColorStop(0, "rgba(223, 138, 73, 0)");
  fuser.addColorStop(1, "rgba(223, 138, 73, 0.09)");
  context.fillStyle = fuser;
  context.fillRect(WIDTH - 160, RAIL, 160, HEIGHT - RAIL * 2);

  // Guide rails.
  const topRail = context.createLinearGradient(0, 0, 0, RAIL);
  topRail.addColorStop(0, "#3a4a42");
  topRail.addColorStop(1, "#17211c");
  context.fillStyle = topRail;
  context.fillRect(0, 0, WIDTH, RAIL);
  const bottomRail = context.createLinearGradient(0, HEIGHT - RAIL, 0, HEIGHT);
  bottomRail.addColorStop(0, "#17211c");
  bottomRail.addColorStop(1, "#3a4a42");
  context.fillStyle = bottomRail;
  context.fillRect(0, HEIGHT - RAIL, WIDTH, RAIL);
  context.fillStyle = "rgba(0, 0, 0, 0.55)";
  context.fillRect(0, RAIL - 3, WIDTH, 3);
  context.fillRect(0, HEIGHT - RAIL, WIDTH, 3);
  context.fillStyle = "rgba(170, 224, 189, 0.12)";
  context.fillRect(0, RAIL, WIDTH, 1);
  context.fillRect(0, HEIGHT - RAIL - 1, WIDTH, 1);

  for (let x = 24; x < WIDTH; x += 68) {
    context.fillStyle = "rgba(188, 213, 195, 0.34)";
    circle(context, x, RAIL / 2, 2.2);
    circle(context, x, HEIGHT - RAIL / 2, 2.2);
  }
  context.fillStyle = "rgba(165, 208, 183, 0.42)";
  context.font = "8px 'Courier New', monospace";
  context.textAlign = "left";
  context.fillText("PAPER PATH · 01", 18, RAIL / 2 + 3);
  context.textAlign = "right";
  context.fillText("FUSER UNIT · 220V", WIDTH - 18, HEIGHT - RAIL / 2 + 3);
  context.textAlign = "left";

  // Conveyor wheels drift along under the paper path.
  const drift = (time * Math.max(60, run.speed)) % 92;
  for (let x = -92 + drift; x < WIDTH + 92; x += 92) {
    context.fillStyle = "rgba(126, 157, 140, 0.14)";
    circle(context, x, HEIGHT - 13, 9);
    context.fillStyle = "rgba(5, 10, 8, 0.55)";
    circle(context, x, HEIGHT - 13, 3.5);
  }

  // Dust motes in the light.
  for (let i = 0; i < 14; i += 1) {
    const speed = 12 + (i % 4) * 9;
    const x = ((i * 83 - time * speed) % (WIDTH - 60) + WIDTH - 60) % (WIDTH - 60) + 30;
    const y = RAIL + 30 + ((i * 57 + time * (7 + (i % 3) * 4)) % (HEIGHT - RAIL * 2 - 60));
    context.fillStyle = `rgba(157, 218, 176, ${0.05 + (i % 3) * 0.02})`;
    circle(context, x, y, 1.1 + (i % 2) * 0.6);
  }
}

function drawRollerPair(context: CanvasRenderingContext2D, roller: Roller, time: number) {
  const left = roller.x - ROLLER_WIDTH / 2;
  const topEdge = roller.gapY - roller.gapH / 2;
  const bottomEdge = roller.gapY + roller.gapH / 2;

  const drawHousing = (top: number, height: number, upper: boolean) => {
    if (height <= 0) return;
    const gradient = context.createLinearGradient(0, top, 0, top + height);
    gradient.addColorStop(0, upper ? "#4a6055" : "#1a2821");
    gradient.addColorStop(0.35, upper ? "#33473d" : "#22332b");
    gradient.addColorStop(1, upper ? "#1a2821" : "#455c50");
    context.fillStyle = gradient;
    roundRect(context, left, top, ROLLER_WIDTH, height, 6);
    context.fill();
    context.strokeStyle = "rgba(174, 214, 186, 0.44)";
    context.lineWidth = 1.4;
    context.stroke();
    if (height > 34) {
      const rivetY = upper ? top + 11 : top + height - 11;
      context.fillStyle = "rgba(207, 231, 212, 0.55)";
      circle(context, left + 8, rivetY, 2.6);
      circle(context, left + ROLLER_WIDTH - 8, rivetY, 2.6);
      const stripeY = upper ? top + height - 8 : top + 3;
      context.fillStyle = "rgba(231, 190, 108, 0.72)";
      context.fillRect(left + 10, stripeY, ROLLER_WIDTH - 20, 2.4);
    }
  };

  drawHousing(RAIL, topEdge - RAIL, true);
  drawHousing(bottomEdge, HEIGHT - RAIL - bottomEdge, false);

  // Rubber feed rollers at the mouth of each gap.
  const drawLip = (top: number) => {
    const lipHeight = 17;
    const gradient = context.createLinearGradient(0, top, 0, top + lipHeight);
    gradient.addColorStop(0, "#0a0f0c");
    gradient.addColorStop(0.45, "#222b26");
    gradient.addColorStop(1, "#0a0f0c");
    context.fillStyle = gradient;
    roundRect(context, left, top, ROLLER_WIDTH, lipHeight, 5);
    context.fill();
    context.save();
    roundRect(context, left, top, ROLLER_WIDTH, lipHeight, 5);
    context.clip();
    context.strokeStyle = "rgba(149, 176, 160, 0.35)";
    context.lineWidth = 2;
    const offset = (time * 130) % 14;
    for (let stripe = -18; stripe < ROLLER_WIDTH + 18; stripe += 14) {
      context.beginPath();
      context.moveTo(left + stripe + offset, top + lipHeight);
      context.lineTo(left + stripe + 8 + offset, top);
      context.stroke();
    }
    context.restore();
    context.fillStyle = "#81968a";
    circle(context, left + 6, top + lipHeight / 2, 5.2);
    circle(context, left + ROLLER_WIDTH - 6, top + lipHeight / 2, 5.2);
    context.fillStyle = "#2b3831";
    circle(context, left + 6, top + lipHeight / 2, 2.2);
    circle(context, left + ROLLER_WIDTH - 6, top + lipHeight / 2, 2.2);
  };
  drawLip(topEdge - 17);
  drawLip(bottomEdge);

  // Green clearance glow at the mouth.
  context.fillStyle = "rgba(127, 228, 165, 0.22)";
  context.fillRect(left + 2, topEdge - 3, ROLLER_WIDTH - 4, 3);
  context.fillRect(left + 2, bottomEdge, ROLLER_WIDTH - 4, 3);

  // Small feed arrows show where the sheet should slip through.
  const arrowAlpha = 0.34 + Math.sin(time * 5 + roller.x * 0.03) * 0.1;
  context.strokeStyle = `rgba(146, 255, 184, ${arrowAlpha})`;
  context.lineWidth = 2;
  for (const [y, direction] of [[topEdge + 13, 1], [bottomEdge - 13, -1]] as const) {
    context.beginPath();
    context.moveTo(left - 8, y - 4 * direction);
    context.lineTo(left - 3, y);
    context.lineTo(left - 8, y + 4 * direction);
    context.stroke();
  }
}

function drawPaper(context: CanvasRenderingContext2D, run: Run) {
  const bob = run.phase === "ready" ? Math.sin(run.time * 2.3) * 2 : 0;
  const rotation = run.phase === "playing"
    ? clamp(run.vy / 2350, -0.26, 0.3)
    : Math.sin(run.time * 1.4) * 0.045;
  context.save();
  context.translate(PAPER.x, run.y + bob);
  context.rotate(rotation);

  context.fillStyle = "rgba(0, 0, 0, 0.35)";
  roundRect(context, -PAPER.halfW + 4, -PAPER.halfH + 6, PAPER.halfW * 2, PAPER.halfH * 2, 3);
  context.fill();

  const page = context.createLinearGradient(-PAPER.halfW, -PAPER.halfH, PAPER.halfW, PAPER.halfH);
  page.addColorStop(0, "#fffdf4");
  page.addColorStop(0.6, "#efe9d8");
  page.addColorStop(1, "#d8d1bc");
  context.fillStyle = page;
  roundRect(context, -PAPER.halfW, -PAPER.halfH, PAPER.halfW * 2, PAPER.halfH * 2, 3);
  context.fill();

  context.fillStyle = "#b85b52";
  context.fillRect(-11, -15, 9, 3);
  context.fillStyle = "rgba(58, 75, 66, 0.58)";
  for (let i = 0; i < 4; i += 1) {
    context.fillRect(-11, -8 + i * 7, 22 - i * 2.8, 1.5);
  }
  context.fillStyle = "rgba(80, 91, 80, 0.34)";
  context.beginPath();
  context.moveTo(8, -PAPER.halfH);
  context.lineTo(PAPER.halfW, -PAPER.halfH);
  context.lineTo(PAPER.halfW, -PAPER.halfH + 9);
  context.closePath();
  context.fill();
  context.restore();
}

function drawPuffs(context: CanvasRenderingContext2D, run: Run) {
  for (const puff of run.puffs) {
    const alpha = clamp(puff.life / puff.maxLife, 0, 1) * 0.45;
    context.fillStyle = `rgba(210, 247, 220, ${alpha})`;
    circle(context, puff.x, puff.y, 2 + (1 - alpha) * 2.4);
  }
}

function drawFrame(context: CanvasRenderingContext2D, run: Run, time: number) {
  context.clearRect(0, 0, WIDTH, HEIGHT);
  context.save();
  if (run.shake > 0) {
    const amount = run.shake * 5;
    context.translate((Math.random() - 0.5) * amount, (Math.random() - 0.5) * amount);
  }
  drawMachine(context, run, time);
  drawPuffs(context, run);
  for (const roller of run.rollers) drawRollerPair(context, roller, time);
  drawPaper(context, run);

  if (run.flash > 0.01) {
    context.fillStyle = `rgba(164, 255, 190, ${run.flash * 0.1})`;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = `rgba(205, 255, 216, ${run.flash})`;
    context.font = "700 22px 'Courier New', monospace";
    context.textAlign = "left";
    context.fillText("COPIED", PAPER.x + 46, run.y - 34);
  }
  context.restore();
}

function scoreStatusLabel(score: number) {
  return `${score} ${score === 1 ? "copy" : "copies"} printed`;
}

export function CopierPanel({ close, aligned = false, ready = true }: {
  close: () => void;
  aligned?: boolean;
  ready?: boolean;
}) {
  const playerName = useGame((state) => state.view?.players.find((player) => player.id === state.selfId)?.name ?? "employee");
  const touch = useGame((state) => state.touchMode);
  const storageKey = `clocked-in:copier:paper-jam:${playerName.toLowerCase()}`;
  const keyRef = useRef(storageKey);
  keyRef.current = storageKey;

  const [phase, setPhase] = useState<Phase>("ready");
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => readBest(storageKey));
  const [saved, setSaved] = useState(true);
  const [newBest, setNewBest] = useState(false);
  const runRef = useRef<Run>(freshRun());
  const bestRef = useRef(best);
  bestRef.current = best;
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const focusGame = useCallback(() => {
    areaRef.current?.focus({ preventScroll: true });
  }, []);

  const startRun = useCallback(() => {
    const run = freshRun("playing");
    run.y = HEIGHT * 0.43;
    run.vy = FLAP * 0.55;
    const firstRoller = makeRoller(WIDTH - 100, 0, HEIGHT / 2);
    firstRoller.gapY = HEIGHT / 2;
    run.rollers = [firstRoller];
    runRef.current = run;
    setScore(0);
    setNewBest(false);
    setPhase("playing");
    setSaved(true);
    focusGame();
  }, [focusGame]);

  const finishRun = useCallback(() => {
    const run = runRef.current;
    if (run.phase !== "playing") return;
    run.phase = "over";
    run.shake = 1;
    setPhase("over");
    if (run.score > bestRef.current) {
      bestRef.current = run.score;
      setBest(run.score);
      setNewBest(true);
      try {
        localStorage.setItem(keyRef.current, String(run.score));
        setSaved(true);
      } catch {
        setSaved(false);
      }
    }
  }, []);

  const feed = useCallback(() => {
    const run = runRef.current;
    if (run.phase === "ready" || run.phase === "over") {
      startRun();
      return;
    }
    if (run.phase === "paused") {
      run.phase = "playing";
      setPhase("playing");
      focusGame();
      return;
    }
    if (run.phase !== "playing") return;
    run.vy = FLAP;
    for (let i = 0; i < 4; i += 1) {
      run.puffs.push({
        x: PAPER.x - PAPER.halfW - 4 - Math.random() * 10,
        y: run.y + PAPER.halfH - 4 + Math.random() * 8,
        vx: -35 - Math.random() * 45,
        vy: 20 + Math.random() * 40,
        life: 0.34 + Math.random() * 0.16,
        maxLife: 0.5,
      });
    }
    focusGame();
  }, [focusGame, startRun]);

  const pauseRun = useCallback(() => {
    const run = runRef.current;
    if (run.phase === "playing") {
      run.phase = "paused";
      setPhase("paused");
    } else if (run.phase === "paused") {
      run.phase = "playing";
      setPhase("playing");
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(focusGame, 80);
    return () => window.clearTimeout(timer);
  }, [focusGame, ready]);

  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden) return;
      const run = runRef.current;
      if (run.phase !== "playing") return;
      run.phase = "paused";
      setPhase("paused");
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(WIDTH * ratio);
    canvas.height = Math.round(HEIGHT * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    let frame = 0;
    let last = performance.now();

    const update = (dt: number) => {
      const run = runRef.current;
      run.time += dt;
      run.flash = Math.max(0, run.flash - dt * 3.2);
      run.shake = Math.max(0, run.shake - dt * 3.4);
      run.puffs = run.puffs.filter((puff) => {
        puff.life -= dt;
        puff.x += puff.vx * dt;
        puff.y += puff.vy * dt;
        puff.vy += 45 * dt;
        return puff.life > 0;
      });

      if (run.phase === "ready") {
        run.y = HEIGHT / 2 + Math.sin(run.time * 2.3) * 11;
        return;
      }
      if (run.phase !== "playing") return;

      run.vy = Math.min(MAX_FALL, run.vy + GRAVITY * dt);
      run.y += run.vy * dt;
      run.speed = Math.min(MAX_SPEED, BASE_SPEED + run.score * 3.6);

      const lastRoller = run.rollers[run.rollers.length - 1];
      if (!lastRoller || lastRoller.x < WIDTH - SPAWN_DISTANCE) {
        run.rollers.push(makeRoller(WIDTH + ROLLER_WIDTH, run.score, lastRoller?.gapY));
      }
      for (const roller of run.rollers) roller.x -= run.speed * dt;
      run.rollers = run.rollers.filter((roller) => roller.x + ROLLER_WIDTH / 2 > -20);

      for (const roller of run.rollers) {
        if (!roller.passed && roller.x + ROLLER_WIDTH / 2 < PAPER.x - PAPER.halfW) {
          roller.passed = true;
          run.score += 1;
          run.flash = 1;
          setScore(run.score);
        }
        if (Math.abs(roller.x - PAPER.x) < ROLLER_WIDTH / 2 + PAPER.halfW) {
          const gapTop = roller.gapY - roller.gapH / 2;
          const gapBottom = roller.gapY + roller.gapH / 2;
          if (run.y - PAPER.halfH < gapTop || run.y + PAPER.halfH > gapBottom) {
            finishRun();
            return;
          }
        }
      }

      if (run.y - PAPER.halfH <= RAIL + 3 || run.y + PAPER.halfH >= HEIGHT - RAIL - 3) {
        finishRun();
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.034, Math.max(0, (now - last) / 1000));
      last = now;
      update(dt);
      drawFrame(context, runRef.current, now / 1000);
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [aligned, finishRun]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") return;
    if ((event.target as HTMLElement).closest("button")) return;
    if (event.key === " " || event.key === "Spacebar" || event.key === "ArrowUp" || event.key === "w" || event.key === "W") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) feed();
    } else if (event.key === "p" || event.key === "P") {
      event.stopPropagation();
    }
  };

  const handleScreenPointer = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    feed();
  };

  const isNewBest = phase === "over" && newBest;
  const status = phase === "over" ? "PAPER JAM" : phase === "playing" ? "COPYING" : phase === "paused" ? "PAUSED" : "READY";

  const screen = (
    <div
      ref={areaRef}
      className={`copier-screen${aligned ? " is-aligned" : ""}`}
      tabIndex={0}
      role="group"
      aria-label="Paper Jam game. Press Space or tap to ride the air jets through the copier."
      onPointerDown={handleScreenPointer}
    >
      <canvas ref={canvasRef} aria-hidden="true" />
      <div className="copier-scanlines" aria-hidden="true" />
      {phase !== "playing" && (
        <div className="copier-overlay">
          {phase === "ready" && <>
            <small>INTERNAL DIAGNOSTIC · JOB 001</small>
            <h3>Paper Jam</h3>
            <p>You are the copy. Ride the air jets through the rollers and print as many pages as you can.</p>
            <button type="button" className="copier-launch" onClick={feed}>Feed a sheet</button>
          </>}
          {phase === "paused" && <>
            <small>JOB 001 · ON HOLD</small>
            <h3>Paused</h3>
            <p>The rollers are holding your page in place.</p>
            <button type="button" className="copier-launch" onClick={feed}>Resume job</button>
          </>}
          {phase === "over" && <>
            <span className="copier-stamp" aria-hidden="true">PAPER JAM</span>
            <p role="status">The machine ate {score} {score === 1 ? "page" : "pages"}.{isNewBest ? " New personal best!" : ""}</p>
            <button type="button" className="copier-launch" onClick={feed}>Feed another sheet</button>
            <small>{saved ? "HIGH SCORE SAVED IN THIS BROWSER" : "BROWSER STORAGE IS UNAVAILABLE · SCORE NOT SAVED"}</small>
          </>}
        </div>
      )}
      {aligned && (
        <>
          <div className="copier-screen-hud">
            <span className="copier-screen-count">
              <span>COPIES</span>
              <strong aria-live="polite" aria-label={scoreStatusLabel(score)}>{String(score).padStart(3, "0")}</strong>
              <span>BEST</span>
              <strong aria-label={`Best ${scoreStatusLabel(best)}`}>{String(best).padStart(3, "0")}</strong>
            </span>
            <span className={phase === "over" ? "copier-screen-state is-jammed" : "copier-screen-state"}>
              <i aria-hidden="true" /> {status}
            </span>
            <span className="copier-screen-job">JOB 001 · 100%</span>
          </div>
          <div className="copier-screen-keys">
            <button type="button" className="copier-screen-key" onClick={pauseRun} disabled={phase !== "playing" && phase !== "paused"}>
              {phase === "paused" ? "RESUME" : "PAUSE"}
            </button>
            <button type="button" className="copier-screen-key copier-screen-stop" onClick={close}>STOP</button>
          </div>
          <div className="copier-screen-hint" aria-hidden="true">
            {touch ? <><b>TAP</b> · ride the rollers</> : <><b>SPACE</b> or <b>TAP</b> · ride the rollers · <b>ESC</b> · step away</>}
          </div>
        </>
      )}
    </div>
  );

  if (aligned) {
    return <div className="copier-machine is-screen-only" onKeyDown={handleKeyDown}>{screen}</div>;
  }

  return (
    <div className="copier-machine" onKeyDown={handleKeyDown}>
      <div className="copier-machine-head">
        <span className="copier-brand">DOT-TRON 4000</span>
        <span className={phase === "over" ? "copier-status is-jammed" : "copier-status"}>
          <i aria-hidden="true" /> {status}
        </span>
        <span className="copier-trays">TRAY 1 · LETTER · 100%</span>
      </div>

      <div className="copier-body">
        <div className="copier-screen-column">
          <div className="copier-readout">
            <span>COPIES</span>
            <strong aria-live="polite" aria-label={scoreStatusLabel(score)}>{String(score).padStart(3, "0")}</strong>
            <span>BEST</span>
            <strong aria-label={`Best ${scoreStatusLabel(best)}`}>{String(best).padStart(3, "0")}</strong>
            <span className="copier-job">JOB 001 · 100%</span>
          </div>
          {screen}
        </div>

        <div className="copier-side">
          <button type="button" className="copier-feed" aria-label="Feed the paper" onClick={feed}>
            <span className="copier-feed-dot" aria-hidden="true" />
            <strong>{phase === "playing" ? "JET" : "FEED"}</strong>
            <small>{phase === "playing" ? "lift" : "start"}</small>
          </button>
          <button type="button" className="copier-pause" onClick={pauseRun} disabled={phase !== "playing" && phase !== "paused"}>
            {phase === "paused" ? "RESUME" : "PAUSE"}
          </button>
          <button type="button" className="copier-stop" onClick={close}>
            STOP
          </button>
          <div className="copier-keypad" aria-hidden="true">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "OK"].map((key) => <span key={key}>{key}</span>)}
          </div>
          <p className="copier-side-note">COPY · STAPLE · COLLATE</p>
        </div>
      </div>

      <div className="copier-footer">
        <span className="copier-hint">{touch ? <><b>TAP</b> · ride the air jets through the rollers</> : <><b>SPACE</b> or <b>TAP</b> · ride the air jets through the rollers</>}</span>
        <span className="copier-hint">{touch ? <><b>STOP</b> · step away</> : <><b>ESC</b> · step away</>}</span>
      </div>
    </div>
  );
}
