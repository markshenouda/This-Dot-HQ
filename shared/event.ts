import type { FloorId } from "./constants";
import type { GroupRcSummary, RcRaceResults } from "./rcRace";
import type { EventGameId, EventScoring, EventStanding, LocalScoredGame } from "./eventStandings";
import { SHOOTOUT_ID, type ShootoutResults, type ShootoutSummary } from "./basketball";
import type { GroupSwagResults, GroupSwagSummary } from "./swagSprint";
import { HUNT_ID, type HuntResults, type HuntSummary } from "./scavengerHunt";
import { CARD_GAMES, type CardEventFormat, type CardEventResults, type CardEventView } from "./cardGames";
import { GOLF_ID, type GroupGolfResults, type GroupGolfSummary } from "./deskGolf";
import type { ServerDrillState } from "./serverDrill";

export const EVENT_NAME = "This Dot HQ";
export const ACTIVE_MS = 60_000;
export const HEARTBEAT_TIMEOUT_MS = 45_000;

export const HOSTED_GAME_MIN_PLAYERS = {
  "rc-race": 1,
  [SHOOTOUT_ID]: 1,
  "swag-sprint": 1,
  [HUNT_ID]: 1,
  "dot-bluff": CARD_GAMES["dot-bluff"].minPlayers,
  [GOLF_ID]: 1,
} as const satisfies Partial<Record<EventGameId, number>>;

export type HostedGameId = keyof typeof HOSTED_GAME_MIN_PLAYERS;

export function isHostedGame(game: unknown): game is HostedGameId {
  return typeof game === "string" && Object.hasOwn(HOSTED_GAME_MIN_PLAYERS, game);
}

export interface HostedGameLobby {
  id: string;
  game: HostedGameId;
  scored: boolean;
  /** Card-event format for the hosted Dot Bluff game. */
  format?: CardEventFormat;
  /** Human-readable title, including the card-event format. */
  title?: string;
}

export interface AdminPlayer {
  id: string;
  name: string;
  floor: FloorId;
  activity: string;
  status: "active" | "idle" | "away";
  joinedAt: number;
  lastActiveAt: number;
}

export interface EventStats {
  name: string;
  capacity: number;
  /** Connected sockets. Away players still hold a place in the office. */
  online: number;
  /** Players holding a place, whether connected or away. */
  inOffice: number;
  active: number;
  away: number;
  peak: number;
  players: AdminPlayer[];
  hostedLobby: HostedGameLobby | null;
  serverDrill: ServerDrillState;
  rcRace: GroupRcSummary | null;
  rcResults: RcRaceResults | null;
  shootout: ShootoutSummary | null;
  shootoutResults: ShootoutResults | null;
  swagSprint: GroupSwagSummary | null;
  swagResults: GroupSwagResults | null;
  hunt: HuntSummary | null;
  huntResults: HuntResults | null;
  cardEvent: CardEventView | null;
  cardEventResults: CardEventResults | null;
  groupGolf: GroupGolfSummary | null;
  golfResults: GroupGolfResults | null;
  eventStandings: EventStanding[];
  eventScoring: EventScoring;
  updatedAt: number;
}

export type AdminAction =
  | { action: "start-drill" }
  | { action: "end-drill" }
  | { action: "drill-taunt"; text: string }
  | { action: "drill-extend"; ms: number }
  | { action: "move"; from: FloorId; to: FloorId; playerId?: string }
  | { action: "gather" }
  | { action: "announce"; text: string }
  | { action: "prepare-game"; game: HostedGameId; scored?: boolean; format?: CardEventFormat }
  | { action: "start-game" | "cancel-game"; lobbyId: string }
  | { action: "end-race"; raceId: string }
  | { action: "end-shootout"; shootoutId: string }
  | { action: "end-swag"; sprintId: string }
  | { action: "end-hunt"; huntId: string }
  | { action: "end-card-event"; eventId: string }
  | { action: "end-golf"; golfId: string }
  | { action: "score-next"; game: LocalScoredGame; enabled: boolean };
