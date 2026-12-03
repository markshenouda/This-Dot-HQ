import { BASKETBALL } from "./basketball";
import { SOLO_GAME_IDS } from "./soloGames";

export const OFFSITE_CAPACITY = 30;
export const OFFSITE_FLOORS = {
  0: { name: "Server room", description: "Patch Panel and the server racks" },
  1: { name: "Project desks", description: "Pizza shuffleboard, coffee, cup catch and the Office RC Grand Prix" },
  2: { name: "Team rooms", description: "Swag Store, Sticker Flick and Find the Bug" },
  3: { name: "Conference room", description: "Dot Raid, basketball, golf and card match" },
};
export const OFFSITE_STATIONS = new Set(["coffee", "water", "conference", "whiteboard", "dots", "elevator", "swag-store", BASKETBALL.id, ...SOLO_GAME_IDS]);

export const OFFSITE_GAMES = {
  raid: {
    name: "Dot Raid",
    location: "Conference table",
    summary: "Evolve This Dot creatures and work together to stop a runaway pizza oven.",
  },
  prompt: {
    name: "Prompt Telephone",
    location: "Project desks",
    summary: "Describe an office scene in 12 words, then see how your team rebuilds it.",
  },
  water: {
    name: "Water Cooler Majority",
    location: "Water cooler",
    summary: "Vote privately, then predict the most popular answer across the office.",
  },
} as const;
export type OffsiteGame = keyof typeof OFFSITE_GAMES;
export const OFFSITE_GAME_IDS = ["raid", "prompt", "water"] as const;

export const RAID_CARDS = {
  grass: { stages: ["Dotsprout", "Dotstalk", "Dotcanopy"], moves: ["Photosynth Boost", "Bloom Aura", "Root Network"], icon: "🌱" },
  fire: { stages: ["Dotember", "Dotflare", "Dotwrath"], moves: ["Ember Blink", "Radiant Shell", "Fighting Spirit Core"], icon: "🔥" },
  water: { stages: ["Dotdrop", "Dotcurrent", "Dotmare"], moves: ["Ripple Guard", "Stream Charge", "Mindflow Surge"], icon: "💧" },
  electric: { stages: ["Dotling", "Dotmeteor", "Dotterault"], moves: ["Spark Bounce", "Magnet Pull", "Storm Engine"], icon: "⚡" },
} as const;
export type RaidFamily = keyof typeof RAID_CARDS;
export const RAID_FAMILIES = ["grass", "fire", "water", "electric"] as const;

export const RAID_WAVES: { name: string; description: string; bonus: RaidFamily[] }[] = [
  { name: "Smoke in the kitchen", description: "Clear the smoke before it reaches the conference room.", bonus: ["grass", "fire"] },
  { name: "Steam burst", description: "Stabilize the pressure when the oven vents.", bonus: ["water"] },
  { name: "Final power surge", description: "Turn the oven off before someone adds another pizza.", bonus: ["electric"] },
];

export const PROMPT_PROPS = {
  pizza: { name: "Pizza", icon: "🍕" },
  mug: { name: "Travel mug", icon: "☕" },
  plant: { name: "Plant", icon: "🪴" },
  laptop: { name: "Laptop", icon: "💻" },
  box: { name: "Swag box", icon: "📦" },
  sticker: { name: "Sticker", icon: "⭐" },
} as const;
export type PromptProp = keyof typeof PROMPT_PROPS;
export type PromptCell = PromptProp | null;
export const PROMPT_PROP_IDS = ["pizza", "mug", "plant", "laptop", "box", "sticker"] as const;
export const PROMPT_WORD_LIMIT = 12;

export const WATER_QUESTIONS = [
  { text: "What would This Dot save first?", options: ["The coffee machine", "The pizza oven", "The Wi-Fi"] },
  { text: "What should we put on the next sticker?", options: ["It works on my machine", "One more slice", "Have you tried asking the agent?"] },
  { text: "Which swag would you grab first?", options: ["A Yeti mug", "A T-shirt", "A sticker pack"] },
] as const;

export interface OffsiteScore {
  team: string;
  members: string[];
  points: number;
  detail: string;
  winner: boolean;
}

export interface OffsiteTeamView {
  name: string;
  members: string[];
  submitted: number;
  total: number;
}

export interface PromptReveal {
  target: PromptCell[];
  board: PromptCell[];
  description: string;
  team: string;
  matches: number;
}

export interface WaterReveal {
  index: number;
  counts: number[];
  majority: number[];
}

export type OffsiteRoundView =
  | { kind: "raid"; wave: number; family: RaidFamily; level: number; move: "ability" | "evolve" | null;
      target: number; history: { power: number; target: number }[] }
  | { kind: "prompt"; phase: "describe" | "build"; describer: string; role: "describe" | "build" | "both";
      target?: PromptCell[]; description: string; board: PromptCell[] }
  | { kind: "water"; phase: "vote" | "predict"; index: number; choice: number | null; previous: WaterReveal | null };

export interface OffsiteView {
  host: boolean;
  game: OffsiteGame | null;
  gameId: number;
  stageId: number;
  endsAt: number;
  progress: { done: number; total: number; label: string } | null;
  team: OffsiteTeamView | null;
  round: OffsiteRoundView | null;
  results: { scores: OffsiteScore[]; prompts: PromptReveal[]; water: WaterReveal[] } | null;
}

export type OffsiteCommand =
  | { action: "sync" }
  | { action: "start"; game: OffsiteGame; stageId: number }
  | { action: "advance"; stageId: number }
  | { action: "raid:family"; stageId: number; family: RaidFamily }
  | { action: "raid:move"; stageId: number; move: "ability" | "evolve" }
  | { action: "prompt:describe"; stageId: number; text: string }
  | { action: "prompt:place"; stageId: number; index: number; prop: PromptCell }
  | { action: "water:choose"; stageId: number; choice: number };

