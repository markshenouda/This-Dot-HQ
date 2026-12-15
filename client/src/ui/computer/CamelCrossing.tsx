import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { CAMEL_CROSSING } from "@shared/personalMounts";
import { useGame } from "../../store";
import { net } from "../../game/net";

const COLS = 18;
const ROWS = 18;
const CELL = 20;
const SIZE = COLS * CELL;
const START_ROW = 16;
const START_X = 9;
const GOAL_ROW = 1;
const COOLER_X = 9;
const LANE_TOP = 2;
const LANE_BOTTOM = 13;
const LANE_COUNT = LANE_BOTTOM - LANE_TOP + 1;
const SAFE_TOP = LANE_BOTTOM + 1;
const SAFE_BOTTOM = ROWS - 1;
const BOT_TOP = 2.5;
const BOT_BOTTOM = 16.4;
const STEP_MS = 135;
const STAGE_NAMES = ["Morning rush", "Lunch crowd", "Coffee o’clock"];

const COLOR = {
  ink: "#28372f",
  inkSoft: "#5c6b5e",
  paper: "#f7f0dc",
  floor: "#eee3c8",
  floorAlt: "#e4d6b7",
  laneLine: "rgba(115, 95, 64, .28)",
  safe: "#f6efdd",
  safeAlt: "#ece2ca",
  plaza: "#d9e8d4",
  plazaAlt: "#cfe1ca",
  accent: "#2f6b57",
  accentDeep: "#1e4437",
  accentLight: "#78aa88",
  gold: "#d7b25a",
  goldLight: "#f0d58a",
  goldDeep: "#8c682b",
  red: "#b94f43",
  redLight: "#e07a6c",
  redDeep: "#7e332b",
  blue: "#77b7c0",
  blueDeep: "#3f7d86",
  blueLight: "#b9e2e6",
  brown: "#8a5a3b",
  brownLight: "#c99b61",
  brownDeep: "#5b422c",
  cream: "#fff6de",
  shadow: "rgba(54, 46, 32, .18)",
  shadowSoft: "rgba(54, 46, 32, .1)",
  outline: "#5a422d",
} as const;

type VehicleKind = "chair" | "cart" | "rc" | "mail";
type Status = "ready" | "playing" | "paused" | "over" | "won";
type Cause = "traffic" | "thirst";

interface Vehicle {
  lane: number;
  x: number;
  width: number;
  speed: number;
  kind: VehicleKind;
}

interface Bot {
  x: number;
  y: number;
  speed: number;
  direction: 1 | -1;
}

interface Cup { x: number; y: number; }

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  start: number;
  until: number;
}

interface Banner {
  text: string;
  until: number;
}

interface Round {
  status: Status;
  camelX: number;
  camelY: number;
  vehicles: Vehicle[];
  bots: Bot[];
  cup: Cup | null;
  lives: number;
  score: number;
  crossings: number;
  level: number;
  coffees: number;
  thirst: number;
  thirstMax: number;
  combo: number;
  invulnerableUntil: number;
  safeUntil: number;
  hitAt: number;
  shakeUntil: number;
  lastHopAt: number;
  nextMoveAt: number;
  floats: FloatingText[];
  banner: Banner | null;
  cause: Cause;
}

interface HudState {
  status: Status;
  score: number;
  lives: number;
  crossings: number;
  level: number;
  coffees: number;
  thirst: number;
  thirstMax: number;
  combo: number;
  cause: Cause;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function thirstMaxForLevel(level: number): number {
  return Math.max(14, 20 - (level - 1) * 3);
}

function randomCup(avoid?: Cup): Cup {
  for (let attempt = 0; attempt < 30; attempt++) {
    const inTraffic = Math.random() < 0.65;
    const y = inTraffic
      ? LANE_TOP + 1 + Math.floor(Math.random() * (LANE_COUNT - 1))
      : SAFE_TOP + Math.floor(Math.random() * (SAFE_BOTTOM - SAFE_TOP + 1));
    const cup = { x: 1 + Math.floor(Math.random() * (COLS - 2)), y };
    if (cup.x === START_X && cup.y === START_ROW) continue;
    if (avoid && cup.x === avoid.x && cup.y === avoid.y) continue;
    return cup;
  }
  const fallback = { x: 2, y: SAFE_TOP + 1 };
  return avoid && fallback.x === avoid.x && fallback.y === avoid.y ? { x: 3, y: SAFE_TOP + 1 } : fallback;
}

function laneVehicle(lane: number, index: number, count: number, level: number): Vehicle {
  const kind: VehicleKind = lane < 4 ? "chair" : lane < 8 ? "cart" : lane < 10 ? "rc" : "mail";
  const width = kind === "chair" || kind === "rc" ? 1 : 2;
  const direction = (lane + level) % 2 === 0 ? 1 : -1;
  const span = COLS + width + 3;
  const spacing = span / count;
  const jitter = Math.random() * Math.max(0.5, spacing - width - 1.6);
  const speed = (0.95 + lane * 0.055) * (1 + (level - 1) * 0.22) * (0.9 + Math.random() * 0.2);
  return {
    lane,
    x: -width + index * spacing + jitter,
    width,
    speed: speed * direction,
    kind,
  };
}

function buildTraffic(level: number): Vehicle[] {
  const vehicles: Vehicle[] = [];
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    const count = lane < 4 && level === 1 ? 2 : 3;
    for (let index = 0; index < count; index++) vehicles.push(laneVehicle(lane, index, count, level));
  }
  return vehicles;
}

function buildBots(level: number): Bot[] {
  const count = level >= 3 ? 2 : 1;
  const speed = 1.25 + level * 0.3;
  const columns = Array.from({ length: COLS - 4 }, (_, index) => index + 3);
  for (let index = columns.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [columns[index], columns[other]] = [columns[other], columns[index]];
  }
  return columns.slice(0, count).map((x, index) => ({
    x,
    y: BOT_TOP + 2 + index * 5,
    speed,
    direction: index % 2 === 0 ? 1 : -1,
  }));
}

function freshRound(): Round {
  return {
    status: "ready",
    camelX: START_X,
    camelY: START_ROW,
    vehicles: buildTraffic(1),
    bots: buildBots(1),
    cup: randomCup(),
    lives: 3,
    score: 0,
    crossings: 0,
    level: 1,
    coffees: 0,
    thirst: thirstMaxForLevel(1),
    thirstMax: thirstMaxForLevel(1),
    combo: 1,
    invulnerableUntil: 0,
    safeUntil: 0,
    hitAt: 0,
    shakeUntil: 0,
    lastHopAt: 0,
    nextMoveAt: 0,
    floats: [],
    banner: null,
    cause: "traffic",
  };
}

function toHud(round: Round): HudState {
  return {
    status: round.status,
    score: round.score,
    lives: round.lives,
    crossings: round.crossings,
    level: round.level,
    coffees: round.coffees,
    thirst: Math.round(round.thirst * 4) / 4,
    thirstMax: round.thirstMax,
    combo: round.combo,
    cause: round.cause,
  };
}

function sameHud(left: HudState, right: HudState): boolean {
  return left.status === right.status && left.score === right.score && left.lives === right.lives &&
    left.crossings === right.crossings && left.level === right.level && left.coffees === right.coffees &&
    left.thirst === right.thirst && left.thirstMax === right.thirstMax && left.combo === right.combo &&
    left.cause === right.cause;
}

