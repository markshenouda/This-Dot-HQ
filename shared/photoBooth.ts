import type { AvatarAppearance } from "./avatar";
import type { PresetId } from "./constants";

export const PHOTO_BOOTH = {
  id: "photo-booth",
  floor: 2,
  capacity: 20,
  x: -10.21,
  z: 6.1,
  width: 2.7,
  depth: 1.38,
  queueX: -8.6,
  queueZ: 6.1,
  queueRadius: 1.48,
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

export const PHOTO_POSES = {
  relaxed: { label: "Relaxed", emoji: "🧍" },
  wave: { label: "Wave", emoji: "👋" },
  handsUp: { label: "Hands up", emoji: "🙌" },
  heart: { label: "Heart", emoji: "🫶" },
  thumbsup: { label: "Thumbs up", emoji: "👍" },
  laugh: { label: "Laugh", emoji: "😂" },
  shrug: { label: "Shrug", emoji: "🤷" },
  flex: { label: "Flex", emoji: "💪" },
} as const;

export type PhotoPose = keyof typeof PHOTO_POSES;
export const PHOTO_POSE_IDS = Object.keys(PHOTO_POSES) as PhotoPose[];

export function isPhotoPose(value: unknown): value is PhotoPose {
  return typeof value === "string" && Object.hasOwn(PHOTO_POSES, value);
}

export interface PhotoBoothMember {
  id: string;
  reaction: PhotoReaction;
  pose: PhotoPose;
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
  | { action: "react"; reaction: PhotoReaction }
  | { action: "pose"; pose: PhotoPose };
