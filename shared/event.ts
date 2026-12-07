import type { FloorId } from "./constants";
import type { GroupRcSummary, RcRaceResults } from "./rcRace";
import type { EventScoring, EventStanding, LocalScoredGame } from "./eventStandings";
import type { ShootoutResults, ShootoutSummary } from "./basketball";
import type { GroupSwagResults, GroupSwagSummary } from "./swagSprint";
import type { HuntResults, HuntSummary } from "./scavengerHunt";
import type { CardEventResults, CardEventView } from "./cardGames";
import type { GroupGolfResults, GroupGolfSummary } from "./deskGolf";

export const EVENT_NAME = "This Dot HQ";
export const RECONNECT_MS = 20_000;
export const ACTIVE_MS = 60_000;
export const HEARTBEAT_TIMEOUT_MS = 45_000;

export interface AdminPlayer {
  id: string;
  name: string;
  floor: FloorId;
  activity: string;
  status: "active" | "idle" | "reconnecting";
  joinedAt: number;
  lastActiveAt: number;
}

export interface EventStats {
  name: string;
  capacity: number;
  online: number;
  active: number;
  reconnecting: number;
  peak: number;
  players: AdminPlayer[];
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

export type AdminHostedStart = "start-race" | "start-shootout" | "start-swag" | "start-hunt" | "start-card-event" | "start-golf";

export type AdminAction =
  | { action: "move"; from: FloorId; to: FloorId; playerId?: string }
  | { action: AdminHostedStart; scored?: boolean }
  | { action: "end-race"; raceId: string }
  | { action: "end-shootout"; shootoutId: string }
  | { action: "end-swag"; sprintId: string }
  | { action: "end-hunt"; huntId: string }
  | { action: "end-card-event"; eventId: string }
  | { action: "end-golf"; golfId: string }
  | { action: "score-next"; game: LocalScoredGame; enabled: boolean };
