import type { TimeoutSeconds } from "./security";
import type { FloorId } from "./constants";
import type { DuelSettings } from "./duel";
import type { GroupRcSummary, RcRaceResults } from "./rcRace";
import type { EventGameId, EventScoring, EventStanding, LocalScoredGame } from "./eventStandings";
import { SHOOTOUT_ID, type ShootoutResults, type ShootoutSummary } from "./basketball";
import type { GroupSwagResults, GroupSwagSummary } from "./swagSprint";
import type { HostedDanceResults, HostedDanceSummary } from "./danceOff";
import { CARD_GAMES, type CardEventFormat, type CardEventResults, type CardEventView } from "./cardGames";
import { GOLF_ID, type GroupGolfResults, type GroupGolfSummary } from "./deskGolf";
import type { BlackoutAdmin, HostBlackout } from "./blackout";
import type { BuildingStatus } from "./dotOS";

export const EVENT_NAME = "This Dot HQ";
export const ACTIVE_MS = 60_000;
export const HEARTBEAT_TIMEOUT_MS = 45_000;

export const HOSTED_GAME_MIN_PLAYERS = {
  "rc-race": 1,
  [SHOOTOUT_ID]: 1,
  "swag-sprint": 1,
  "dance-off": 1,
  "dot-bluff": CARD_GAMES["dot-bluff"].minPlayers,
  "dot-clash": 2,
  [GOLF_ID]: 1,
} as const satisfies Partial<Record<EventGameId, number>>;

export type HostedGameId = keyof typeof HOSTED_GAME_MIN_PLAYERS;

export function isHostedGame(game: unknown): game is HostedGameId {
  return typeof game === "string" && Object.hasOwn(HOSTED_GAME_MIN_PLAYERS, game);
}

/** While present, the matching round already has a roster. Both clock
 * timestamps stay at zero until the host starts that same round. */
export interface HostedGameLobby {
  id: string;
  game: HostedGameId;
  scored: boolean;
  /** Card-event format for the hosted Dot Bluff game. */
  format?: CardEventFormat;
  duel?: DuelSettings;
  /** Human-readable title, including the card-event format. */
  title?: string;
}

export interface AdminPlayer {
  id: string;
  name: string;
  floor: FloorId;
  activity: string;
  security?: { startedAt: number; escorting: boolean; endsAt: number; completed: number };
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
  blackout: BlackoutAdmin;
  building: BuildingStatus;
  rcRace: GroupRcSummary | null;
  rcResults: RcRaceResults | null;
  shootout: ShootoutSummary | null;
  shootoutResults: ShootoutResults | null;
  swagSprint: GroupSwagSummary | null;
  swagResults: GroupSwagResults | null;
  danceOff: HostedDanceSummary | null;
  localDanceEnabled: boolean;
  danceResults: HostedDanceResults | null;
  cardEvent: CardEventView | null;
  cardEventResults: CardEventResults | null;
  groupGolf: GroupGolfSummary | null;
  golfResults: GroupGolfResults | null;
  eventStandings: EventStanding[];
  eventScoring: EventScoring;
  updatedAt: number;
}

export const ADMIN_VIEWS = ["overview", "blackout", "group-games", "event-standings", "players"] as const;
export type AdminView = typeof ADMIN_VIEWS[number];

export function isAdminView(value: string): value is AdminView {
  return ADMIN_VIEWS.some(view => view === value);
}

/** Dashboard reads and the response to an action use the same view-specific shape. */
interface AdminViewData {
  overview: Pick<EventStats, "capacity" | "online" | "inOffice" | "active" | "away" | "peak">;
  blackout: {
    blackout: BlackoutAdmin;
    online: number;
    scoredRoundUsed: boolean;
    defenseRoundUsed: boolean;
    canPrepare: boolean;
  };
  "group-games": Pick<EventStats, "capacity" | "online" | "hostedLobby" |
    "rcRace" | "rcResults" | "shootout" | "shootoutResults" | "swagSprint" | "swagResults" |
    "danceOff" | "localDanceEnabled" | "danceResults" | "cardEvent" | "cardEventResults" | "groupGolf" | "golfResults"> & { blackoutActive: boolean };
  "event-standings": Pick<EventStats, "eventStandings" | "eventScoring">;
  players: {
    players: AdminPlayer[];
    blackoutActive: boolean;
    announcementQueued: boolean;
    gatheringBlocked: boolean;
    positioningPlayers: boolean;
  };
}

export type AdminSnapshot<V extends AdminView = AdminView> = {
  [K in V]: { view: K; updatedAt: number } & AdminViewData[K];
}[V];

export type AdminAction =
  | HostBlackout
  | { action: "move"; from: FloorId; to: FloorId; playerId?: string }
  | { action: "call-security"; playerId: string; seconds: TimeoutSeconds }
  | { action: "release-security"; playerId: string; startedAt: number }
  | { action: "gather" }
  | { action: "announce"; text: string; priority?: boolean }
  | { action: "prepare-game"; game: HostedGameId; scored?: boolean; format?: CardEventFormat; duel?: DuelSettings }
  | { action: "pause-duel" | "resume-duel"; eventId: string }
  | { action: "start-game" | "cancel-game"; lobbyId: string }
  | { action: "end-race"; raceId: string }
  | { action: "end-shootout"; shootoutId: string }
  | { action: "end-swag"; sprintId: string }
  | { action: "end-dance"; roundId: string }
  | { action: "set-local-dance"; enabled: boolean }
  | { action: "end-card-event"; eventId: string }
  | { action: "end-golf"; golfId: string }
  | { action: "score-next"; game: LocalScoredGame; enabled: boolean };
