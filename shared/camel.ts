import { DISCO_FLOOR, type Direction, type FloorId } from "./constants";

/** One office camel, shared by every participant. Network y maps to scene z. */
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

export function createCamel(): CamelState {
  return {
    floor: CAMEL.homeFloor,
    x: CAMEL.homeX,
    y: CAMEL.homeZ,
    dir: "left",
    riderId: "",
  };
}
