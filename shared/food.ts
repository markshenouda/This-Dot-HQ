export const FOOD = {
  crisps: { name: "Sea salt crisps", short: "CRISPS", kind: "snack", color: "#d7a653" },
  cookies: { name: "Chocolate cookies", short: "COOKIES", kind: "snack", color: "#b06e58" },
  "trail-mix": { name: "Trail mix", short: "TRAIL MIX", kind: "snack", color: "#79a886" },
  pasta: { name: "Pasta bake", short: "PASTA", kind: "lunch", color: "#d97e58" },
  curry: { name: "Veggie curry", short: "CURRY", kind: "lunch", color: "#d8af4f" },
  rice: { name: "Rice bowl", short: "RICE", kind: "lunch", color: "#86a16a" },
} as const;
export type FoodId = keyof typeof FOOD;
export const SNACKS: FoodId[] = ["crisps", "cookies", "trail-mix"];
export const LUNCHES: FoodId[] = ["pasta", "curry", "rice"];
export const VEND_MS = 1_350;
export const HEAT_MS = 6_000;
export const EAT_MS = 2_600;
export const FOOD_RESERVATION_MS = 60_000;

export interface FoodItem { id: FoodId; heated: boolean; }
export interface KitchenState {
  vending: { food: FoodItem | null; ownerId: string; startedAt: number; readyAt: number; expiresAt: number; doorUntil: number };
  fridge: { openUntil: number };
  microwave: { food: FoodItem | null; ownerId: string; startedAt: number; readyAt: number; expiresAt: number; doorUntil: number };
}
export type KitchenStation = "vending" | "fridge" | "microwave";
export type FoodPayload =
  | { action: "vend" | "take-lunch"; id: FoodId }
  | { action: "open-fridge" | "collect-snack" | "return-lunch" | "load-microwave" | "start-microwave" | "collect-lunch" | "cancel-microwave" | "eat" };

export function createKitchen(): KitchenState {
  return {
    vending: { food: null, ownerId: "", startedAt: 0, readyAt: 0, expiresAt: 0, doorUntil: 0 },
    fridge: { openUntil: 0 },
    microwave: { food: null, ownerId: "", startedAt: 0, readyAt: 0, expiresAt: 0, doorUntil: 0 },
  };
}
export function isFoodId(id: unknown): id is FoodId {
  return typeof id === "string" && Object.hasOwn(FOOD, id);
}
export function isKitchenStation(id: string | null): id is KitchenStation {
  return id === "vending" || id === "fridge" || id === "microwave";
}
export function foodName(food: FoodItem): string {
  return `${FOOD[food.id].kind === "lunch" ? food.heated ? "Hot " : "Cold " : ""}${FOOD[food.id].name.toLowerCase()}`;
}
export function canEat(food: FoodItem): boolean {
  return FOOD[food.id].kind === "snack" || food.heated;
}
