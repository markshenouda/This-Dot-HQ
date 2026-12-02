import type { Direction, EmoteId, FloorId, PresetId } from "./constants";

export type RoomPhase = "work" | "payday";

export interface PlayerView {
  id: string;
  name: string;
  preset: PresetId;
  floor: FloorId;
  x: number;
  y: number;
  dir: Direction;
  moving: boolean;
  connected: boolean;
  energy: number;
  earned: number;
  tasksDone: number;
  taskId: string;
}

export interface TaskView {
  id: string;
  status: "open" | "active" | "done";
  claimedBy: string;
  claimedByName: string;
  progress: number;
  x: number;
  y: number;
}

export interface OfficeView {
  players: PlayerView[];
  task: TaskView | null;
  minutes: number;
  day: number;
  quota: number;
  quotaGoal: number;
  phase: RoomPhase;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  name: string;
  preset: PresetId;
  text: string;
  ts: number;
  officeMinutes?: number;
  system?: boolean;
}

export interface PaydayRow {
  id: string;
  name: string;
  preset: PresetId;
  earned: number;
  tasks: number;
  top: boolean;
}

export interface PaydaySummary {
  day: number;
  total: number;
  topName: string;
  rows: PaydayRow[];
}

export interface JoinOptions {
  name: string;
  preset: PresetId;
  private?: boolean;
}

export interface MovePayload {
  floor: FloorId;
  x: number;
  y: number;
  dir: Direction;
  moving: boolean;
}

export interface ChatPayload {
  text: string;
}

export interface EmotePayload {
  emote: EmoteId;
}

export interface InteractPayload {
  stationId: string;
}

export interface ElevatorPayload {
  from: FloorId;
  to: FloorId;
}

export interface TaskCompletePayload {
  taskId: string;
}

export interface WelcomePayload {
  roomId: string;
  isPrivate: boolean;
  day: number;
}

export type ToastTone = "info" | "success" | "warn";

export interface ToastPayload {
  text: string;
  tone?: ToastTone;
}

export interface TaskStartedPayload {
  taskId: string;
  byId: string;
  byName: string;
  endsAt: number;
  duration: number;
}

export interface TaskDonePayload {
  taskId: string;
  byName: string;
  reward: number;
  quota: number;
  quotaGoal: number;
}

export interface TaskCancelledPayload {
  taskId: string;
  reason: string;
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
  kind: "coffee" | "confetti" | "fix" | "coin";
  floor: FloorId;
  x: number;
  y: number;
  playerId?: string;
}

export interface DayStartPayload {
  day: number;
}

/**
 * Client -> server message map.
 * Use `room.send("move", payload)` etc. on the client.
 */
export interface ClientMessages {
  move: MovePayload;
  chat: ChatPayload;
  emote: EmotePayload;
  interact: InteractPayload;
  elevator: ElevatorPayload;
  "task:complete": TaskCompletePayload;
  "task:cancel": TaskCompletePayload;
}

/**
 * Server -> client message map.
 */
export interface ServerMessages {
  welcome: WelcomePayload;
  chat: ChatMessage;
  toast: ToastPayload;
  emote: EmoteEventPayload;
  correction: CorrectionPayload;
  "task:started": TaskStartedPayload;
  "task:done": TaskDonePayload;
  "task:cancelled": TaskCancelledPayload;
  payday: PaydaySummary;
  "day:start": DayStartPayload;
  fx: FxPayload;
}

export type ClientMessageType = keyof ClientMessages;
export type ServerMessageType = keyof ServerMessages;
