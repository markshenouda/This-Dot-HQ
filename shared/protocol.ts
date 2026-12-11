import type { Direction, EmoteId, FloorId, PresetId } from "./constants";
import type { AvatarAppearance } from "./avatar";
import type { FoodItem, FoodPayload, KitchenState } from "./food";
import type { MaintenancePayload, MaintenanceState, PlayerMaintenance } from "./maintenance";
import type { ServerDrillAction, ServerDrillState } from "./serverDrill";
import type { CardEventResults, CardEventView, CardGameAction, CardGamesView } from "./cardGames";
import type { GroupGolfAction, GroupGolfResults, GroupGolfView } from "./deskGolf";
import type { CreatureId, CreatureState } from "./creatures";
import type { PersonalMountAction, PersonalMountState } from "./personalMounts";
import type { PaperPlaneImpact, PaperPlaneThrowPayload, PaperPlaneView } from "./paperPlanes";
import type { DanceOffAction, DanceOffView } from "./danceOff";
import type { GroupPhoto, PhotoBoothAction, PhotoBoothView } from "./photoBooth";
import type { GroupRcAction, GroupRcView, RcRaceResults } from "./rcRace";
import type { EventScoring, EventStanding } from "./eventStandings";
import type { ShootoutAction, ShootoutResults, ShootoutView } from "./basketball";
import type { GroupSwagAction, GroupSwagResults, GroupSwagView } from "./swagSprint";
import type { HuntAction, HuntAttemptResult, HuntResults, HuntView } from "./scavengerHunt";
import type { HostedGameLobby } from "./event";

export interface PlayerView {
  id: string;
  name: string;
  preset: PresetId;
  appearance: AvatarAppearance | null;
  floor: FloorId;
  relocationId?: number;
  eventCoins: number;
  eventStandingId?: string;
  /** Stable employee profile ID, used by personal camels and access checks. */
  profileId?: string;
  x: number;
  y: number;
  dir: Direction;
  moving: boolean;
  seatId: string;
  usingComputer: boolean;
  drinking: boolean;
  food: FoodItem | null;
  eatingUntil: number;
  maintenance: PlayerMaintenance;
  connected: boolean;
}

export interface OfficeNotice {
  id: string;
  text: string;
  until: number;
}

export interface OfficeView extends Record<CreatureId, CreatureState> {
  serverTime: number;
  players: PlayerView[];
  notice: OfficeNotice | null;
  personalMounts: PersonalMountState[];
  board: BoardNote[];
  dots: DotAward[];
  kitchen: KitchenState;
  maintenance: MaintenanceState;
  serverDrill: ServerDrillState;
  paperPlanes: PaperPlaneView[];
  danceOff: DanceOffView;
  photoBooth: PhotoBoothView;
  hostedLobby: HostedGameLobby | null;
  rcRace: GroupRcView | null;
  rcResults: RcRaceResults | null;
  shootout: ShootoutView | null;
  shootoutResults: ShootoutResults | null;
  swagSprint: GroupSwagView | null;
  swagResults: GroupSwagResults | null;
  hunt: HuntView | null;
  huntResults: HuntResults | null;
  cardEvent: CardEventView | null;
  cardEventResults: CardEventResults | null;
  groupGolf: GroupGolfView | null;
  golfResults: GroupGolfResults | null;
  eventStandings: EventStanding[];
  eventScoring: EventScoring;
}

export type PlayerMotion = Pick<PlayerView, "id" | "x" | "y" | "dir" | "moving">;
export type OfficeWorld = Omit<OfficeView, "players" | "serverTime">;

export interface OfficeDelta {
  serverTime: number;
  players?: PlayerView[];
  removed?: string[];
  world?: Partial<OfficeWorld>;
  motion?: PlayerMotion[];
}

export interface BoardNote {
  id: string;
  author: string;
  text: string;
}

export interface DotAward {
  title: string;
  winner: string;
  detail: string;
}

export interface JoinOptions {
  /** Required by the join endpoint to bind this editor to its access profile. */
  employeeId?: string;
  name: string;
  preset: PresetId;
  appearance?: AvatarAppearance;
}

/** Only the current employee or newcomer's access profile is sent to the browser. */
export interface EmployeeActivationProfile {
  id: string;
  name: string;
  firstName: string;
  appearance: AvatarAppearance;
  previousAppearance?: Partial<AvatarAppearance>;
  isGuest?: boolean;
}

export interface MovePayload {
  floor: FloorId;
  x: number;
  y: number;
  dir: Direction;
  moving: boolean;
}

export interface EmotePayload {
  emote: EmoteId;
}

export interface InteractPayload {
  stationId: string;
}

export interface BoardNotePayload { text: string; }

export interface ComputerPayload {
  action: "open" | "close";
}

export interface ElevatorPayload {
  from: FloorId;
  to: FloorId;
}

export interface WelcomePayload {
  selfId: string;
}

export type ToastTone = "info" | "success" | "warn";

export interface ToastPayload {
  text: string;
  tone?: ToastTone;
}

export interface CorrectionPayload {
  floor: FloorId;
  x: number;
  y: number;
}

/** A predicted interaction (such as sitting) could not be applied. */
export interface InteractRejectedPayload {
  stationId: string;
  floor: FloorId;
  x: number;
  y: number;
  seatId: string;
  reason: "occupied" | "too-far" | "unavailable";
}

export interface PingPayload {
  seq?: number;
  at?: number;
}

export interface PongPayload {
  serverTime: number;
  seq?: number;
  at?: number;
}

export interface EmoteEventPayload {
  id: string;
  emote: EmoteId;
}

export interface FxPayload {
  kind: "coffee" | "confetti";
  floor: FloorId;
  x: number;
  y: number;
  playerId?: string;
}

/**
 * Client -> server message map.
 * Messages are sent over the event WebSocket.
 */
export interface ClientMessages {
  move: MovePayload;
  emote: EmotePayload;
  interact: InteractPayload;
  "board:write": BoardNotePayload;
  computer: ComputerPayload;
  food: FoodPayload;
  maintenance: MaintenancePayload;
  "server-drill": ServerDrillAction;
  cards: CardGameAction;
  elevator: ElevatorPayload;
  "plane:throw": PaperPlaneThrowPayload;
  "dance-off": DanceOffAction;
  "photo-booth": PhotoBoothAction;
  "rc-race": GroupRcAction;
  "basketball-shootout": ShootoutAction;
  "group-swag-sprint": GroupSwagAction;
  "scavenger-hunt": HuntAction;
  "group-desk-golf": GroupGolfAction;
  "personal-mount": PersonalMountAction;
}

/**
 * Server -> client message map.
 */
export interface ServerMessages {
  welcome: WelcomePayload;
  toast: ToastPayload;
  emote: EmoteEventPayload;
  correction: CorrectionPayload;
  "interact:rejected": InteractRejectedPayload;
  pong: PongPayload;
  fx: FxPayload;
  "cards:state": CardGamesView;
  "photo-booth:photo": GroupPhoto;
  "hunt:result": HuntAttemptResult;
  "plane:launched": PaperPlaneView;
  "plane:impact": PaperPlaneImpact;
}

export type ClientMessageType = keyof ClientMessages;
export type ServerMessageType = keyof ServerMessages;
