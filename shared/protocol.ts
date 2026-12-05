import type { Direction, EmoteId, FloorId, PresetId } from "./constants";
import type { AvatarAppearance } from "./avatar";
import type { FoodItem, FoodPayload, KitchenState } from "./food";
import type { MaintenancePayload, MaintenanceState, PlayerMaintenance } from "./maintenance";

export interface PlayerView {
  id: string;
  name: string;
  preset: PresetId;
  appearance: AvatarAppearance | null;
  floor: FloorId;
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

export interface OfficeView {
  serverTime: number;
  players: PlayerView[];
  board: BoardNote[];
  dots: DotAward[];
  kitchen: KitchenState;
  maintenance: MaintenanceState;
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
  name: string;
  preset: PresetId;
  appearance?: AvatarAppearance;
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
  elevator: ElevatorPayload;
}

/**
 * Server -> client message map.
 */
export interface ServerMessages {
  welcome: WelcomePayload;
  toast: ToastPayload;
  emote: EmoteEventPayload;
  correction: CorrectionPayload;
  fx: FxPayload;
}

export type ClientMessageType = keyof ClientMessages;
export type ServerMessageType = keyof ServerMessages;
