import type { Direction, EmoteId, FloorId, PresetId } from "./constants";
import type { OffsiteCommand, OffsiteView } from "./offsite";
import type { AvatarAppearance } from "./avatar";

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
  connected: boolean;
}

export interface OfficeView {
  players: PlayerView[];
  board: BoardNote[];
  dots: DotAward[];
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
  private?: boolean;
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
  roomId: string;
  isPrivate: boolean;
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
 * Use `room.send("move", payload)` etc. on the client.
 */
export interface ClientMessages {
  move: MovePayload;
  emote: EmotePayload;
  interact: InteractPayload;
  "board:write": BoardNotePayload;
  computer: ComputerPayload;
  elevator: ElevatorPayload;
  "offsite:command": OffsiteCommand;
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
  "offsite:state": OffsiteView;
}

export type ClientMessageType = keyof ClientMessages;
export type ServerMessageType = keyof ServerMessages;
