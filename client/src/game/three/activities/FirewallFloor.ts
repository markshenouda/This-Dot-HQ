import * as THREE from "three";
import { FIREWALL_FLOOR, firewallTilePosition } from "@shared/firewallFloor";
import { clamp, type BuildActivity } from "./StationActivity";

const { columns, rows, shields, roundSeconds } = FIREWALL_FLOOR;
type Phase = "preview" | "input" | "feedback" | "complete";

interface Tile {
  mesh: THREE.Mesh;
  column: number;
  row: number;
}

function makePath(): number[] {
  for (;;) {
    const path = [Math.floor(columns / 2)];
    for (let row = 1; row < rows; row++) {
      const previous = path[row - 1];
      const options = [previous - 1, previous, previous + 1].filter((column) => column >= 0 && column < columns);
      path.push(options[Math.floor(Math.random() * options.length)]);
    }
    if (new Set(path).size >= 3) return path;
  }
}

/**
 * A memory-and-reaction course laid into the basement floor. The safe route is
 * flashed once, then the player crosses it one row at a time while the clock
 * and firewall keep pressure on the run.
 */
export const firewallFloor: BuildActivity = (station) => {
  const width = columns * FIREWALL_FLOOR.tile;
  const depth = rows * FIREWALL_FLOOR.tile;
  const base = station.color("#2f3538", { roughness: 0.8, metalness: 0.28 });
  const idle = station.color("#3a4245", { roughness: 0.78, metalness: 0.18 });
  const safe = station.color("#6f8a63", { roughness: 0.6, emissive: "#a8d39a", emissiveIntensity: 0.45 });
  const selected = station.color("#8a7646", { roughness: 0.62, emissive: "#d9a64e", emissiveIntensity: 0.5 });
  const cleared = station.color("#4f6b55", { roughness: 0.65, emissive: "#7fbf88", emissiveIntensity: 0.4 });
  const danger = station.color("#8a4038", { roughness: 0.62, emissive: "#d96a5e", emissiveIntensity: 0.7 });
  const frame = station.color("#545c5e", { roughness: 0.55, metalness: 0.45 });

  station.box(width + 0.24, 0.035, depth + 0.24, base, 0, 0, 0);
  for (const side of [-1, 1]) {
    station.box(width + 0.28, 0.06, 0.06, frame, 0, 0.035, side * (depth / 2 + 0.1));
    station.box(0.06, 0.06, depth + 0.16, frame, side * (width / 2 + 0.1), 0.035, 0);
  }

  const tiles: Tile[] = [];
  const tileMeshes: THREE.Mesh[][] = Array.from({ length: rows }, () => []);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const { x, z } = firewallTilePosition(column, row);
      const mesh = station.box(FIREWALL_FLOOR.tile - FIREWALL_FLOOR.gap, 0.024,
        FIREWALL_FLOOR.tile - FIREWALL_FLOOR.gap, idle, x, 0.033, z);
      mesh.receiveShadow = true;
      const tile = { mesh, column, row };
      tiles.push(tile);
      tileMeshes[row][column] = mesh;
      station.choose(mesh, () => stepOn(row, column));
    }
  }
  const goal = station.box(width + 0.1, 0.018, 0.035, safe, 0, 0.065, -depth / 2 - 0.055);
  goal.castShadow = false;

  const cursor = station.mesh(
    new THREE.RingGeometry(0.18, 0.215, 28),
    station.color("#f6c86c", { emissive: "#d88b32", emissiveIntensity: 1.1, side: THREE.DoubleSide }),
    0, 0.073, 0,
  );
  cursor.rotation.x = -Math.PI / 2;
  cursor.castShadow = false;

  const token = new THREE.Group();
  station.group.add(token);
  const shell = station.color("#f0e5c6", { roughness: 0.35, emissive: "#51462e", emissiveIntensity: 0.35 });
  const visor = station.color("#172329", { roughness: 0.35, emissive: "#5f7f65", emissiveIntensity: 0.45 });
  station.cylinder(0.105, 0.12, 0.09, shell, 0, 0, 0, token, 16);
  station.mesh(new THREE.SphereGeometry(0.095, 16, 10), shell, 0, 0.09, 0, token);
  station.box(0.105, 0.038, 0.018, visor, 0, 0.1, 0.083, token);
  const tokenRing = station.mesh(
    new THREE.RingGeometry(0.13, 0.16, 24),
    station.color("#f3bd5d", { emissive: "#e69332", emissiveIntensity: 1.2, side: THREE.DoubleSide }),
    0, -0.105, 0, token,
  );
  tokenRing.rotation.x = -Math.PI / 2;
  tokenRing.castShadow = false;

  let path = makePath();
  let row = 0;
  let selectedColumn = path[0];
  let level = 1;
  let score = 0;
  let lives = shields;
  let timeLeft: number = roundSeconds;
  let phase: Phase = "preview";
  let phaseTime = 0;
  let feedback = "Memorize the safe route.";
  let wrongTile: { row: number; column: number } | null = null;
  let finished = false;
  let elapsed = 0;

  function previewSeconds(): number {
    return Math.max(0.7, 2.0 - (level - 1) * 0.1);
  }

  function paint(): void {
    for (const tile of tiles) tile.mesh.material = idle;
    if (phase === "preview") {
      for (let index = 0; index < rows; index++) tileMeshes[index][path[index]].material = safe;
    } else if (phase === "input") {
      tileMeshes[row][path[row]].material = cleared;
      if (row + 1 < rows) tileMeshes[row + 1][selectedColumn].material = selected;
    } else if (phase === "feedback") {
      for (let index = 0; index < rows; index++) tileMeshes[index][path[index]].material = safe;
      if (wrongTile) tileMeshes[wrongTile.row][wrongTile.column].material = danger;
    } else if (phase === "complete") {
      for (let index = 0; index < rows; index++) tileMeshes[index][path[index]].material = cleared;
    }
    cursor.visible = phase === "input" && row + 1 < rows;
    if (cursor.visible) {
      const position = firewallTilePosition(selectedColumn, row + 1);
      cursor.position.set(position.x, 0.073, position.z);
    }
  }

  function publish(): void {
    station.publish({
      score: String(score),
      progress: `Board ${level} · ${phase === "preview" ? "Memorize" : phase === "input" ? `Row ${row + 1} / ${rows}` : phase === "complete" ? "Secured" : "Breach"}`,
      lives,
      raceTimeLeft: Math.max(0, Math.ceil(timeLeft)),
      feedback,
      hint: phase === "preview" ? "Watch the safe route."
        : phase === "input" ? "Tap a tile in the next row, or ← → to choose · Space to step."
        : phase === "complete" ? "Network secured · +3 seconds"
        : "The safe route is revealed.",
      action: phase === "input" ? "Step" : "",
      busy: phase !== "input",
      countdown: phase === "complete" ? "CLEAR" : phase === "feedback" ? "BREACH" : undefined,
    });
  }

  function resetRound(): void {
    path = makePath();
    row = 0;
    selectedColumn = path[0];
    wrongTile = null;
    phase = "preview";
    phaseTime = previewSeconds();
    feedback = "Memorize the safe route.";
    paint();
    publish();
  }

  function finish(): void {
    if (finished) return;
    finished = true;
    station.publish({ countdown: undefined, hint: "", busy: false });
    station.finish(String(score), `Board ${level} · ${score} points · ${Math.max(0, Math.ceil(timeLeft))}s left`);
  }

  function stepOn(targetRow: number, column: number): void {
    if (phase !== "input" || targetRow !== row + 1) return;
    selectedColumn = column;
    if (column === path[targetRow]) {
      row = targetRow;
      score += 10;
      if (row === rows - 1) {
        const bonus = 100 + level * 20;
        score += bonus;
        timeLeft = Math.min(roundSeconds, timeLeft + 3);
        feedback = `Network secured · +${bonus} · +3 seconds`;
        phase = "complete";
        phaseTime = 0.85;
      } else {
        feedback = "Packet accepted.";
      }
    } else {
      lives--;
      wrongTile = { row: targetRow, column };
      feedback = lives > 0 ? `Firewall breach · ${lives} shield${lives === 1 ? "" : "s"} left` : "Firewall breached.";
      phase = "feedback";
      phaseTime = 0.95;
    }
    paint();
    publish();
  }

  resetRound();
  return {
    primary() {
      if (phase === "input") stepOn(row + 1, selectedColumn);
    },
    key(key, down) {
      if (!["arrowleft", "arrowright", "arrowup", "a", "d", "w"].includes(key)) return false;
      if (!down) return true;
      if (phase !== "input") return true;
      if (key === "arrowleft" || key === "a") selectedColumn = clamp(selectedColumn - 1, 0, columns - 1);
      else if (key === "arrowright" || key === "d") selectedColumn = clamp(selectedColumn + 1, 0, columns - 1);
      else stepOn(row + 1, selectedColumn);
      paint();
      publish();
      return true;
    },
    update(dt) {
      elapsed += dt;
      const target = firewallTilePosition(path[row], row);
      const follow = Math.min(1, dt * 13);
      token.position.x += (target.x - token.position.x) * follow;
      token.position.z += (target.z - token.position.z) * follow;
      token.position.y = 0.19 + Math.sin(elapsed * 4.5) * 0.018;
      token.rotation.y = Math.sin(elapsed * 2.2) * 0.16;
      if (finished) return;

      if (phase === "preview" || phase === "input") {
        timeLeft = Math.max(0, timeLeft - dt);
        if (timeLeft <= 0) {
          feedback = "Time expired.";
          finish();
          return;
        }
      }

      if (phase === "preview") {
        phaseTime -= dt;
        if (phaseTime <= 0) {
          phase = "input";
          feedback = "Your move.";
          paint();
          publish();
        }
      } else if (phase === "feedback" || phase === "complete") {
        phaseTime -= dt;
        if (phaseTime <= 0) {
          if (lives <= 0) {
            finish();
            return;
          }
          if (phase === "complete") level++;
          resetRound();
        }
      } else {
        // The HUD's clock is intentionally updated at 1 Hz rather than every frame.
        const shown = Math.ceil(timeLeft);
        if (shown !== Math.ceil(timeLeft + dt)) publish();
      }
    },
  };
};