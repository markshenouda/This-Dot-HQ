import * as THREE from "three";
import {
  SWAG_CATALOG as ITEMS, SWAG_SPRINT, createSwagOrders, formatSwagAccuracy, scoreSwagOrder,
  type GroupSwagView, type SwagOrderScore, type SwagRound,
} from "@shared/swagSprint";
import { net } from "../../net";
import { type ActivityControls, type BuildActivity, type StationActivity } from "./StationActivity";

function model(station: StationActivity, item: (typeof ITEMS)[number]) {
  const object = new THREE.Group();
  const paint = station.color(item.color);
  const trim = station.color("#393c34", { roughness: 0.42, metalness: 0.28 });
  if (item.kind === "mug") {
    station.cylinder(0.047, 0.039, 0.12, paint, 0, 0.06, 0, object);
    station.cylinder(0.049, 0.049, 0.013, trim, 0, 0.124, 0, object);
    station.torus(0.027, 0.007, paint, 0.043, 0.07, 0, object);
    station.label(["●"], 0.037, 0.037, 0, 0.065, 0.047, { parent: object, background: item.color });
  } else if (item.kind === "shirt") {
    station.box(0.13, 0.028, 0.12, paint, 0, 0.016, 0, object);
    station.box(0.085, 0.014, 0.115, paint, 0.01, 0.037, 0, object);
    station.torus(0.02, 0.005, trim, 0, 0.047, -0.03, object).rotation.x = -Math.PI / 2;
    station.label(["●"], 0.03, 0.03, 0.012, 0.046, 0.02,
      { parent: object, background: item.color, flat: true });
  } else if (item.kind === "cap") {
    const bill = station.color("#34584c");
    station.cylinder(0.041, 0.041, 0.009, bill, 0, 0.009, 0.036, object).scale.z = 1.1;
    station.cylinder(0.052, 0.052, 0.013, bill, 0, 0.012, -0.017, object);
    station.mesh(new THREE.SphereGeometry(0.052, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      paint, 0, 0.018, -0.017, object).scale.y = 0.9;
    station.cylinder(0.006, 0.006, 0.004, bill, 0, 0.065, -0.017, object);
    const dot = station.color("#f3dec0");
    station.mesh(new THREE.SphereGeometry(0.010, 12, 8), dot, 0, 0.042, 0.026, object).scale.z = 0.45;
  } else if (item.kind === "hoodie") {
    const lining = station.color("#282b31");
    const zipper = station.color("#b9b0a4", { metalness: 0.4 });
    station.box(0.121, 0.028, 0.128, lining, 0, 0.016, 0, object);
    station.box(0.096, 0.014, 0.12, paint, 0, 0.035, 0.004, object);
    for (const side of [-1, 1]) {
      station.box(0.029, 0.021, 0.088, paint, side * 0.046, 0.041, 0.007, object).rotation.y = -side * 0.13;
    }
    const hood = station.torus(0.025, 0.009, paint, 0, 0.047, -0.031, object);
    hood.rotation.x = -Math.PI / 2;
    hood.scale.y = 0.85;
    station.box(0.004, 0.003, 0.068, zipper, 0, 0.044, 0.022, object);
    station.box(0.009, 0.005, 0.011, zipper, 0, 0.048, -0.009, object);
  } else {
    station.box(0.11, 0.014, 0.11, paint, 0, 0.014, 0, object).rotation.y = 0.1;
    station.box(0.096, 0.008, 0.10, paint, 0.007, 0.025, 0.005, object).rotation.y = -0.1;
    station.cylinder(0.023, 0.023, 0.003, trim, 0.007, 0.031, 0.005, object,
      item.name === "Pizza stickers" ? 3 : 18);
  }
  return object;
}

function formatTime(seconds: number) {
  const tenths = Math.floor(seconds * 10);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, "0")}.${tenths % 10}`;
}

export const swagSprint: BuildActivity = (station) => build(station);
export const groupSwagSprint = (sprint: GroupSwagView): BuildActivity => (station) => build(station, sprint);

function build(station: StationActivity, sprint?: GroupSwagView): ActivityControls {
  const { capacity, correctPoints, extraPenalty, maxSpeedBonus } = SWAG_SPRINT;
  const cardboard = station.color("#b58b5c");
  const inside = station.color("#75563b");
  const edge = station.color("#d6b184");
  const green = station.color("#3e6256");
  const paper = station.color("#f1dfbc");
  const templates = ITEMS.map((item) => model(station, item));
  const binWidth = 0.146;

  // Each open supply box stays stocked. Clicking any part adds one item to the desk.
  ITEMS.forEach((item, index) => {
    const bin = new THREE.Group();
    bin.name = `Supply: ${item.name}`;
    bin.position.set((index - (ITEMS.length - 1) / 2) * 0.154, 0.024, -0.17);
    station.group.add(bin);
    station.box(binWidth, 0.018, 0.20, inside, 0, 0.009, 0, bin);
    const side = binWidth / 2 - 0.006;
    for (const x of [-side, side]) station.box(0.012, 0.08, 0.20, cardboard, x, 0.05, 0, bin);
    for (const z of [-0.094, 0.094]) station.box(binWidth, 0.08, 0.012, cardboard, 0, 0.05, z, bin);
    station.box(binWidth, 0.013, 0.063, edge, 0, 0.107, -0.12, bin).rotation.x = -0.45;
    const sample = templates[index].clone();
    sample.position.y = 0.045;
    sample.scale.setScalar(0.88);
    bin.add(sample);
    const label = `${index + 1}  ${item.name}`;
    const cut = label.lastIndexOf(" ");
    station.label(item.name.length > 14 ? [label.slice(0, cut), label.slice(cut + 1)] : [label],
      binWidth - 0.007, 0.049, 0, 0.055, 0.101,
      { parent: bin, background: "#304b42" });
    station.choose(bin, () => take(index));
  });

  // Six clearly separated spaces make each packed copy independently removable.
  station.box(1.15, 0.013, 0.29, green, 0, 0.012, 0.157);
  const slots = Array.from({ length: capacity }, (_, index) => {
    const x = (index - (capacity - 1) / 2) * 0.20;
    station.box(0.172, 0.005, 0.18, paper, x, 0.022, 0.15);
    const objects = templates.map((template, id) => {
      const object = template.clone();
      object.name = `On desk: ${ITEMS[id].name}`;
      object.position.set(x, 0.028, 0.15);
      object.visible = false;
      station.group.add(object);
      station.choose(object, () => putBack(index));
      return object;
    });
    return { objects, id: -1, pop: 0 };
  });
  station.label(["PACKING DESK  ·  CLICK AN ITEM TO RETURN IT"], 0.94, 0.035, 0, 0.023, 0.282,
    { flat: true, background: "#304b42" });

  const ship = new THREE.Group();
  ship.position.set(0.45, 0.264, -0.22);
  station.group.add(ship);
  station.box(0.20, 0.076, 0.047, green, 0, 0, 0, ship);
  station.label(["DONE →"], 0.19, 0.065, 0, 0, 0.025, { parent: ship, background: "#365e47" });
  station.choose(ship, done);
  station.label(["THIS DOT", `DISPATCH · ${SWAG_SPRINT.recipients.length} ORDERS`], 0.49, 0.115, -0.08, 0.30, -0.28,
    { background: "#304b42" });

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
    slot.objects[id].visible = true;
    feedback = "";
    readout();
  }

  function putBack(index: number) {
    if (!canPack() || slots[index].id < 0) return;
    const slot = slots[index];
    slot.objects[slot.id].visible = false;
    slot.id = -1;
    pickHistory.splice(pickHistory.indexOf(index), 1);
    slot.pop = 0;
    feedback = "";
    readout();
  }

  function clearDesk() {
    for (const slot of slots) {
      if (slot.id >= 0) slot.objects[slot.id].visible = false;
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
        if (slot.id < 0) continue;
        slot.pop = Math.max(0, slot.pop - dt * 5);
        slot.objects[slot.id].position.y = 0.028 + Math.sin(slot.pop * Math.PI) * 0.045;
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
