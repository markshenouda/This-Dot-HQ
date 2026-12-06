import type { FloorId } from "./constants";

export const PAPER_PLANE = {
  speed: 11,
  gravity: 0.65,
  lifetimeMs: 3200,
  cooldownMs: 900,
  eyeHeight: 1.55,
  radius: 0.09,
  stepMs: 30,
} as const;

/** Three-dimensional world coordinates: y is height, z is office depth. */
export interface PlaneVector { x: number; y: number; z: number; }

export interface PaperPlaneView {
  id: string;
  ownerId: string;
  floor: FloorId;
  origin: PlaneVector;
  direction: PlaneVector;
  launchedAt: number;
}

export interface PaperPlaneThrowPayload { direction: PlaneVector; }

export interface PaperPlaneImpact {
  id: string;
  ownerId: string;
  targetId: string | null;
  floor: FloorId;
  position: PlaneVector;
  direction: PlaneVector;
}

/** Clients render the same analytic flight that the server collision checks. */
export function planePosition(plane: PaperPlaneView, now: number): PlaneVector {
  const t = Math.max(0, Math.min(PAPER_PLANE.lifetimeMs, now - plane.launchedAt)) / 1000;
  return {
    x: plane.origin.x + plane.direction.x * PAPER_PLANE.speed * t,
    y: plane.origin.y + plane.direction.y * PAPER_PLANE.speed * t - PAPER_PLANE.gravity * t * t / 2,
    z: plane.origin.z + plane.direction.z * PAPER_PLANE.speed * t,
  };
}