function hitsVehicle(round: Round): boolean {
  const camelLeft = round.camelX + 0.22;
  const camelRight = round.camelX + 0.78;
  for (const vehicle of round.vehicles) {
    if (vehicle.lane + LANE_TOP !== round.camelY) continue;
    const left = vehicle.x + 0.1;
    const right = vehicle.x + vehicle.width - 0.1;
    if (camelRight > left && camelLeft < right) return true;
  }
  return false;
}

function hitsBot(round: Round): boolean {
  for (const bot of round.bots) {
    if (Math.abs(bot.x - round.camelX) < 0.7 && Math.abs(bot.y - round.camelY) < 0.7) return true;
  }
  return false;
}

function loseLife(round: Round, now: number, cause: Cause): void {
  if (now < round.invulnerableUntil) return;
  const hitX = round.camelX;
  const hitY = round.camelY;
  round.lives -= 1;
  round.cause = cause;
  round.combo = 1;
  round.hitAt = now;
  round.shakeUntil = now + 320;
  round.invulnerableUntil = now + 1_500;
  round.safeUntil = now + 600;
  round.camelX = START_X;
  round.camelY = START_ROW;
  round.thirstMax = thirstMaxForLevel(round.level);
  round.thirst = round.thirstMax;
  round.floats.push({
    x: hitX,
    y: hitY,
    text: cause === "thirst" ? "THIRSTY!" : "OUCH!",
    color: COLOR.redLight,
    start: now,
    until: now + 1_000,
  });
  if (round.lives <= 0) {
    round.status = "over";
    round.banner = null;
  }
}

function collectCup(round: Round, now: number): void {
  const cup = round.cup;
  if (!cup) return;
  round.coffees += 1;
  const points = 25 * round.combo;
  round.score += points;
  round.thirst = Math.min(round.thirstMax, round.thirst + 3);
  if (round.coffees % 3 === 0 && round.lives < 5) round.lives += 1;
  round.floats.push({
    x: cup.x,
    y: cup.y,
    text: `+${points} · +3s`,
    color: COLOR.goldLight,
    start: now,
    until: now + 1_000,
  });
  round.cup = randomCup({ x: round.camelX, y: round.camelY });
}

function crossGoal(round: Round, now: number): void {
  const points = (100 * round.level + Math.ceil(round.thirst) * 10) * round.combo;
  round.score += points;
  round.crossings += 1;
  round.floats.push({
    x: round.camelX,
    y: round.camelY,
    text: `+${points}`,
    color: COLOR.accentLight,
    start: now,
    until: now + 1_200,
  });
  if (round.crossings >= CAMEL_CROSSING.unlockCrossings) {
    round.status = "won";
    round.banner = null;
    round.floats = [];
    return;
  }
  round.level += 1;
  round.combo = Math.min(5, round.combo + 1);
  round.thirstMax = thirstMaxForLevel(round.level);
  round.thirst = round.thirstMax;
  round.vehicles = buildTraffic(round.level);
  round.bots = buildBots(round.level);
  round.cup = randomCup({ x: START_X, y: START_ROW });
  round.camelX = START_X;
  round.camelY = START_ROW;
  round.safeUntil = now + 900;
  round.invulnerableUntil = now + 700;
  round.floats = [];
  round.banner = {
    text: `STAGE ${round.level} · ${STAGE_NAMES[round.level - 1]}`,
    until: now + 1_900,
  };
}

function stepRound(round: Round, dt: number, now: number): void {
  for (const vehicle of round.vehicles) {
    vehicle.x += vehicle.speed * dt;
    if (vehicle.speed > 0 && vehicle.x > COLS + 1.5) vehicle.x = -vehicle.width - 1.5;
    if (vehicle.speed < 0 && vehicle.x < -vehicle.width - 1.5) vehicle.x = COLS + 1.5;
  }
  for (const bot of round.bots) {
    bot.y += bot.speed * bot.direction * dt;
    if (bot.y > BOT_BOTTOM) {
      bot.y = BOT_BOTTOM;
      bot.direction = -1;
    } else if (bot.y < BOT_TOP) {
      bot.y = BOT_TOP;
      bot.direction = 1;
    }
  }
  round.thirst = Math.max(0, round.thirst - dt);
  if (round.thirst <= 0) {
    loseLife(round, now, "thirst");
  } else if (now >= round.invulnerableUntil && (hitsVehicle(round) || hitsBot(round))) {
    loseLife(round, now, "traffic");
  }
  round.floats = round.floats.filter((float) => float.until > now);
  if (round.banner && round.banner.until <= now) round.banner = null;
}

function moveCamel(round: Round, dx: number, dy: number, now: number): boolean {
  if (round.status !== "playing") return false;
  if (now < round.nextMoveAt || now < round.safeUntil) return false;
  round.nextMoveAt = now + STEP_MS;
  round.lastHopAt = now;
  const x = clamp(round.camelX + dx, 0, COLS - 1);
  const y = clamp(round.camelY + dy, GOAL_ROW, ROWS - 1);
  if (x === round.camelX && y === round.camelY) return false;
  round.camelX = x;
  round.camelY = y;
  if (round.cup && round.cup.x === x && round.cup.y === y) collectCup(round, now);
  if (y === GOAL_ROW && Math.abs(x - COOLER_X) <= 1) {
    crossGoal(round, now);
    return true;
  }
  if (now >= round.invulnerableUntil && (hitsVehicle(round) || hitsBot(round))) {
    loseLife(round, now, "traffic");
  }
  return true;
}

function roundRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function drawTopPlant(context: CanvasRenderingContext2D, x: number, y: number): void {
  context.fillStyle = COLOR.shadowSoft;
  context.beginPath();
  context.ellipse(x, y + 14, 8, 2, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#4f7f58";
  const leaves: Array<[number, number, number, number]> = [
    [-4, 2, 4, 2.5],
    [2, 1, 4, 3],
    [0, -2, 3, 3],
    [-1, 4, 5, 2.5],
  ];
  for (const [dx, dy, rx, ry] of leaves) {
    context.beginPath();
    context.ellipse(x + dx, y + dy, rx, ry, dx * 0.18, 0, Math.PI * 2);
    context.fill();
  }
  context.fillStyle = "#6f9b68";
  context.beginPath();
  context.ellipse(x - 1, y - 1, 2.5, 2, -0.3, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#a86445";
  roundRect(context, x - 6, y + 8, 12, 7, 2);
  context.fill();
  context.strokeStyle = "#6d402c";
  context.lineWidth = 1;
  context.stroke();
  context.fillStyle = "#c47b57";
  context.fillRect(x - 6, y + 8, 12, 1);
}

function drawCupStack(context: CanvasRenderingContext2D, x: number, y: number): void {
  context.fillStyle = COLOR.shadowSoft;
  context.beginPath();
  context.ellipse(x, y + 12, 9, 2, 0, 0, Math.PI * 2);
  context.fill();
  for (let row = 0; row < 3; row++) {
    const count = row + 1;
    for (let index = 0; index < count; index++) {
      const cupX = x - (count - 1) * 3 + index * 6;
      const cupY = y + (2 - row) * 3;
      context.fillStyle = COLOR.cream;
      context.fillRect(cupX, cupY, 4, 3);
      context.fillStyle = "#d7c9ac";
      context.fillRect(cupX, cupY + 2, 4, 1);
    }
  }
  context.fillStyle = COLOR.accent;
  context.fillRect(x - 8, y + 9, 16, 2);
}

function drawCooler(context: CanvasRenderingContext2D, now: number): void {
  const left = COOLER_X * CELL - 10;
  const center = left + 15;
  const glow = 0.5 + Math.sin(now / 430) * 0.5;
  const halo = context.createRadialGradient(center, 28, 4, center, 28, 38);
  halo.addColorStop(0, `rgba(119, 183, 192, ${0.16 + glow * 0.12})`);
  halo.addColorStop(1, "rgba(119, 183, 192, 0)");
  context.fillStyle = halo;
  context.fillRect(center - 40, 0, 80, 60);

  context.fillStyle = COLOR.shadow;
  context.beginPath();
  context.ellipse(center, 38, 17, 3, 0, 0, Math.PI * 2);
  context.fill();

  const body = context.createLinearGradient(0, 20, 0, 37);
  body.addColorStop(0, "#fdf9ea");
  body.addColorStop(1, "#d9d4bf");
  context.fillStyle = body;
  roundRect(context, left + 1, 20, 30, 16, 4);
  context.fill();
  context.strokeStyle = "#8f8b78";
  context.lineWidth = 1;
  context.stroke();
  context.fillStyle = "rgba(90, 85, 70, .16)";
  for (let index = 0; index < 3; index++) context.fillRect(left + 5, 28 + index * 3, 9, 1);

  const bottle = context.createLinearGradient(left + 7, 3, left + 25, 20);
  bottle.addColorStop(0, "#c5edf0");
  bottle.addColorStop(0.45, COLOR.blue);
  bottle.addColorStop(1, "#4d8e98");
  context.fillStyle = bottle;
  context.strokeStyle = COLOR.blueDeep;
  roundRect(context, left + 7, 3, 18, 17, 4);
  context.fill();
  context.stroke();
  context.fillStyle = "rgba(255, 255, 255, .55)";
  roundRect(context, left + 10, 6, 3, 10, 2);
  context.fill();
  context.fillStyle = "rgba(255, 255, 255, .45)";
  context.fillRect(left + 8, 12, 16, 1);
  context.save();
  roundRect(context, left + 7, 3, 18, 17, 4);
  context.clip();
  context.fillStyle = "rgba(255, 255, 255, .55)";
  for (let index = 0; index < 3; index++) {
    const bubbleY = 18 - ((now / 42 + index * 6) % 15);
    context.beginPath();
    context.arc(left + 12 + index * 5, bubbleY, 1.3, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();

  context.fillStyle = "#d9eef2";
  context.fillRect(left + 12, 0, 8, 4);
  context.fillStyle = COLOR.accent;
  context.fillRect(left + 13, 0, 6, 2);
  context.fillStyle = COLOR.accentDeep;
  context.fillRect(left + 5, 23, 4, 4);
  context.fillRect(left + 21, 23, 4, 4);
  context.fillStyle = "#8fd0db";
  context.fillRect(left + 6, 24, 2, 2);
  context.fillRect(left + 22, 24, 2, 2);
  context.fillStyle = "#c9d8d4";
  roundRect(context, left + 10, 29, 10, 3, 1);
  context.fill();
  context.strokeStyle = "#6f8a84";
  context.stroke();
  context.fillStyle = COLOR.cream;
  context.fillRect(left + 14, 32, 3, 3);
  context.fillStyle = COLOR.gold;
  context.fillRect(left + 20, 19, 6, 1);
}

function drawFloor(context: CanvasRenderingContext2D, now: number, level: number): void {
  const base = context.createLinearGradient(0, 0, 0, SIZE);
  base.addColorStop(0, "#f2e9d5");
  base.addColorStop(1, "#e6d8ba");
  context.fillStyle = base;
  context.fillRect(0, 0, SIZE, SIZE);

  context.fillStyle = "rgba(108, 90, 62, .045)";
  for (let y = 0; y < SIZE; y += 5) {
    for (let x = y % 10 === 0 ? 2 : 6; x < SIZE; x += 9) context.fillRect(x, y, 1, 1);
  }

  // Hydration station at the top.
  context.fillStyle = COLOR.plaza;
  context.fillRect(0, 0, SIZE, CELL * 2);
  context.fillStyle = COLOR.plazaAlt;
  for (let x = 0; x < SIZE; x += 40) context.fillRect(x, 0, 1, CELL * 2);
  for (let y = 0; y < CELL * 2; y += 20) context.fillRect(0, y, SIZE, 1);
  context.fillStyle = "#b9a98b";
  context.fillRect(0, 0, SIZE, 4);
  context.fillStyle = "rgba(255, 250, 230, .35)";
  context.fillRect(0, 4, SIZE, 1);
  context.fillStyle = "rgba(80, 70, 50, .12)";
  context.fillRect(0, 5, SIZE, 2);
  drawTopPlant(context, 36, 3);
  drawCupStack(context, SIZE - 44, 3);

  // Goal mat with a soft pulse.
  const goalPulse = 0.5 + Math.sin(now / 380) * 0.5;
  context.fillStyle = `rgba(119, 183, 192, ${0.1 + goalPulse * 0.08})`;
  roundRect(context, 8 * CELL - 4, CELL, CELL * 2 + 8, CELL, 8);
  context.fill();
  context.fillStyle = "#d5ecec";
  roundRect(context, 8 * CELL + 2, CELL + 2, CELL * 2 - 4, CELL - 4, 6);
  context.fill();
  context.strokeStyle = "#8cbfc4";
  context.lineWidth = 1;
  context.stroke();
  context.strokeStyle = "#eefbfb";
  roundRect(context, 8 * CELL + 5, CELL + 5, CELL * 2 - 10, CELL - 10, 4);
  context.stroke();

  // Traffic lanes.
  for (let lane = 0; lane < LANE_COUNT; lane++) {
    const row = LANE_TOP + lane;
    const top = row * CELL;
    context.fillStyle = lane % 2 === 0 ? "#e9ddc1" : "#e1d4b5";
    context.fillRect(0, top, SIZE, CELL);
    context.fillStyle = "rgba(255, 250, 230, .35)";
    context.fillRect(0, top, SIZE, 1);
    context.fillStyle = "rgba(110, 92, 62, .12)";
    context.fillRect(0, top + CELL - 1, SIZE, 1);
    context.fillStyle = COLOR.laneLine;
    for (let x = 4; x < SIZE; x += 18) context.fillRect(x, top + CELL / 2 - 1, 10, 1);

    const direction = (lane + level) % 2 === 0 ? 1 : -1;
    context.strokeStyle = "rgba(116, 96, 64, .16)";
    context.lineWidth = 2;
    for (let x = 40; x < SIZE; x += 96) {
      context.beginPath();
      if (direction > 0) {
        context.moveTo(x - 4, top + 6);
        context.lineTo(x, top + 10);
        context.lineTo(x - 4, top + 14);
      } else {
        context.moveTo(x + 4, top + 6);
        context.lineTo(x, top + 10);
        context.lineTo(x + 4, top + 14);
      }
      context.stroke();
    }
  }

  // Bottom sidewalk.
  const sidewalk = context.createLinearGradient(0, SAFE_TOP * CELL, 0, SIZE);
  sidewalk.addColorStop(0, COLOR.safe);
  sidewalk.addColorStop(1, COLOR.safeAlt);
  context.fillStyle = sidewalk;
  context.fillRect(0, SAFE_TOP * CELL, SIZE, (ROWS - SAFE_TOP) * CELL);
  context.fillStyle = "rgba(110, 92, 62, .14)";
  context.fillRect(0, SAFE_TOP * CELL, SIZE, 2);
  context.fillStyle = "rgba(255, 250, 230, .4)";
  context.fillRect(0, SAFE_TOP * CELL + 2, SIZE, 1);
  context.fillStyle = "rgba(120, 102, 72, .12)";
  for (let x = 0; x < SIZE; x += 48) context.fillRect(x, SAFE_TOP * CELL, 1, (ROWS - SAFE_TOP) * CELL);
  for (let y = SAFE_TOP + 2; y < ROWS; y += 3) context.fillRect(0, y * CELL, SIZE, 1);

  // Start mat.
  const startPulse = 0.5 + Math.sin(now / 420) * 0.5;
  context.fillStyle = `rgba(215, 178, 90, ${0.08 + startPulse * 0.06})`;
  roundRect(context, START_X * CELL - 24, START_ROW * CELL - 5, CELL + 48, CELL + 10, 9);
  context.fill();
  context.fillStyle = "#d8e4cc";
  roundRect(context, (START_X - 1) * CELL + 2, START_ROW * CELL + 2, CELL * 2 - 4, CELL - 4, 6);
  context.fill();
  context.strokeStyle = "#91a886";
  context.lineWidth = 1;
  context.stroke();
  context.strokeStyle = COLOR.accent;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(START_X * CELL - 2, START_ROW * CELL + 14);
  context.lineTo(START_X * CELL + 3, START_ROW * CELL + 9);
  context.lineTo(START_X * CELL + 8, START_ROW * CELL + 14);
  context.stroke();
  context.fillStyle = "rgba(47, 107, 87, .65)";
  context.font = "bold 6px 'Courier New', monospace";
  context.textAlign = "center";
  context.fillText("START", START_X * CELL + 4, START_ROW * CELL + 18);
  context.textAlign = "start";

  drawCooler(context, now);
}

function drawCup(context: CanvasRenderingContext2D, cup: Cup, now: number): void {
  const left = cup.x * CELL;
  const top = cup.y * CELL;
  const pulse = 0.5 + Math.sin(now / 260) * 0.5;
  const glow = context.createRadialGradient(left + 10, top + 10, 1, left + 10, top + 10, 14);
  glow.addColorStop(0, `rgba(240, 213, 138, ${0.24 + pulse * 0.16})`);
  glow.addColorStop(1, "rgba(240, 213, 138, 0)");
  context.fillStyle = glow;
  context.fillRect(left - 4, top - 4, 28, 28);

  context.fillStyle = COLOR.shadow;
  context.beginPath();
  context.ellipse(left + 10, top + 18, 6, 2, 0, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = COLOR.cream;
  context.strokeStyle = "#a98c5f";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(left + 5, top + 6);
  context.lineTo(left + 15, top + 6);
  context.lineTo(left + 13, top + 17);
  context.lineTo(left + 7, top + 17);
  context.closePath();
  context.fill();
  context.stroke();
  context.fillStyle = COLOR.accent;
  context.fillRect(left + 6, top + 10, 8, 4);
  context.fillStyle = COLOR.gold;
  context.fillRect(left + 8, top + 11, 4, 2);
  context.fillStyle = "#fffdf5";
  context.fillRect(left + 4, top + 4, 12, 3);
  context.strokeStyle = "#8f7e5f";
  context.strokeRect(left + 4, top + 4, 12, 3);
  context.fillStyle = "#6b5b43";
  context.fillRect(left + 11, top + 5, 2, 1);
  context.strokeStyle = "rgba(255, 250, 230, .65)";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(left + 8, top + 2);
  context.quadraticCurveTo(left + 6, top - 1, left + 8, top - 3);
  context.moveTo(left + 13, top + 2);
  context.quadraticCurveTo(left + 15, top - 1, left + 13, top - 3);
  context.stroke();
  if (pulse > 0.65) {
    context.fillStyle = `rgba(255, 246, 222, ${(pulse - 0.65) * 2})`;
    context.fillRect(left + 15, top + 1, 1, 3);
    context.fillRect(left + 14, top + 2, 3, 1);
  }
}

function drawVehicle(context: CanvasRenderingContext2D, vehicle: Vehicle): void {
  const left = Math.round(vehicle.x * CELL);
  const top = (LANE_TOP + vehicle.lane) * CELL;
  const width = vehicle.width * CELL;
  const direction = vehicle.speed >= 0 ? 1 : -1;
  context.fillStyle = "rgba(60, 55, 40, .16)";
  context.beginPath();
  context.ellipse(left + width / 2, top + 18, width / 2 - 2, 2.5, 0, 0, Math.PI * 2);
  context.fill();

  if (vehicle.kind === "chair") {
    context.strokeStyle = "#3a4249";
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(left + 10, top + 15);
    context.lineTo(left + 4, top + 18);
    context.moveTo(left + 10, top + 15);
    context.lineTo(left + 16, top + 18);
    context.moveTo(left + 10, top + 15);
    context.lineTo(left + 10, top + 19);
    context.stroke();
    context.fillStyle = "#2e353b";
    for (const [cx, cy] of [[left + 4, top + 18], [left + 16, top + 18], [left + 10, top + 19]]) {
      context.beginPath();
      context.arc(cx, cy, 1.5, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = "#5b646e";
    roundRect(context, left + 2, top + 2, 16, 5, 2);
    context.fill();
    context.strokeStyle = "#343b42";
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = "#8b95a0";
    context.fillRect(left + 3, top + 3, 14, 1);
    context.fillStyle = "#6b7580";
    roundRect(context, left + 3, top + 7, 14, 5, 2);
    context.fill();
    context.stroke();
    context.fillStyle = "#9aa4ae";
    context.fillRect(left + 4, top + 8, 12, 1);
    context.fillStyle = "#3f464d";
    context.fillRect(left + 1, top + 6, 2, 4);
    context.fillRect(left + 17, top + 6, 2, 4);
    context.fillRect(left + 9, top + 12, 2, 4);
  }
  if (vehicle.kind === "cart") {
    context.fillStyle = "#3d2b1e";
    for (const cx of [left + 8, left + width - 8]) {
      context.beginPath();
      context.arc(cx, top + 17, 2.5, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#b9a88c";
      context.beginPath();
      context.arc(cx, top + 17, 1, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#3d2b1e";
    }
    context.fillStyle = "#7c4f33";
    roundRect(context, left + 3, top + 8, width - 6, 8, 2);
    context.fill();
    context.strokeStyle = "#4b2f1f";
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = "#f3e9d2";
    context.fillRect(left + 4, top + 8, width - 8, 3);
    context.fillStyle = COLOR.gold;
    context.fillRect(left + 4, top + 11, width - 8, 1);
    context.fillStyle = "#a86b45";
    roundRect(context, left + 2, top + 4, width - 4, 4, 1);
    context.fill();
    context.strokeStyle = "#5b3b25";
    context.stroke();
    context.fillStyle = "#d9a06f";
    context.fillRect(left + 3, top + 5, width - 6, 1);
    context.fillStyle = COLOR.cream;
    context.fillRect(left + 8, top + 1, 4, 4);
    context.fillRect(left + width - 12, top + 1, 4, 4);
    context.fillStyle = "#d7c9ac";
    context.fillRect(left + 8, top + 3, 4, 1);
    context.fillRect(left + width - 12, top + 3, 4, 1);
    context.strokeStyle = "rgba(255, 250, 230, .6)";
    context.beginPath();
    context.moveTo(left + 10, top + 1);
    context.quadraticCurveTo(left + 8, top - 1, left + 10, top - 2);
    context.moveTo(left + width - 10, top + 1);
    context.quadraticCurveTo(left + width - 8, top - 1, left + width - 10, top - 2);
    context.stroke();
    context.strokeStyle = "#5b3b25";
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(left + 1, top + 9);
    context.lineTo(left + 1, top + 14);
    context.stroke();
  }
  if (vehicle.kind === "rc") {
    context.fillStyle = "rgba(255, 245, 215, .32)";
    context.fillRect(direction > 0 ? left - 7 : left + 19, top + 10, 6, 1);
    context.fillRect(direction > 0 ? left - 4 : left + 21, top + 13, 3, 1);
    context.fillStyle = "#262a2e";
    roundRect(context, left + 2, top + 13, 5, 4, 1);
    context.fill();
    roundRect(context, left + 13, top + 13, 5, 4, 1);
    context.fill();
    context.fillStyle = "#8b9498";
    context.fillRect(left + 3, top + 14, 2, 1);
    context.fillRect(left + 14, top + 14, 2, 1);
    context.fillStyle = "#c94b42";
    roundRect(context, left + 2, top + 8, 16, 6, 2);
    context.fill();
    context.strokeStyle = "#7e2b27";
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = "#e66b5f";
    context.fillRect(left + 3, top + 9, 14, 1);
    context.fillStyle = "#e7b84e";
    roundRect(context, left + 6, top + 4, 8, 5, 1);
    context.fill();
    context.strokeStyle = "#8c682b";
    context.stroke();
    context.fillStyle = "#3f5965";
    context.fillRect(left + 7, top + 5, 6, 2);
    context.fillStyle = "#8f2f2b";
    context.fillRect(left + 1, top + 7, 3, 2);
    context.strokeStyle = "#f3e9c8";
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(left + 5, top + 5);
    context.lineTo(left + 3, top + 1);
    context.stroke();
    context.fillStyle = "#e7b84e";
    context.fillRect(left + 2, top + 0, 2, 2);
    context.fillStyle = "#fff3b0";
    context.fillRect(direction > 0 ? left + 17 : left + 2, top + 10, 1, 2);
  }
  if (vehicle.kind === "mail") {
    context.fillStyle = "rgba(255, 245, 215, .28)";
    context.fillRect(direction > 0 ? left - 8 : left + width, top + 11, 7, 1);
    context.fillStyle = "#26384a";
    roundRect(context, left + 5, top + 15, 4, 3, 1);
    context.fill();
    roundRect(context, left + width - 9, top + 15, 4, 3, 1);
    context.fill();
    context.fillStyle = "#46627d";
    roundRect(context, left + 2, top + 3, width - 4, 13, 2);
    context.fill();
    context.strokeStyle = "#283d50";
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = "#5d7c97";
    context.fillRect(left + 3, top + 4, width - 6, 1);
    context.fillStyle = "#8ca6bb";
    context.fillRect(left + 3, top + 5, 2, 9);
    context.fillStyle = COLOR.cream;
    context.fillRect(left + 6, top + 6, width - 12, 4);
    context.strokeStyle = "#c7b89d";
    context.beginPath();
    context.moveTo(left + 6, top + 6);
    context.lineTo(left + width / 2, top + 9);
    context.lineTo(left + width - 6, top + 6);
    context.stroke();
    context.fillStyle = "#f3e9d2";
    context.fillRect(left + 8, top + 11, width - 16, 2);
    context.strokeStyle = "#283d50";
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(left + width - 3, top + 6);
    context.lineTo(left + width - 1, top + 8);
    context.lineTo(left + width - 3, top + 10);
    context.stroke();
  }
}

function drawBot(context: CanvasRenderingContext2D, bot: Bot, now: number): void {
  const cx = bot.x * CELL + CELL / 2;
  const cy = bot.y * CELL + CELL / 2;
  context.strokeStyle = "rgba(120, 112, 90, .14)";
  context.lineWidth = 1;
  context.setLineDash([3, 6]);
  context.beginPath();
  context.moveTo(cx, BOT_TOP * CELL);
  context.lineTo(cx, (BOT_BOTTOM + 1) * CELL);
  context.stroke();
  context.setLineDash([]);

  const pulse = (now % 1_400) / 1_400;
  context.strokeStyle = `rgba(224, 122, 108, ${Math.max(0, 0.4 * (1 - pulse))})`;
  context.lineWidth = 1.5;
  context.beginPath();
  context.arc(cx, cy, 7 + pulse * 8, 0, Math.PI * 2);
  context.stroke();

  context.fillStyle = "rgba(60, 55, 40, .22)";
  context.beginPath();
  context.ellipse(cx, cy + 5, 9, 4, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#2f3a35";
  context.beginPath();
  context.arc(cx, cy, 8, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#59655f";
  context.beginPath();
  context.arc(cx, cy, 7.2, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = "#1f2a25";
  context.lineWidth = 1;
  context.beginPath();
  context.arc(cx, cy, 7.4, 0, Math.PI * 2);
  context.stroke();
  context.fillStyle = "#8e9a91";
  context.beginPath();
  context.arc(cx, cy - 1, 5.4, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#3b4640";
  context.beginPath();
  context.arc(cx, cy - 1, 2.7, 0, Math.PI * 2);
  context.fill();

  const spin = Math.sin(now / 90) * 2;
  context.strokeStyle = COLOR.gold;
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(cx - 7, cy + 3);
  context.lineTo(cx - 10, cy + 6 + spin);
  context.moveTo(cx + 7, cy + 3);
  context.lineTo(cx + 10, cy + 6 - spin);
  context.stroke();

  context.fillStyle = "#1f2a25";
  context.fillRect(cx - 2, cy - 6, 4, 1);
  const blink = Math.floor(now / 180) % 2 === 0;
  context.fillStyle = blink ? COLOR.redLight : "#6a3f3c";
  context.beginPath();
  context.arc(cx, cy - 2, 2.2, 0, Math.PI * 2);
  context.fill();
  if (blink) {
    context.fillStyle = "rgba(224, 122, 108, .25)";
    context.beginPath();
    context.arc(cx, cy - 2, 4.5, 0, Math.PI * 2);
    context.fill();
  }
}

function drawCamel(context: CanvasRenderingContext2D, cellX: number, cellY: number, now: number, moving: boolean): void {
  const left = cellX * CELL;
  const top = cellY * CELL;
  const bob = moving && Math.sin(now / 60) > 0 ? -1 : 0;
  const y = top + bob;
  context.fillStyle = "rgba(54, 46, 32, .2)";
  context.beginPath();
  context.ellipse(left + 10, top + 18.5, 7.5, 2.6, 0, 0, Math.PI * 2);
  context.fill();

  if (moving) {
    context.fillStyle = "rgba(180, 155, 115, .38)";
    context.beginPath();
    context.arc(left + 2, top + 17, 1.5, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.arc(left + 6, top + 19, 1, 0, Math.PI * 2);
    context.fill();
  }

  // Dark silhouette keeps the camel readable against the busy floor.
  context.fillStyle = COLOR.outline;
  context.beginPath();
  context.moveTo(left + 2, y + 16);
  context.lineTo(left + 2, y + 10);
  context.quadraticCurveTo(left + 2, y + 7, left + 6, y + 7);
  context.quadraticCurveTo(left + 7, y + 1, left + 11, y + 2);
  context.quadraticCurveTo(left + 13, y + 3, left + 13, y + 7);
  context.lineTo(left + 14, y + 3);
  context.lineTo(left + 19, y + 3);
  context.lineTo(left + 21, y + 5);
  context.lineTo(left + 21, y + 9);
  context.lineTo(left + 17, y + 10);
  context.lineTo(left + 17, y + 16);
  context.closePath();
  context.fill();
  context.fillRect(left + 4, y + 14, 3, 6);
  context.fillRect(left + 12, y + 14, 3, 6);
  context.fillRect(left, y + 9, 3, 5);
  context.fillRect(left + 15, y + 1, 3, 3);

  context.fillStyle = COLOR.brownLight;
  context.fillRect(left + 3, y + 9, 13, 6);
  context.beginPath();
  context.moveTo(left + 5, y + 9);
  context.quadraticCurveTo(left + 8, y + 2, left + 11, y + 9);
  context.closePath();
  context.fill();
  context.fillRect(left + 14, y + 5, 3, 9);
  context.fillRect(left + 15, y + 5, 6, 4);
  context.fillRect(left + 15, y + 2, 2, 2);
  context.fillStyle = "#e8c88f";
  context.fillRect(left + 19, y + 7, 2, 2);
  context.fillStyle = COLOR.ink;
  context.fillRect(left + 18, y + 6, 1, 1);

  context.fillStyle = COLOR.accent;
  context.fillRect(left + 6, y + 8, 6, 3);
  context.fillStyle = COLOR.gold;
  context.fillRect(left + 6, y + 11, 6, 1);
  context.fillRect(left + 8, y + 8, 1, 3);
  context.fillStyle = COLOR.goldLight;
  context.fillRect(left + 6, y + 8, 6, 1);

  const rear = Math.sin(now / 80) > 0 ? 0 : 1;
  context.fillStyle = COLOR.brownLight;
  context.fillRect(left + 5, y + 15, 2, 3 + rear);
  context.fillRect(left + 13, y + 15 - rear, 2, 3 + rear);
  context.fillStyle = COLOR.brownDeep;
  context.fillRect(left + 5, y + 18 + rear, 2, 1);
  context.fillRect(left + 13, y + 18 - rear, 2, 1 + rear);
  context.fillStyle = COLOR.brownLight;
  context.fillRect(left + 1, y + 10, 2, 4);
  context.fillStyle = COLOR.brownDeep;
  context.fillRect(left + 1, y + 13, 1, 2);
}

function drawFloat(context: CanvasRenderingContext2D, float: FloatingText, now: number): void {
  const duration = Math.max(1, float.until - float.start);
  const progress = clamp((now - float.start) / duration, 0, 1);
  const fade = progress > 0.7 ? 1 - (progress - 0.7) / 0.3 : 1;
  if (fade <= 0) return;
  const baseline = float.y * CELL + 4 - progress * 14;
  context.save();
  context.globalAlpha = clamp(fade, 0, 1);
  context.font = "bold 8px 'Courier New', monospace";
  const width = context.measureText(float.text).width + 10;
  const x = float.x * CELL + CELL / 2 - width / 2;
  roundRect(context, x, baseline - 8, width, 12, 3);
  context.fillStyle = "rgba(28, 43, 36, .9)";
  context.fill();
  context.strokeStyle = float.color;
  context.lineWidth = 1;
  context.stroke();
  context.fillStyle = COLOR.cream;
  context.textAlign = "center";
  context.fillText(float.text, float.x * CELL + CELL / 2, baseline);
  context.restore();
}

function drawBanner(context: CanvasRenderingContext2D, banner: Banner, now: number): void {
  const remaining = banner.until - now;
  if (remaining <= 0) return;
  const parts = banner.text.split(" · ");
  const stage = parts[0] ?? "";
  const name = parts.slice(1).join(" · ") || banner.text;
  context.save();
  context.globalAlpha = Math.min(1, remaining / 300);
  context.font = "bold 7px 'Courier New', monospace";
  const width = Math.max(160, context.measureText(name).width + 34);
  const x = SIZE / 2 - width / 2;
  const y = 50;
  context.fillStyle = "rgba(20, 34, 28, .92)";
  roundRect(context, x, y, width, 30, 5);
  context.fill();
  context.strokeStyle = COLOR.gold;
  context.lineWidth = 1;
  roundRect(context, x + 2, y + 2, width - 4, 26, 4);
  context.stroke();
  context.fillStyle = COLOR.gold;
  context.beginPath();
  context.moveTo(x + 9, y + 15);
  context.lineTo(x + 13, y + 11);
  context.lineTo(x + 13, y + 19);
  context.closePath();
  context.fill();
  context.beginPath();
  context.moveTo(x + width - 9, y + 15);
  context.lineTo(x + width - 13, y + 11);
  context.lineTo(x + width - 13, y + 19);
  context.closePath();
  context.fill();
  context.textAlign = "center";
  context.fillStyle = COLOR.goldLight;
  context.font = "bold 6px 'Courier New', monospace";
  context.fillText(stage.toUpperCase(), SIZE / 2, y + 10);
  context.fillStyle = COLOR.cream;
  context.font = "bold 10px 'Courier New', monospace";
  context.fillText(name, SIZE / 2, y + 22);
  context.restore();
}

function drawRound(canvas: HTMLCanvasElement | null, round: Round, now: number): void {
  const context = canvas?.getContext("2d");
  if (!context) return;
  const shakeX = now < round.shakeUntil ? Math.sin(now / 18) * 3 : 0;
  const shakeY = now < round.shakeUntil ? Math.cos(now / 15) * 2 : 0;
  context.save();
  context.translate(shakeX, shakeY);
  context.fillStyle = "#e6d8ba";
  context.fillRect(-4, -4, SIZE + 8, SIZE + 8);
  drawFloor(context, now, round.level);

  for (const vehicle of round.vehicles) drawVehicle(context, vehicle);
  for (const bot of round.bots) drawBot(context, bot, now);
  if (round.cup) drawCup(context, round.cup, now);

  const blink = now < round.invulnerableUntil && Math.floor(now / 100) % 2 === 0;
  if (!blink) drawCamel(context, round.camelX, round.camelY, now, now - round.lastHopAt < 120);

  const vignette = context.createRadialGradient(SIZE / 2, SIZE / 2, SIZE * 0.28, SIZE / 2, SIZE / 2, SIZE * 0.78);
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(1, "rgba(30, 42, 34, .16)");
  context.fillStyle = vignette;
  context.fillRect(0, 0, SIZE, SIZE);

  for (const float of round.floats) drawFloat(context, float, now);
  if (round.banner) drawBanner(context, round.banner, now);

  if (now - round.hitAt < 220) {
    context.strokeStyle = COLOR.redLight;
    context.lineWidth = 6;
    context.strokeRect(3, 3, SIZE - 6, SIZE - 6);
    context.fillStyle = "rgba(185, 79, 67, .14)";
    context.fillRect(0, 0, SIZE, SIZE);
  }
  context.restore();
}

function readBest(key: string): number {
  try { return Math.max(0, Number(localStorage.getItem(key)) || 0); } catch { return 0; }
}

function CamelMark() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 17v-4c0-1.7 1.3-3 3-3h1c1-2.4 2.7-4 4.5-4 1.6 0 2.7 1.2 3.5 3.5h3c1.7 0 3 1.3 3 3V17M5 17v2.5M9 17v2.5M14 17v2.5M18 17v2.5M20 13V9c0-.8.5-1.5 1.3-1.5H22.5M21 7.5V9M3 13 1.5 15" />
    </svg>
  );
}

function CamelDrop() {
  return (
    <svg viewBox="0 0 12 16" aria-hidden="true">
      <path d="M6 1.1S10 5.7 10 9a4 4 0 0 1-8 0c0-3.3 4-7.9 4-7.9Z" fill="currentColor" />
    </svg>
  );
}

export function CamelCrossing({ playerName, foreground }: { playerName: string; foreground: boolean }) {
  const touch = useGame((state) => state.touchMode);
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const self = view?.players.find((player) => player.id === selfId);
  const alreadyOwns = Boolean(view?.personalMounts?.some((mount) => mount.kind === "camel" && mount.ownerId === self?.profileId));
  const storageKey = `clocked-in:branch-os:camel-crossing:${playerName.toLowerCase()}`;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<HTMLDivElement>(null);
  const [initialRound] = useState<Round>(freshRound);
  const roundRef = useRef<Round>(initialRound);
  const hudRef = useRef<HudState>(toHud(initialRound));
  const bestRef = useRef(0);
  const keyRef = useRef(storageKey);
  const foregroundRef = useRef(foreground);
  const alreadyOwnsRef = useRef(alreadyOwns);
  const hadCamel = useRef(alreadyOwns);
  const claimSent = useRef(false);
  const heldRef = useRef<{ dx: number; dy: number } | null>(null);
  const [hud, setHud] = useState<HudState>(() => toHud(initialRound));
  const [best, setBest] = useState(() => readBest(storageKey));
  const [saved, setSaved] = useState(true);

  keyRef.current = storageKey;
  foregroundRef.current = foreground;
  alreadyOwnsRef.current = alreadyOwns;
  bestRef.current = best;

  useEffect(() => {
    const stored = readBest(storageKey);
    bestRef.current = stored;
    setBest(stored);
    setSaved(true);
  }, [storageKey]);

  const publish = useCallback((round: Round) => {
    const next = toHud(round);
    if (sameHud(next, hudRef.current)) return;
    hudRef.current = next;
    setHud(next);
    if (round.score > bestRef.current) {
      bestRef.current = round.score;
      setBest(round.score);
      try {
        localStorage.setItem(keyRef.current, String(round.score));
        setSaved(true);
      } catch {
        setSaved(false);
      }
    }
    if (round.status === "won" && !claimSent.current) {
      claimSent.current = true;
      if (!alreadyOwnsRef.current) net.claimCamel(round.score, round.crossings);
    }
  }, []);

  const render = useCallback((now: number) => {
    drawRound(canvasRef.current, roundRef.current, now);
    publish(roundRef.current);
  }, [publish]);

  useEffect(() => {
    drawRound(canvasRef.current, roundRef.current, performance.now());
  }, []);

  useEffect(() => {
    if (!foreground) {
      heldRef.current = null;
      const round = roundRef.current;
      if (round.status === "playing") {
        round.status = "paused";
        render(performance.now());
      }
    }
  }, [foreground, render]);

  useEffect(() => {
    const hidden = () => {
      heldRef.current = null;
      if (!document.hidden) return;
      const round = roundRef.current;
      if (round.status === "playing") {
        round.status = "paused";
        render(performance.now());
      }
    };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, [render]);

  useEffect(() => {
    const blur = () => { heldRef.current = null; };
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  }, []);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const round = roundRef.current;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      if (round.status === "playing" && foregroundRef.current) {
        stepRound(round, dt, now);
        const held = heldRef.current;
        if (round.status === "playing" && held) moveCamel(round, held.dx, held.dy, now);
        drawRound(canvasRef.current, round, now);
        publish(round);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [publish]);

  function start(): void {
    claimSent.current = false;
    hadCamel.current = alreadyOwnsRef.current;
    heldRef.current = null;
    const now = performance.now();
    const round = freshRound();
    round.status = "playing";
    round.nextMoveAt = now;
    round.invulnerableUntil = now + 700;
    roundRef.current = round;
    hudRef.current = toHud(round);
    setHud(hudRef.current);
    drawRound(canvasRef.current, round, now);
    gameRef.current?.focus();
  }

  function pause(): void {
    const round = roundRef.current;
    heldRef.current = null;
    if (round.status === "playing") {
      round.status = "paused";
      render(performance.now());
    } else if (round.status === "paused") {
      round.status = "playing";
      round.nextMoveAt = performance.now();
      render(performance.now());
      gameRef.current?.focus();
    }
  }

  function step(dx: number, dy: number): void {
    if (!foregroundRef.current) return;
    const now = performance.now();
    if (moveCamel(roundRef.current, dx, dy, now)) render(now);
  }

  const directions: Record<string, [number, number]> = {
    arrowup: [0, -1], w: [0, -1],
    arrowdown: [0, 1], s: [0, 1],
    arrowleft: [-1, 0], a: [-1, 0],
    arrowright: [1, 0], d: [1, 0],
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const direction = directions[event.key.toLowerCase()];
    if (direction) {
      event.preventDefault();
      heldRef.current = { dx: direction[0], dy: direction[1] };
      if (!event.repeat && foregroundRef.current) {
        const now = performance.now();
        if (moveCamel(roundRef.current, direction[0], direction[1], now)) render(now);
      }
      return;
    }
    if (event.code === "Space" && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      if (event.repeat) return;
      const status = roundRef.current.status;
      if (status === "playing" || status === "paused") pause();
      else start();
    }
  };

  const handleKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    const direction = directions[event.key.toLowerCase()];
    if (!direction) return;
    if (heldRef.current?.dx === direction[0] && heldRef.current?.dy === direction[1]) {
      heldRef.current = null;
    }
  };

  const winNote = hadCamel.current
    ? "You already own your camel. Recall it from the HUD card."
    : "Your camel is waiting outside. Ride or recall it within two minutes; after that it will disappear until you recall it again.";
  const tickerText = !saved
    ? "Best score isn’t saved · browser storage is unavailable."
    : hud.status === "won"
      ? `Run complete · ${hud.score} points · best ${best}.`
      : hud.status === "over"
        ? "Coffee buys time. Watch the floor robot and the gaps."
        : hud.status === "paused"
          ? "Take a breath. The office can wait."
          : `Reach the cooler ${CAMEL_CROSSING.unlockCrossings}× · Coffee +3s · Every third cup +1 heart.`;
  const tickerLabel = !saved ? "NOTE"
    : hud.status === "won" ? "DONE"
      : hud.status === "over" ? "RETRY"
        : hud.status === "paused" ? "PAUSED"
          : "TIP";
  const stage = Math.min(CAMEL_CROSSING.unlockCrossings, hud.level);
  const thirstPercent = clamp((hud.thirst / hud.thirstMax) * 100, 0, 100);
  const thirstClass = thirstPercent <= 25 ? " is-low" : thirstPercent <= 55 ? " is-mid" : "";

  return (
    <div
      className="os-app arcade-app camel-crossing-app"
      ref={gameRef}
      tabIndex={0}
      aria-label="Camel Crossing"
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={() => { heldRef.current = null; }}
      onPointerDown={() => gameRef.current?.focus()}
    >
      <div className="camel-cabinet">
        <header className="camel-marquee">
          <div className="camel-logo"><CamelMark /></div>
          <div className="camel-title">
            <small>THIS DOT ARCADE</small>
            <h3>Camel Crossing</h3>
            <span>HYDRATE OR PERISH</span>
          </div>
          <div className="camel-scoreboard">
            <div>
              <span>SCORE</span>
              <strong aria-label="Camel Crossing score">{hud.score}</strong>
            </div>
            <div>
              <span>BEST</span>
              <strong aria-label="Camel Crossing high score">{best}</strong>
            </div>
          </div>
        </header>

        <div className="camel-statusbar">
          <div className="camel-hydration">
            <span className="camel-hydration-icon"><CamelDrop /></span>
            <span className="camel-hydration-label">Hydration</span>
            <div
              className="camel-meter"
              role="progressbar"
              aria-label="Hydration"
              aria-valuemin={0}
              aria-valuemax={hud.thirstMax}
              aria-valuenow={Math.ceil(hud.thirst)}
            >
              <i className={thirstClass.trim()} style={{ width: `${thirstPercent}%` }} />
            </div>
            <span className="camel-hydration-time">{Math.ceil(hud.thirst)}s</span>
          </div>
          <div className="camel-stagebox">
            <span className="camel-stage-label">STAGE</span>
            <span className="camel-stage-pips" aria-label={`Stage ${stage} of ${CAMEL_CROSSING.unlockCrossings}`}>
              {Array.from({ length: CAMEL_CROSSING.unlockCrossings }, (_, index) => (
                <i key={index} className={index < stage ? "is-on" : ""} />
              ))}
            </span>
          </div>
          <span className={`camel-flow${hud.combo > 1 ? " is-hot" : ""}`}>FLOW ×{hud.combo}</span>
          <span className="camel-hearts" aria-label={`${hud.lives} hearts`}>{"♥".repeat(Math.max(0, hud.lives)) || "—"}</span>
        </div>

        <div className="arcade-board camel-board">
          <div className="camel-screen">
            <canvas ref={canvasRef} width={SIZE} height={SIZE} aria-label="Camel Crossing game board" />
            <span className="camel-scanlines" aria-hidden="true" />
            {hud.status !== "playing" && (
              <div className="arcade-overlay camel-overlay">
                {hud.status === "paused" ? (
                  <>
                    <strong className="camel-overlay-title">Paused</strong>
                    <span className="camel-overlay-note">Take a breath. The office can wait.</span>
                    <button type="button" className="os-primary camel-play" onClick={pause}>Resume game</button>
                  </>
                ) : (
                  <>
                    <div className={`camel-overlay-emblem${hud.status === "won" ? " is-win" : hud.status === "over" ? " is-over" : ""}`}>
                      {hud.status === "over" ? <span aria-hidden="true">!</span> : <CamelMark />}
                    </div>
                    <strong className="camel-overlay-title">
                      {hud.status === "ready" ? "Hydrate or perish."
                        : hud.status === "won" ? (hadCamel.current ? "Another clean run!" : "You won a camel!")
                          : hud.cause === "thirst" ? "Out of hydration!" : "Splatted!"}
                    </strong>
                    {hud.status === "ready" && (
                      <span className="camel-overlay-note">
                        Cross {LANE_COUNT} lanes, reach the cooler {CAMEL_CROSSING.unlockCrossings} times,
                        and keep the camel hydrated. Coffee adds time.
                      </span>
                    )}
                    {hud.status === "won" && (
                      <>
                        <span className="camel-overlay-note">{winNote}</span>
                        <div className="camel-result">
                          <span><small>SCORE</small><strong>{hud.score}</strong></span>
                          <span><small>STAGES</small><strong>{hud.crossings}/{CAMEL_CROSSING.unlockCrossings}</strong></span>
                          <span><small>BEST</small><strong>{best}</strong></span>
                        </div>
                      </>
                    )}
                    {hud.status === "over" && (
                      <>
                        <span className="camel-overlay-note">
                          {hud.cause === "thirst" ? "The camel ran dry. Grab coffee on the way." : "The office traffic wins this round."}
                        </span>
                        <div className="camel-result">
                          <span><small>SCORE</small><strong>{hud.score}</strong></span>
                          <span><small>STAGES</small><strong>{hud.crossings}/{CAMEL_CROSSING.unlockCrossings}</strong></span>
                          <span><small>BEST</small><strong>{best}</strong></span>
                        </div>
                      </>
                    )}
                    <button type="button" className="os-primary camel-play" onClick={start}>
                      {hud.status === "ready" ? "Start game" : "Play again"}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="camel-controls">
          <div className="camel-control-copy">
            <span>{touch ? "Tap the pad to hop" : "Arrows / WASD · hold to hop"}</span>
            <small>{touch ? "One tap, one step" : "Space pauses"}</small>
          </div>
          <button
            type="button"
            className="camel-pause"
            disabled={hud.status !== "playing" && hud.status !== "paused"}
            onClick={pause}
          >
            <span aria-hidden="true">{hud.status === "paused" ? "▶" : "❚❚"}</span>
            {hud.status === "paused" ? "Resume" : "Pause"}
          </button>
          <div className="camel-dpad" role="group" aria-label="Camel direction">
            {[["Up", 0, -1, "↑"], ["Left", -1, 0, "←"], ["Down", 0, 1, "↓"], ["Right", 1, 0, "→"]].map(([name, x, y, arrow]) => (
              <button
                key={name}
                type="button"
                aria-label={`Camel ${name}`}
                disabled={hud.status !== "playing"}
                onClick={() => step(Number(x), Number(y))}
              >
                {arrow}
              </button>
            ))}
          </div>
        </div>

        <p className="camel-ticker" role="status">
          <span className={`camel-ticker-label is-${hud.status}`}>{tickerLabel}</span>
          <span>{tickerText}</span>
        </p>
      </div>
    </div>
  );
}
