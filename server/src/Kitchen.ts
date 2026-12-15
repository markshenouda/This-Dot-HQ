import { canEat, createKitchen, EAT_MS, FOOD, FOOD_RESERVATION_MS, HEAT_MS, isFoodId, VEND_MS, type FoodPayload, type KitchenStation } from "../../shared/food";
import { distance, seatById, stationById } from "../../shared/world";
import { GROUND_FLOOR } from "../../shared/constants";
import type { OfficeState, PlayerState } from "./state";

/** Food belongs to a player; appliances and their timers belong to the shared office. */
export class Kitchen {
  constructor(private state: OfficeState, private tell: (id: string, text: string) => void) {}

  handle(id: string, payload: FoodPayload) {
    const player = this.state.players.get(id);
    if (!player?.connected || !payload || player.drinking || player.eatingUntil || player.usingComputer) return;
    if (payload.action === "eat") {
      if (!player.food) return;
      if (seatById(player.seatId, player.floor)?.kind === "capsule") {
        this.tell(id, "Wake up before eating.");
        return;
      }
      if (!canEat(player.food)) { this.tell(id, "Heat your lunch in the microwave first."); return; }
      player.eatingUntil = Date.now() + EAT_MS;
      player.moving = false;
      return;
    }
    const station: KitchenStation | undefined = {
      vend: "vending", "collect-snack": "vending",
      "open-fridge": "fridge", "take-lunch": "fridge", "return-lunch": "fridge",
      "load-microwave": "microwave", "start-microwave": "microwave", "collect-lunch": "microwave", "cancel-microwave": "microwave",
    }[payload.action] as KitchenStation | undefined;
    if (!station || !this.near(player, station)) return;
    const now = Date.now();
    const { vending, fridge, microwave } = this.state.kitchen;
    const emptyHands = () => {
      if (!player.food) return true;
      this.tell(id, "Your hands are full. Finish your food or return your lunch to the fridge.");
      return false;
    };
    switch (payload.action) {
      case "open-fridge": fridge.openUntil = now + 6_000; break;
      case "take-lunch":
        if (!isFoodId(payload.id) || FOOD[payload.id].kind !== "lunch" || !emptyHands()) return;
        player.food = { id: payload.id, heated: false };
        fridge.openUntil = Math.max(fridge.openUntil, now + 2_000);
        break;
      case "return-lunch":
        if (!player.food || FOOD[player.food.id].kind !== "lunch") return;
        player.food = null;
        fridge.openUntil = Math.max(fridge.openUntil, now + 2_000);
        break;
      case "vend":
        if (!isFoodId(payload.id) || FOOD[payload.id].kind !== "snack" || !emptyHands()) return;
        if (vending.food) { this.tell(id, "Someone is using the vending machine. Give it a moment."); return; }
        Object.assign(vending, { food: { id: payload.id, heated: false }, ownerId: id, startedAt: now, readyAt: now + VEND_MS, expiresAt: now + FOOD_RESERVATION_MS });
        break;
      case "collect-snack":
        if (!vending.food || now < vending.readyAt || !emptyHands()) return;
        if (vending.ownerId && vending.ownerId !== id) { this.tell(id, "That snack belongs to another coworker."); return; }
        player.food = vending.food;
        Object.assign(vending, createKitchen().vending, { doorUntil: now + 900 });
        break;
      case "load-microwave":
        if (microwave.food) { this.tell(id, "The microwave is in use."); return; }
        if (!player.food || FOOD[player.food.id].kind !== "lunch" || player.food.heated) {
          this.tell(id, "Take a cold lunch from the fridge first."); return;
        }
        Object.assign(microwave, { food: player.food, ownerId: id, startedAt: 0, readyAt: 0, expiresAt: now + FOOD_RESERVATION_MS, doorUntil: now + 1_500 });
        player.food = null;
        break;
      case "start-microwave":
        if (!microwave.food || microwave.startedAt || !this.owns(id, microwave.ownerId)) return;
        Object.assign(microwave, { ownerId: id, startedAt: now, readyAt: now + HEAT_MS, expiresAt: now + HEAT_MS + FOOD_RESERVATION_MS, doorUntil: 0 });
        break;
      case "collect-lunch":
      case "cancel-microwave":
        if (!microwave.food || !this.owns(id, microwave.ownerId) || !emptyHands()) return;
        if (payload.action === "collect-lunch" && (!microwave.startedAt || now < microwave.readyAt)) return;
        player.food = { ...microwave.food, heated: Boolean(microwave.startedAt && now >= microwave.readyAt) };
        Object.assign(microwave, createKitchen().microwave, { doorUntil: now + 1_700 });
        break;
    }
  }

  private owns(id: string, ownerId: string) {
    if (!ownerId || id === ownerId) return true;
    this.tell(id, "That lunch belongs to another coworker.");
    return false;
  }
  private near(player: PlayerState, id: KitchenStation) {
    if (player.floor !== GROUND_FLOOR || player.seatId) return false;
    const station = stationById(id, GROUND_FLOOR);
    return Boolean(station && distance(player.x, player.y, station.x, station.z) <= station.radius + 0.4);
  }
  release(id: string) {
    for (const appliance of [this.state.kitchen.vending, this.state.kitchen.microwave]) {
      if (appliance.ownerId === id) appliance.ownerId = "";
    }
  }
  tick(now: number) {
    for (const player of this.state.players.values()) {
      if (player.eatingUntil && now >= player.eatingUntil) { player.food = null; player.eatingUntil = 0; }
    }
    const kitchen = this.state.kitchen;
    if (kitchen.microwave.food && kitchen.microwave.startedAt && now >= kitchen.microwave.readyAt) kitchen.microwave.food.heated = true;
    if (kitchen.vending.expiresAt && now >= kitchen.vending.expiresAt) kitchen.vending = createKitchen().vending;
    if (kitchen.microwave.expiresAt && now >= kitchen.microwave.expiresAt) kitchen.microwave = createKitchen().microwave;
  }
  get deadlines(): number[] {
    const { vending, fridge, microwave } = this.state.kitchen;
    const now = Date.now();
    // Keep overdue state changes until tick consumes them. A deadline can pass
    // between tick and checkpoint; dropping it here would leave food waiting
    // for the next heartbeat instead of finishing its animation on time.
    return [vending.readyAt > now ? vending.readyAt : 0, vending.expiresAt,
      fridge.openUntil > now ? fridge.openUntil : 0,
      microwave.startedAt && microwave.food && !microwave.food.heated ? microwave.readyAt : 0,
      microwave.expiresAt, ...[...this.state.players.values()].map((player) => player.eatingUntil)].filter((at) => at > 0);
  }
}
