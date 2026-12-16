import {
  SWAG_CATALOG as ITEMS, SWAG_SPRINT, createSwagOrders, formatSwagAccuracy, scoreSwagOrder,
  type GroupSwagView, type SwagOrderScore, type SwagRound,
} from "@shared/swagSprint";
import { net } from "../../net";
import { type ActivityControls, type BuildActivity, type StationActivity } from "./StationActivity";
import { buildSwagWorkshop } from "./SwagWorkshop";

function formatTime(seconds: number) {
  const tenths = Math.floor(seconds * 10);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, "0")}.${tenths % 10}`;
}

export const swagSprint: BuildActivity = (station) => build(station);
export const groupSwagSprint = (sprint: GroupSwagView): BuildActivity => (station) => build(station, sprint);

function build(station: StationActivity, sprint?: GroupSwagView): ActivityControls {
  const { correctPoints, extraPenalty, maxSpeedBonus } = SWAG_SPRINT;
  const { bins, ship, places } = buildSwagWorkshop(station);
  bins.forEach((bin, index) => station.choose(bin, () => take(index)));
  station.choose(ship, done);
  const slots = places.map((view, index) => {
    station.choose(view.place, () => putBack(index));
    return { view, id: -1, pop: 0 };
  });

  const orders = sprint?.orders ?? createSwagOrders();
  const required = orders.reduce((total, order) => total + order.ids.length, 0);
  const startedAt = performance.now();
  let orderIndex = 0, correct = 0, extra = 0, missed = 0, perfectOrders = 0;
  let finished = false, feedback = "", elapsed = 0, lastTick = -1;
  let secondsLeft: number | undefined;
  let countdown: string | undefined;
  let pendingAt: number | null = null;
  let result: SwagRound["result"];
  const heldKeys = new Set<string>();
  const pickHistory: number[] = [];

  const canPack = () => !finished && (!sprint || (
    pendingAt === null && net.serverNow() >= sprint.startsAt && net.serverNow() < sprint.endsAt));

  function readout() {
    const order = orders[Math.min(orderIndex, orders.length - 1)];
    const items = ITEMS.flatMap((_, id) => {
      const quantity = order.ids.filter((item) => item === id).length;
      return quantity ? [{ id, quantity }] : [];
    });
    const itemPoints = Math.max(0, correct * correctPoints - extra * extraPenalty);
    const shippedItems = correct + extra + missed;
    station.publish({
      progress: sprint ? `${orderIndex} of ${orders.length} orders shipped` :
        `Order ${Math.min(orderIndex + 1, orders.length)} / ${orders.length} · ${formatTime(elapsed)}`,
      score: sprint ? (shippedItems ? formatSwagAccuracy(correct / shippedItems * 100) : "—") :
        `${itemPoints + (result?.speedBonus ?? 0)} pts`,
      action: sprint && finished ? undefined : "Done · ship order",
      feedback,
      busy: Boolean(sprint && !canPack()),
      countdown,
      raceTimeLeft: secondsLeft,
      finished,
      hint: "Click a supply box to add an item. Click it on the desk to return it. Done ships the order.",
      swag: { recipient: order.recipient, order: Math.min(orderIndex + 1, orders.length), totalOrders: orders.length,
        items, packedCount: slots.filter((slot) => slot.id >= 0).length, elapsed: formatTime(elapsed), result },
    });
  }

  function take(id: number) {
    if (!canPack()) return;
    const slot = slots.find((entry) => entry.id < 0);
    if (!slot) { feedback = "Desk full · return an item before adding another."; readout(); return; }
    slot.id = id;
    pickHistory.push(slots.indexOf(slot));
    slot.pop = 1;
    slot.view.show(id);
    feedback = "";
    readout();
  }

  function putBack(index: number) {
    if (!canPack() || slots[index].id < 0) return;
    const slot = slots[index];
    slot.view.clear();
    slot.id = -1;
    pickHistory.splice(pickHistory.indexOf(index), 1);
    slot.pop = 0;
    feedback = "";
    readout();
  }

  function clearDesk() {
    for (const slot of slots) {
      if (slot.id >= 0) slot.view.clear();
      slot.id = -1;
      slot.pop = 0;
    }
    pickHistory.length = 0;
  }

  function showShipment(order: number, score: SwagOrderScore) {
    feedback = `${orders[order].recipient}: ${score.correct} correct · ${score.missed} missing · ${score.extra} extra`;
  }

  function done() {
    if (!canPack()) return;
    const packed = slots.flatMap((slot) => slot.id >= 0 ? [slot.id] : []);
    if (sprint) {
      if (net.swagSprint({ action: "ship", sprintId: sprint.id, order: orderIndex, packed })) {
        pendingAt = performance.now();
        feedback = "Shipping order…";
        readout();
      }
      return;
    }

    elapsed = (performance.now() - startedAt) / 1000;
    const score = scoreSwagOrder(orders[orderIndex], packed);
    clearDesk();
    correct += score.correct;
    extra += score.extra;
    missed += score.missed;
    if (!score.extra && !score.missed) perfectOrders++;
    showShipment(orderIndex, score);
    orderIndex++;
    if (orderIndex === orders.length) {
      finished = true;
      const accuracy = correct / (required + extra);
      const itemPoints = Math.max(0, correct * correctPoints - extra * extraPenalty);
      const speedBonus = Math.round(maxSpeedBonus * accuracy / (1 + elapsed / 60));
      result = { correct, required, extra, missed, perfectOrders, accuracy: Math.round(accuracy * 100), itemPoints, speedBonus };
      readout();
      station.finish(`${itemPoints + speedBonus} pts`, `All ${orders.length} orders shipped`);
    } else readout();
  }

  function syncSprint(): boolean {
    const match = net.latest?.swagSprint;
    const player = match?.players.find((entry) => entry.id === net.selfId);
    if (!sprint || !match || sprint.id !== match.id || !player) return false;
    // Start updates the clock in place without opening a new workshop.
    sprint = match;
    if (!match.startsAt) return false;
    const now = net.serverNow();
    let changed = false;
    if (player.shipped !== orderIndex) {
      clearDesk();
      orderIndex = player.shipped;
      ({ correct, extra, missed, perfectOrders } = player);
      if (player.lastOrder) showShipment(orderIndex - 1, player.lastOrder);
      pendingAt = null;
      changed = true;
    } else if (pendingAt !== null && performance.now() - pendingAt >= 2000) {
      pendingAt = null;
      feedback = "You can ship this order again.";
      changed = true;
    }
    const remaining = Math.max(0, Math.ceil((match.endsAt - Math.max(now, match.startsAt)) / 1000));
    const count = now < match.startsAt ? String(Math.ceil((match.startsAt - now) / 1000)) :
      now - match.startsAt < 850 ? "GO!" : undefined;
    if (secondsLeft !== remaining || countdown !== count) changed = true;
    secondsLeft = remaining;
    countdown = count;
    elapsed = Math.max(0, (Math.min(player.finishedAt ?? now, match.endsAt) - match.startsAt) / 1000);
    if (player.finishedAt !== null && !finished) {
      finished = true;
      feedback = "All orders shipped · waiting for final standings";
      result = { correct, required, extra, missed, perfectOrders, accuracy: correct / (required + extra) * 100,
        itemPoints: 0, speedBonus: 0 };
      changed = true;
    }
    return changed;
  }

  if (sprint) syncSprint();
  readout();
  return {
    primary: done,
    key(key, down) {
      const id = /^[1-9]$/.test(key) && Number(key) <= ITEMS.length ? Number(key) - 1 : -1;
      if (id < 0 && key !== "backspace") return false;
      if (!down) heldKeys.delete(key);
      else if (!heldKeys.has(key)) {
        heldKeys.add(key);
        if (id >= 0) take(id);
        else {
          const index = pickHistory.at(-1);
          if (index !== undefined) putBack(index);
        }
      }
      return true;
    },
    update(dt) {
      if (finished && !sprint) return;
      for (const slot of slots) {
        if (slot.pop === 0) continue;
        slot.pop = Math.max(0, slot.pop - dt * 5);
        slot.view.bounce(slot.pop);
      }
      if (sprint) {
        if (syncSprint()) readout();
      } else {
        elapsed = (performance.now() - startedAt) / 1000;
        const tick = Math.floor(elapsed * 10);
        if (tick !== lastTick) { lastTick = tick; readout(); }
      }
    },
  };
}
