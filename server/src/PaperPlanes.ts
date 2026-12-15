import { OFFICE_FLOOR_IDS, isFloorId, type FloorId } from "../../shared/constants";
import { mountForRider } from "../../shared/personalMounts";
import { OFFICE, OFFICE_LEVELS, seatById, wallSegments, type PropDef } from "../../shared/world";
import {
  PAPER_PLANE, planePosition,
  type PaperPlaneImpact, type PaperPlaneThrowPayload, type PaperPlaneView, type PlaneVector,
} from "../../shared/paperPlanes";
import type { OfficeState } from "./state";

interface Flight { plane: PaperPlaneView; checkedAt: number; }
interface Box { min: PlaneVector; max: PlaneVector; }
interface Contact { t: number; targetId: string | null; }
interface SavedFlights { flights: Flight[]; lastThrow: Array<[string, number]>; }

// Heights complement the shared movement footprints. Desks stop low throws;
// flights at head height can pass above them, while walls/partitions still block.
const PROP_HEIGHTS: Partial<Record<PropDef["kind"], number>> = {
  desk: 0.79, chair: 0.9, partition: 1.35, reception: 1.1,
  "build-console": 1.42, "copier": 1.42, "device-dock": 1.1, "coffee-cart": 1.25,
  "water-cooler": 1.5, fridge: 1.85, "break-counter": 0.92,
  "break-table": 0.8, "conference-table": 0.81, "coffee-table": 0.5,
  sofa: 0.93, bookshelf: 2.0, filing: 1.4, trash: 0.65,
  "side-table": 0.65, "hardware-case": 1.4, vending: 1.9,
  tv: 1.8, lamp: 1.8, "tech-bench": 0.91, "hardware-shelf": 2,
  "swag-shelf": 2, "swag-display": 0.91, "trophy-case": 1.7,
  "activity-bench": 0.9, "rc-pit": 0.8, "server-rack": 2.22,
  "cooling-unit": 2.1, "server-console": 1.4,
};

function blockers(floor: FloorId): Box[] {
  const level = OFFICE_LEVELS[floor];
  const boxes = level.walls.filter((wall) => !wall.cutaway).flatMap((wall): Box[] => {
    const segmentBox = (from: number, to: number, bottom: number): Box => wall.axis === "x"
      ? { min: { x: from, y: bottom, z: wall.at - wall.thickness / 2 }, max: { x: to, y: wall.height, z: wall.at + wall.thickness / 2 } }
      : { min: { x: wall.at - wall.thickness / 2, y: bottom, z: from }, max: { x: wall.at + wall.thickness / 2, y: wall.height, z: to } };
    return [
      ...wallSegments(wall).map(({ start, end }) => segmentBox(start, end, 0)),
      ...(wall.doors ?? []).map(([from, to]) => segmentBox(from, to, wall.height - 0.11)),
    ];
  });
  for (const prop of level.props) {
    if (!prop.solid) continue;
    const solid = prop.solid;
    const x = prop.x + (solid.dx ?? 0), z = prop.z + (solid.dz ?? 0);
    const bottom = prop.y ?? 0;
    boxes.push({
      min: { x: x - solid.w / 2, y: bottom, z: z - solid.d / 2 },
      max: { x: x + solid.w / 2, y: bottom + (prop.h ?? PROP_HEIGHTS[prop.kind] ?? 0.9), z: z + solid.d / 2 },
    });
  }
  return boxes;
}

const BLOCKERS = new Map(OFFICE_FLOOR_IDS.map((floor) => [floor, blockers(floor)]));

/** Entry time for a swept sphere against an expanded axis-aligned box. */
function boxContact(a: PlaneVector, b: PlaneVector, box: Box): number | null {
  let enter = 0, exit = 1;
  for (const axis of ["x", "y", "z"] as const) {
    const delta = b[axis] - a[axis];
    const min = box.min[axis] - PAPER_PLANE.radius, max = box.max[axis] + PAPER_PLANE.radius;
    if (Math.abs(delta) < 1e-9) {
      if (a[axis] < min || a[axis] > max) return null;
      continue;
    }
    const t1 = (min - a[axis]) / delta, t2 = (max - a[axis]) / delta;
    enter = Math.max(enter, Math.min(t1, t2));
    exit = Math.min(exit, Math.max(t1, t2));
    if (enter > exit) return null;
  }
  return enter >= 0 && enter <= 1 ? enter : null;
}

