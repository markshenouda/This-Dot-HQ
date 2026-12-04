import type { AvatarAppearance } from "../../shared/avatar";
import {
  GROUND_FLOOR,
  type Direction,
  type FloorId,
  type PresetId,
} from "../../shared/constants";
import type { BoardNote, DotAward, PlayerView } from "../../shared/protocol";

export class PlayerState implements Omit<PlayerView, "id"> {
  name = "Coworker";
  preset: PresetId = "manager";
  appearance: AvatarAppearance | null = null;
  floor: FloorId = GROUND_FLOOR;
  x = 0;
  y = 0;
  dir: Direction = "up";
  moving = false;
  seatId = "";
  usingComputer = false;
  drinking = false;
  connected = false;
}

export class OfficeState {
  players = new Map<string, PlayerState>();
  board: BoardNote[] = [];
  dots: DotAward[] = [];
}
