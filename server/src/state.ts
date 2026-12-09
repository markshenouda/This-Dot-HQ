import type { AvatarAppearance } from "../../shared/avatar";
import {
  GROUND_FLOOR,
  type Direction,
  type FloorId,
  type PresetId,
} from "../../shared/constants";
import type { BoardNote, DotAward, PlayerView } from "../../shared/protocol";
import { createKitchen, type FoodItem } from "../../shared/food";
import { createMaintenance, createPlayerMaintenance } from "../../shared/maintenance";
import { createCreature } from "../../shared/creatures";
import type { PersonalMountState } from "../../shared/personalMounts";

export class PlayerState implements Omit<PlayerView, "id" | "eventCoins" | "eventStandingId" | "profileId"> {
  name = "Coworker";
  preset: PresetId = "manager";
  appearance: AvatarAppearance | null = null;
  floor: FloorId = GROUND_FLOOR;
  relocationId = 0;
  x = 0;
  y = 0;
  dir: Direction = "up";
  moving = false;
  seatId = "";
  usingComputer = false;
  drinking = false;
  food: FoodItem | null = null;
  eatingUntil = 0;
  maintenance = createPlayerMaintenance();
  connected = false;
}

export class OfficeState {
  players = new Map<string, PlayerState>();
  board: BoardNote[] = [];
  dots: DotAward[] = [];
  kitchen = createKitchen();
  maintenance = createMaintenance();
  unicorn = createCreature("unicorn");
  reindeer = createCreature("reindeer");
  personalMounts = new Map<string, PersonalMountState>();
}
