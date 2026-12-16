import type { Direction, EmoteId, FloorId, PresetId } from "./constants";
import type { AvatarAppearance } from "./avatar";
import type { DotId } from "./dots";
import type { FoodItem, FoodPayload, KitchenState } from "./food";
import type { MaintenancePayload, MaintenanceState, PlayerMaintenance } from "./maintenance";
import type { Blackout, BlackoutInput, OperatorView } from "./blackout";
import type { ServerRoomView } from "./serverRoom";
import type { MainframeView } from "./mainframe";
import type { BuildingStatus, DotCommand, DotOSView, DotReply } from "./dotOS";
import type { CardEventResults, CardEventView, CardGameAction, CardGamesView } from "./cardGames";
import type { GroupGolfAction, GroupGolfResults, GroupGolfView } from "./deskGolf";
import type { PersonalMountAction, PersonalMountState } from "./personalMounts";
import type { PaperPlaneImpact, PaperPlaneThrowPayload, PaperPlaneView } from "./paperPlanes";
import type { DanceOffAction, DanceOffView, HostedDanceResults } from "./danceOff";
import type { GroupPhoto, PhotoBoothAction, PhotoBoothView } from "./photoBooth";
import type { GroupRcAction, GroupRcView, RcFrame, RcRaceResults } from "./rcRace";
import type { EventScoring, EventStanding } from "./eventStandings";
import type { ShootoutAction, ShootoutResults, ShootoutView } from "./basketball";
import type { GroupSwagAction, GroupSwagResults, GroupSwagView } from "./swagSprint";
import type { HostedGameLobby } from "./event";
export interface PlayerView {
  id: string;
  name: string;
  preset: PresetId;
  appearance: AvatarAppearance | null;
  /** A favorite worn beside the player's name, independent of earned awards. */
  dotPin?: DotId | null;
  floor: FloorId;
  relocationId?: number;
  security?: import("./security").SecurityVisit;
  releasedAt?: number;
  eventCoins: number;
  eventStandingId?: string;
  /** Stable employee profile ID, used by personal mounts and access checks. */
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

export interface OfficeView {
  serverTime: number;
  players: PlayerView[];
  notice: OfficeNotice | null;
  personalMounts: PersonalMountState[];
  board: BoardNote[];
  building: BuildingStatus;
  dotNet: DotNetView | null;
  dots: DotAward[];
  kitchen: KitchenState;
  maintenance: MaintenanceState;
  serverRoom: ServerRoomView | null;
  mainframe: MainframeView | null;
  dotOS: DotOSView | null;
  blackout: Blackout;
  operator: OperatorView | null;
  paperPlanes: PaperPlaneView[];
  danceOff: DanceOffView;
  danceResults: HostedDanceResults | null;
  photoBooth: PhotoBoothView;
  hostedLobby: HostedGameLobby | null;
  rcRace: GroupRcView | null;
  rcResults: RcRaceResults | null;
  shootout: ShootoutView | null;
  shootoutResults: ShootoutResults | null;
  swagSprint: GroupSwagView | null;
  swagResults: GroupSwagResults | null;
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
  rcFrame?: RcFrame;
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

/** The board feed uses the same published notes as the physical whiteboards. */
export interface DotNetView {
  people: Array<{
    id: string;
    name: string;
    floor: FloorId | null;
    seated: boolean;
    usingComputer: boolean;
  }>;
  awards: DotAward[];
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

export type ComputerPayload = { action: "open" | "close" } | { action: "dotnet"; page: "home" | "people" | "floors" };

export interface ElevatorPayload {
  password?: string;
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
  training: { startedAt: number; question: number; answer: number };
  emote: EmotePayload;
  interact: InteractPayload;
  "board:write": BoardNotePayload;
  "dot:pin": { id: DotId | null };
  computer: ComputerPayload;
  food: FoodPayload;
  maintenance: MaintenancePayload;
  "dot-os": DotCommand;
  "b1": BlackoutInput & { runId: string };
  cards: CardGameAction;
  elevator: ElevatorPayload;
  "plane:throw": PaperPlaneThrowPayload;
  "dance-off": DanceOffAction;
  "photo-booth": PhotoBoothAction;
  "rc-race": GroupRcAction;
  "basketball-shootout": ShootoutAction;
  "group-swag-sprint": GroupSwagAction;
  "group-desk-golf": GroupGolfAction;
  "personal-mount": PersonalMountAction;
}

/**
 * Server -> client message map.
 */
export interface ServerMessages {
  "b1:access": { ok: boolean; target: "elevator" | "root"; error?: string };
  "elevator:rejected": { error: string };
  "board:reply": { text: string; queued: boolean } | { error: string };
  "dot-os:reply": DotReply;
  welcome: WelcomePayload;
  toast: ToastPayload;
  emote: EmoteEventPayload;
  correction: CorrectionPayload;
  "interact:rejected": InteractRejectedPayload;
  pong: PongPayload;
  fx: FxPayload;
  "cards:state": CardGamesView;
  "photo-booth:photo": GroupPhoto;
  "plane:launched": PaperPlaneView;
  "plane:impact": PaperPlaneImpact;
}

export type ClientMessageType = keyof ClientMessages;
export type ServerMessageType = keyof ServerMessages;
