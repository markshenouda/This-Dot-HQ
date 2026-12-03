export const SWAG_CATALOG = [
  { name: "Cream Yeti", kind: "mug", color: "#cabb9a" },
  { name: "Green Yeti", kind: "mug", color: "#639581" },
  { name: "Coral tee", kind: "shirt", color: "#be7081" },
  { name: "Blue tee", kind: "shirt", color: "#7299bd" },
  { name: "Dot stickers", kind: "sticker", color: "#e18266" },
  { name: "Pizza stickers", kind: "sticker", color: "#e4b16c" },
] as const;

export const SWAG_SPRINT = {
  recipients: ["Morgan", "Riley", "Sam", "Alex", "Jordan", "Casey", "Taylor", "Jamie", "Avery", "Quinn"],
  orderSizes: [3, 4, 5, 3, 4, 5, 3, 4, 5, 4],
  capacity: 6,
  binX: [-0.50, -0.30, -0.10, 0.10, 0.30, 0.50],
  correctPoints: 100,
  extraPenalty: 50,
  maxSpeedBonus: 2000,
} as const;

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
