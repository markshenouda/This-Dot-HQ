import type { StationGameId } from "@shared/soloGames";
import { cardMatch } from "./CardMatch";
import { cupCatch } from "./CupCatch";
import { coffeePour } from "./Drinks";
import { findBug, patchPanel } from "./Hardware";
import { rcRace } from "./RcRace";
import { shuffleboard } from "./Shuffleboard";
import type { BuildActivity } from "./StationActivity";
import { stickerFlick } from "./StickerFlick";
import { swagSprint } from "./SwagSprint";

export const STATION_ACTIVITIES: Record<StationGameId, BuildActivity> = {
  "card-match": cardMatch,
  "coffee-pour": coffeePour,
  "cup-catch": cupCatch,
  "find-bug": findBug,
  "patch-panel": patchPanel,
  "pizza-shuffle": shuffleboard,
  "rc-race": rcRace,
  "sticker-flick": stickerFlick,
  "swag-sprint": swagSprint,
};
