import type { StationGameId } from "@shared/soloGames";
import { cupCatch } from "./CupCatch";
import { coffeePour } from "./Drinks";
import { findBug, patchPanel } from "./Hardware";
import { shuffleboard } from "./Shuffleboard";
import type { BuildActivity } from "./StationActivity";
import { stickerFlick } from "./StickerFlick";
import { swagSprint } from "./SwagSprint";

export const STATION_ACTIVITIES: Record<Exclude<StationGameId, "rc-race">, BuildActivity> = {
  "coffee-pour": coffeePour,
  "cup-catch": cupCatch,
  "find-bug": findBug,
  "patch-panel": patchPanel,
  "pizza-shuffle": shuffleboard,
  "sticker-flick": stickerFlick,
  "swag-sprint": swagSprint,
};