/** Sweep against a vertical cylinder, including its top and bottom caps. */
function playerContact(a: PlaneVector, b: PlaneVector, x: number, z: number, bottom: number, top: number): number | null {
  const radius = 0.34 + PAPER_PLANE.radius;
  const dx = b.x - a.x, dz = b.z - a.z, ox = a.x - x, oz = a.z - z;
  const aa = dx * dx + dz * dz;
  const bb = 2 * (ox * dx + oz * dz);
  const cc = ox * ox + oz * oz - radius * radius;
  let enter = 0, exit = 1;
  if (aa < 1e-9) {
    if (cc > 0) return null;
  } else {
    const disc = bb * bb - 4 * aa * cc;
    if (disc < 0) return null;
    enter = Math.max(0, (-bb - Math.sqrt(disc)) / (2 * aa));
    exit = Math.min(1, (-bb + Math.sqrt(disc)) / (2 * aa));
  }
  const dy = b.y - a.y;
  if (Math.abs(dy) < 1e-9) {
    if (a.y < bottom - PAPER_PLANE.radius || a.y > top + PAPER_PLANE.radius) return null;
  } else {
    const t1 = (bottom - PAPER_PLANE.radius - a.y) / dy;
    const t2 = (top + PAPER_PLANE.radius - a.y) / dy;
    enter = Math.max(enter, Math.min(t1, t2));
    exit = Math.min(exit, Math.max(t1, t2));
  }
  return enter <= exit && enter >= 0 && enter <= 1 ? enter : null;
}

function validVector(value: unknown): value is PlaneVector {
  const v = value as PlaneVector | undefined;
  return Boolean(v && typeof v === "object" && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z));
}

/** Authoritative short-lived flights; impact only signals a cosmetic reaction. */
export class PaperPlanes {
  private flights = new Map<string, Flight>();
  private lastThrow = new Map<string, number>();

  constructor(
    private readonly state: OfficeState,
    private readonly launched: (plane: PaperPlaneView) => void,
    private readonly impacted: (impact: PaperPlaneImpact) => void,
    private readonly toast: (id: string, text: string) => void,
  ) {}

  throw(ownerId: string, payload: PaperPlaneThrowPayload, now = Date.now()): void {
    const player = this.state.players.get(ownerId);
    if (!player?.connected || !validVector(payload?.direction)) return;
    const d = payload.direction, length = Math.hypot(d.x, d.y, d.z);
    if (!Number.isFinite(length) || length < 0.001 || length > 2 || Math.abs(d.y / length) > 0.9) return;
    if (now - (this.lastThrow.get(ownerId) ?? -Infinity) < PAPER_PLANE.cooldownMs) return;
    if (player.seatId || player.usingComputer || player.drinking || player.eatingUntil || player.food || mountForRider(this.state, ownerId)) {
      this.toast(ownerId, "Stand up, hop off your ride, and put away your food before throwing a paper plane.");
      return;
    }
    const plane: PaperPlaneView = {
      id: crypto.randomUUID(), ownerId, floor: player.floor,
      origin: { x: player.x, y: PAPER_PLANE.eyeHeight, z: player.y },
      direction: { x: d.x / length, y: d.y / length, z: d.z / length },
      launchedAt: now,
    };
    this.lastThrow.set(ownerId, now);
    this.flights.set(plane.id, { plane, checkedAt: now });
    this.launched(plane);
  }

  tick(now = Date.now()): void {
    for (const [id, flight] of this.flights) {
      const plane = flight.plane;
      const owner = this.state.players.get(plane.ownerId);
      if (!owner?.connected || owner.floor !== plane.floor) {
        this.finish(flight, null, planePosition(plane, flight.checkedAt), flight.checkedAt);
        continue;
      }
      const until = Math.min(now, plane.launchedAt + PAPER_PLANE.lifetimeMs);
      while (flight.checkedAt < until && this.flights.has(id)) {
        const nextAt = Math.min(until, flight.checkedAt + PAPER_PLANE.stepMs);
        const a = planePosition(plane, flight.checkedAt), b = planePosition(plane, nextAt);
        const contact = this.firstContact(plane, a, b);
        if (contact) {
          const position = { x: a.x + (b.x - a.x) * contact.t, y: a.y + (b.y - a.y) * contact.t, z: a.z + (b.z - a.z) * contact.t };
          this.finish(flight, contact.targetId, position, flight.checkedAt + (nextAt - flight.checkedAt) * contact.t);
        }
        flight.checkedAt = nextAt;
      }
      if (this.flights.has(id) && now >= plane.launchedAt + PAPER_PLANE.lifetimeMs) {
        this.finish(flight, null, planePosition(plane, until), until);
      }
    }
  }

