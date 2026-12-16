export const SWAG_CATALOG = [
  { name: "Cream Yeti", kind: "mug", color: "#f1d8aa" },
  { name: "Green Yeti", kind: "mug", color: "#5aa788" },
  { name: "Coral T-shirt", kind: "shirt", color: "#e66d66", binLabel: "Coral tee" },
  { name: "Blue T-shirt", kind: "shirt", color: "#679fd4", binLabel: "Blue tee" },
  { name: "Dot stickers", kind: "sticker", color: "#f47856" },
  { name: "Pizza stickers", kind: "sticker", color: "#ffb93c" },
  { name: "Dot baseball cap", kind: "cap", color: "#317d64", binLabel: "Dot cap" },
  { name: "Charcoal zip-up hoodie", kind: "hoodie", color: "#49505b", binLabel: "Zip hoodie" },
] as const;

export const SWAG_SPRINT = {
  recipients: ["Morgan", "Riley", "Sam", "Alex", "Jordan", "Casey", "Taylor", "Jamie", "Avery", "Quinn"],
  orderSizes: [3, 4, 5, 3, 4, 5, 3, 4, 5, 4],
  capacity: 6,
  correctPoints: 100,
  extraPenalty: 50,
  maxSpeedBonus: 2000,
} as const;

export const GROUP_SWAG_PANEL = "group-swag-sprint";
export const SWAG_COUNTDOWN_MS = 6_000;
export const SWAG_ROUND_MS = 180_000;

export interface SwagOrder {
  recipient: string;
  ids: number[];
}

export interface SwagOrderScore {
  correct: number;
  extra: number;
  missed: number;
}

export interface GroupSwagPlayer extends SwagOrderScore {
  id: string;
  name: string;
  shipped: number;
  perfectOrders: number;
  finishedAt: number | null;
  lastOrder: SwagOrderScore | null;
}

export interface GroupSwagView {
  id: string;
  startsAt: number;
  endsAt: number;
  orders: SwagOrder[];
  players: GroupSwagPlayer[];
}

export interface GroupSwagResult {
  id: string;
  name: string;
  place: number | null;
  accuracy: number;
  timeMs: number | null;
  shipped: number;
  withdrew: boolean;
  coins: number;
}

export interface GroupSwagResults {
  id: string;
  scored?: boolean;
  reason: "complete" | "time-limit" | "host-ended" | "abandoned";
  competitive: boolean;
  totalOrders: number;
  standings: GroupSwagResult[];
}

export interface GroupSwagSummary {
  id: string;
  phase: "prepared" | "countdown" | "packing";
  players: number;
  finished: number;
}

export type GroupSwagAction = { action: "ship"; sprintId: string; order: number; packed: number[] };

export function createSwagOrders(): SwagOrder[] {
  function shuffle<T>(items: readonly T[]): T[] {
    const list = [...items];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
  const catalog = SWAG_CATALOG.map((_, id) => id);
  const unrequested = shuffle(catalog);
  return shuffle(SWAG_SPRINT.recipients).map((recipient, index) => {
    const repeat = index % 3 === 2;
    const uniqueCount = SWAG_SPRINT.orderSizes[index] - Number(repeat);
    const ids = unrequested.splice(0, uniqueCount);
    if (ids.length < uniqueCount) {
      const available = shuffle(catalog.filter((id) => !ids.includes(id)));
      ids.push(...available.slice(0, uniqueCount - ids.length));
    }
    if (repeat) ids.push(ids[0]);
    return { recipient, ids };
  });
}

export function scoreSwagOrder(order: SwagOrder, packed: readonly number[]): SwagOrderScore {
  const remaining = [...order.ids];
  let correct = 0;
  for (const id of packed) {
    const match = remaining.indexOf(id);
    if (match < 0) continue;
    remaining.splice(match, 1);
    correct++;
  }
  return { correct, extra: packed.length - correct, missed: remaining.length };
}

export function formatSwagAccuracy(percentage: number): string {
  return `${percentage.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
}

export interface SwagRound {
  recipient: string;
  order: number;
  totalOrders: number;
  items: { id: number; quantity: number }[];
  packedCount: number;
  elapsed: string;
  result?: {
    correct: number;
    required: number;
    extra: number;
    missed: number;
    perfectOrders: number;
    accuracy: number;
    itemPoints: number;
    speedBonus: number;
  };
}
