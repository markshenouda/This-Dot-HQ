import type { AvatarAppearance } from "./avatar";
import type { PresetId } from "./constants";

export const PHOTO_BOOTH = {
  id: "photo-booth",
  floor: 2,
  capacity: 6,
  x: 5.55,
  z: 7.08,
  width: 2.7,
  depth: 1.38,
  queueZ: 5.8,
  queueRadius: 1.65,
  countdownMs: 4000,
} as const;

export const PHOTO_REACTIONS = {
  smile: { label: "Smile", emoji: "🙂" },
  laugh: { label: "Laugh", emoji: "😆" },
  wink: { label: "Wink", emoji: "😉" },
  surprise: { label: "Surprised", emoji: "😮" },
  pout: { label: "Pout", emoji: "😗" },
  sleepy: { label: "Sleepy", emoji: "😴" },
  sad: { label: "Sad", emoji: "🙁" },
  skeptical: { label: "Skeptical", emoji: "🤨" },
} as const;

export type PhotoReaction = keyof typeof PHOTO_REACTIONS;
export const PHOTO_REACTION_IDS = Object.keys(PHOTO_REACTIONS) as PhotoReaction[];

export function isPhotoReaction(value: unknown): value is PhotoReaction {
  return typeof value === "string" && Object.hasOwn(PHOTO_REACTIONS, value);
}

export interface PhotoBoothMember {
  id: string;
  reaction: PhotoReaction;
}

export interface PhotoBoothView {
  members: PhotoBoothMember[];
  captureAt: number;
}

export interface PhotoBoothSubject extends PhotoBoothMember {
  name: string;
  preset: PresetId;
  appearance: AvatarAppearance | null;
}

export interface GroupPhoto {
  id: string;
  capturedAt: number;
  subjects: PhotoBoothSubject[];
}

export type PhotoBoothAction =
  | { action: "join" | "leave" | "capture" }
  | { action: "react"; reaction: PhotoReaction };