  get view(): PaperPlaneView[] { return [...this.flights.values()].map(({ plane }) => plane); }
  get deadline(): number | null {
    if (!this.flights.size) return null;
    return Math.min(...[...this.flights.values()].map(({ plane, checkedAt }) => Math.min(checkedAt + PAPER_PLANE.stepMs, plane.launchedAt + PAPER_PLANE.lifetimeMs)));
  }

  release(ownerId: string, forgetCooldown = false): void {
    for (const flight of this.flights.values()) {
      if (flight.plane.ownerId === ownerId) this.finish(flight, null, planePosition(flight.plane, flight.checkedAt), flight.checkedAt);
    }
    if (forgetCooldown) this.lastThrow.delete(ownerId);
  }

  serialize(): SavedFlights {
    return { flights: [...this.flights.values()], lastThrow: [...this.lastThrow] };
  }

  restore(saved: SavedFlights | undefined, now = Date.now()): void {
    this.flights.clear();
    this.lastThrow.clear();
    if (!saved) return;
    for (const [id, at] of saved.lastThrow ?? []) {
      if (this.state.players.has(id) && Number.isFinite(at) && at <= now && now - at < PAPER_PLANE.cooldownMs) this.lastThrow.set(id, at);
    }
    for (const flight of saved.flights ?? []) {
      const plane = flight?.plane;
      if (!plane || typeof plane.id !== "string" || !isFloorId(plane.floor) ||
        !validVector(plane.origin) || !validVector(plane.direction) ||
        !Number.isFinite(plane.launchedAt) || plane.launchedAt > now || now - plane.launchedAt >= PAPER_PLANE.lifetimeMs ||
        !Number.isFinite(flight.checkedAt) || flight.checkedAt < plane.launchedAt || flight.checkedAt > now) continue;
      const owner = this.state.players.get(plane.ownerId);
      if (!owner?.connected || owner.floor !== plane.floor || Math.abs(Math.hypot(plane.direction.x, plane.direction.y, plane.direction.z) - 1) > 0.01) continue;
      this.flights.set(plane.id, flight);
    }
  }

  private firstContact(plane: PaperPlaneView, a: PlaneVector, b: PlaneVector): Contact | null {
    let contact: Contact | null = null;
    const choose = (t: number | null, targetId: string | null) => {
      if (t !== null && t >= 0 && t <= 1 && (!contact || t < contact.t)) contact = { t, targetId };
    };
    // Ground, ceiling and building perimeter also consume missed planes.
    for (const [axis, min, max] of [["x", OFFICE.minX, OFFICE.maxX], ["z", OFFICE.minZ, OFFICE.maxZ], ["y", PAPER_PLANE.radius, 3.0]] as const) {
      const delta = b[axis] - a[axis];
      if (a[axis] <= min || a[axis] >= max) choose(0, null);
      else if (delta < 0 && b[axis] <= min) choose((min - a[axis]) / delta, null);
      else if (delta > 0 && b[axis] >= max) choose((max - a[axis]) / delta, null);
    }
    for (const box of BLOCKERS.get(plane.floor) ?? []) choose(boxContact(a, b, box), null);
    for (const [id, player] of this.state.players) {
      if (id === plane.ownerId || !player.connected || player.floor !== plane.floor) continue;
      const seat = seatById(player.seatId, player.floor);
      const offset = mountForRider(this.state, id) ? 0.70 : seat ? -seat.drop : 0;
      choose(playerContact(a, b, player.x, player.y, 0.25 + offset, 1.85 + offset), id);
    }
    return contact;
  }

  private finish(flight: Flight, targetId: string | null, position: PlaneVector, at: number): void {
    const plane = flight.plane;
    if (!this.flights.delete(plane.id)) return;
    const t = Math.max(0, at - plane.launchedAt) / 1000;
    const vx = plane.direction.x * PAPER_PLANE.speed, vy = plane.direction.y * PAPER_PLANE.speed - PAPER_PLANE.gravity * t, vz = plane.direction.z * PAPER_PLANE.speed;
    const length = Math.hypot(vx, vy, vz);
    this.impacted({ id: plane.id, ownerId: plane.ownerId, targetId, floor: plane.floor, position, direction: { x: vx / length, y: vy / length, z: vz / length } });
  }
}
