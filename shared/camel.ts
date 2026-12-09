import { DISCO_FLOOR, type Direction, type FloorId } from "./constants";

/** Movement shape shared by the office mounts. Network y maps to scene z. */
export interface CamelState {
  floor: FloorId;
  x: number;
  y: number;
  dir: Direction;
  riderId: string;
}

export const CAMEL = {
  homeFloor: DISCO_FLOOR,
  homeX: 6.8,
  homeZ: 4.5,
  radius: 0.55,
  speed: 3.4,
  interactRadius: 1.8,
} as const;
