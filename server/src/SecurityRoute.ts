import type { FloorId } from "../../shared/constants";
import { ELEVATOR, distance, isWalkable } from "../../shared/world";
import type { Point } from "../../shared/security";

const STEP = 0.22;
const CLEARANCE = 0.27;
type Node = Point & { parent?: Node };
const grids = new Map<FloorId, Node[]>();

// The elevator is always the origin. Cache one breadth-first tree per static floor.
function routes(floor: FloorId) {
  const cached = grids.get(floor);
  if (cached) return cached;
  const nodes: Node[] = [{ x: ELEVATOR.landingX, z: ELEVATOR.z }];
  const seen = new Set<number>([0]);
  for (const parent of nodes) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = parent.x + dx * STEP, z = parent.z + dz * STEP;
      const key = Math.round((x - ELEVATOR.landingX) / STEP) * 256 + Math.round((z - ELEVATOR.z) / STEP);
      if (seen.has(key)) continue;
      seen.add(key);
      if (isWalkable(x, z, CLEARANCE, floor)) nodes.push({ x, z, parent });
    }
  }
  grids.set(floor, nodes);
  return nodes;
}

export function escortPath(floor: FloorId, x: number, z: number): Point[] {
  let best = Infinity, nearest: Node | undefined;
  for (const node of routes(floor)) {
    const d = distance(x, z, node.x, node.z);
    if (d < best) { best = d; nearest = node; }
  }
  const raw: Point[] = [];
  // A displaced chair or an isolated pocket must never strand a player.
  if (best < STEP && isWalkable(x, z, CLEARANCE, floor)) raw.push({ x, z });
  for (let n = nearest; n; n = n.parent) raw.push({ x: n.x, z: n.z });
  const path: Point[] = [{ x: 10.57, z: ELEVATOR.z }];
  const clear = (a: Point, b: Point) => {
    const steps = Math.ceil(distance(a.x, a.z, b.x, b.z) / 0.08);
    for (let i = 1; i < steps; i++) {
      if (!isWalkable(a.x + (b.x - a.x) * i / steps, a.z + (b.z - a.z) * i / steps, CLEARANCE, floor)) return false;
    }
    return true;
  };
  // Straighten grid staircases without cutting corners through furniture.
  for (let i = raw.length - 1; i >= 0;) {
    path.push(raw[i]);
    let next = 0;
    while (next < i - 1 && !clear(raw[i], raw[next])) next++;
    if (!i) break;
    i = next;
  }
  return path;
}
